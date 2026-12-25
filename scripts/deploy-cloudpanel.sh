#!/usr/bin/env bash
# Afzal Healthcare (MediRoute India) — Atomic CloudPanel Deployment Script
#
# Layout under SITE_BASE (default: $HOME, e.g. /home/neutara):
#   shared/.env                Persistent production secrets (never in Git)
#   shared/storage/uploads     Persistent patient documents & PDFs
#   releases/<release-id>/     Immutable release directories
#   current -> releases/<id>   Atomically swapped active release symlink
#   logs/                      PM2 stdout/stderr logs
#
# Usage:
#   bash deploy-cloudpanel.sh <tarball-path> <release-id>

set -euo pipefail

TARBALL_PATH="${1:?Usage: deploy-cloudpanel.sh <tarball-path> <release-id>}"
RELEASE_ID="${2:?Usage: deploy-cloudpanel.sh <tarball-path> <release-id>}"

SITE_BASE="${SITE_BASE:-$HOME}"
RELEASES_DIR="${SITE_BASE}/releases"
SHARED_DIR="${SITE_BASE}/shared"
CURRENT_LINK="${SITE_BASE}/current"
LOG_DIR="${SITE_BASE}/logs"
BACKUPS_DIR="${SITE_BASE}/backups"
PM2_APP_NAME="${PM2_APP_NAME:-medroute}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
REQUESTED_APP_PORT="${APP_PORT:-}"

# Load CloudPanel NVM environment if installed
if [[ -s "${HOME}/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "${HOME}/.nvm/nvm.sh"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: node is not installed or not in PATH (check ~/.nvm)." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm is not installed or not in PATH." >&2
  exit 1
fi
if ! command -v pm2 >/dev/null 2>&1; then
  echo "ERROR: pm2 is not installed. Run: npm install -g pm2" >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "${NODE_MAJOR}" -lt 20 ]]; then
  echo "ERROR: Node.js 20+ required, found $(node -v)." >&2
  exit 1
fi

if [[ ! -f "${TARBALL_PATH}" ]]; then
  echo "ERROR: Release archive not found: ${TARBALL_PATH}" >&2
  exit 1
fi

mkdir -p "${RELEASES_DIR}" "${SHARED_DIR}/storage/uploads" "${LOG_DIR}" "${BACKUPS_DIR}"

ENV_FILE="${SHARED_DIR}/.env"
if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: Missing ${ENV_FILE}. Create it from .env.production.example before deploying." >&2
  exit 1
fi

# Warn if .env permissions are too permissive
ENV_PERMS="$(stat -c '%a' "${ENV_FILE}" 2>/dev/null || echo '')"
if [[ -n "${ENV_PERMS}" && "${ENV_PERMS}" != "600" && "${ENV_PERMS}" != "400" ]]; then
  echo "WARNING: ${ENV_FILE} has permissions ${ENV_PERMS}; recommending chmod 600." >&2
fi

# Load persistent production environment variables
set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

APP_PORT="${REQUESTED_APP_PORT:-${PORT:-${APP_PORT:-3000}}}"
export APP_CURRENT_DIR="${CURRENT_LINK}"
export APP_LOG_DIR="${LOG_DIR}"
export APP_PORT
export PM2_APP_NAME

# Validate critical production secrets and runtime flags before touching the live site
if [[ "${NODE_ENV:-}" != "production" ]]; then
  echo "ERROR: NODE_ENV must be set to 'production' in ${ENV_FILE}." >&2
  exit 1
fi
if [[ "${DISABLE_DEV_2FA:-}" =~ ^[Tt][Rr][Uu][Ee]$ ]]; then
  echo "ERROR: DISABLE_DEV_2FA must not be true in ${ENV_FILE}." >&2
  exit 1
fi
if [[ "${ALLOW_DIRECT_PATIENT_PAY_SIMULATION:-}" =~ ^[Tt][Rr][Uu][Ee]$ ]]; then
  echo "ERROR: ALLOW_DIRECT_PATIENT_PAY_SIMULATION must not be true in ${ENV_FILE}." >&2
  exit 1
fi
if [[ -z "${DATABASE_URL:-}" && ( -z "${DB_HOST:-}" || -z "${DB_USERNAME:-}" || -z "${DB_PASSWORD+x}" ) ]]; then
  echo "ERROR: Set DATABASE_URL (or DB_HOST + DB_USERNAME + DB_PASSWORD) in ${ENV_FILE}." >&2
  exit 1
fi
if [[ -z "${JWT_ACCESS_SECRET:-}" || "${#JWT_ACCESS_SECRET}" -lt 32 || "${JWT_ACCESS_SECRET}" == dev-* || "${JWT_ACCESS_SECRET}" == CHANGE_ME* ]]; then
  echo "ERROR: Set a real random JWT_ACCESS_SECRET (at least 32 characters) in ${ENV_FILE}." >&2
  exit 1
fi
if [[ -z "${JWT_REFRESH_SECRET:-}" || "${#JWT_REFRESH_SECRET}" -lt 32 || "${JWT_REFRESH_SECRET}" == dev-* || "${JWT_REFRESH_SECRET}" == CHANGE_ME* ]]; then
  echo "ERROR: Set a real random JWT_REFRESH_SECRET (at least 32 characters) in ${ENV_FILE}." >&2
  exit 1
fi
if [[ "${JWT_ACCESS_SECRET}" == "${JWT_REFRESH_SECRET}" ]]; then
  echo "ERROR: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct values in ${ENV_FILE}." >&2
  exit 1
fi
if [[ -z "${ENCRYPTION_KEY:-}" || ! "${ENCRYPTION_KEY}" =~ ^[0-9a-fA-F]{64}$ || "${ENCRYPTION_KEY}" == "0000000000000000000000000000000000000000000000000000000000000000" ]]; then
  echo "ERROR: Set a real 64-hex ENCRYPTION_KEY in ${ENV_FILE}." >&2
  exit 1
fi

# Ensure release ID is safe as a directory name
SAFE_RELEASE_ID="$(echo "${RELEASE_ID}" | tr -cd 'A-Za-z0-9._-')"
if [[ -z "${SAFE_RELEASE_ID}" ]]; then
  echo "ERROR: Invalid release ID: ${RELEASE_ID}" >&2
  exit 1
fi

RELEASE_DIR="${RELEASES_DIR}/${SAFE_RELEASE_ID}"
PREVIOUS_RELEASE=""
if [[ -L "${CURRENT_LINK}" ]]; then
  PREVIOUS_RELEASE="$(readlink -f "${CURRENT_LINK}" || true)"
fi

echo "==> Deploying release ${SAFE_RELEASE_ID} to ${RELEASE_DIR}"
rm -rf "${RELEASE_DIR}"
mkdir -p "${RELEASE_DIR}"
tar -xzf "${TARBALL_PATH}" -C "${RELEASE_DIR}"

# Link persistent secrets and patient upload storage
ln -sfn "${ENV_FILE}" "${RELEASE_DIR}/.env"
rm -rf "${RELEASE_DIR}/storage"
ln -sfn "${SHARED_DIR}/storage" "${RELEASE_DIR}/storage"

# Install runtime dependencies & generate Prisma Client for this VPS platform
cd "${RELEASE_DIR}"
echo "==> Installing production dependencies (npm ci --omit=dev)"
npm ci --omit=dev --no-audit --no-fund

echo "==> Generating Prisma Client"
npx prisma generate

echo "==> Applying pending Prisma migrations (prisma migrate deploy)"
npx prisma migrate deploy

# Atomically swap the active release symlink
echo "==> Switching ${CURRENT_LINK} -> ${RELEASE_DIR}"
ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}.next"
mv -Tf "${CURRENT_LINK}.next" "${CURRENT_LINK}"

# Reload PM2 cleanly
cd "${CURRENT_LINK}"
echo "==> Reloading PM2 app '${PM2_APP_NAME}' on 127.0.0.1:${APP_PORT}"
pm2 startOrReload "${CURRENT_LINK}/ecosystem.config.cjs" --update-env
pm2 save >/dev/null 2>&1 || true

# Post-deploy health check with automatic rollback on failure
HEALTH_URL="http://127.0.0.1:${APP_PORT}/api/health"
HEALTHY=false
echo "==> Checking ${HEALTH_URL}"
for attempt in $(seq 1 15); do
  if curl -fsS --max-time 3 "${HEALTH_URL}" >/dev/null 2>&1; then
    HEALTHY=true
    echo "==> Health check passed on attempt ${attempt}"
    break
  fi
  sleep 2
done

if [[ "${HEALTHY}" != "true" ]]; then
  echo "ERROR: Health check failed at ${HEALTH_URL}. Check PM2 logs on the VPS under ${LOG_DIR} (raw logs omitted from CI output)." >&2

  if [[ -n "${PREVIOUS_RELEASE}" && -d "${PREVIOUS_RELEASE}" && "${PREVIOUS_RELEASE}" != "${RELEASE_DIR}" ]]; then
    echo "==> Rolling back ${CURRENT_LINK} -> ${PREVIOUS_RELEASE}" >&2
    ln -sfn "${PREVIOUS_RELEASE}" "${CURRENT_LINK}.rollback"
    mv -Tf "${CURRENT_LINK}.rollback" "${CURRENT_LINK}"
    cd "${CURRENT_LINK}"
    pm2 startOrReload "${CURRENT_LINK}/ecosystem.config.cjs" --update-env || true
    pm2 save >/dev/null 2>&1 || true
  fi
  exit 1
fi

# Clean up old releases (keep newest KEEP_RELEASES, never delete active or previous)
echo "==> Pruning old releases (keeping latest ${KEEP_RELEASES})"
CURRENT_TARGET="$(readlink -f "${CURRENT_LINK}" || true)"
mapfile -t ALL_RELEASES < <(ls -1dt "${RELEASES_DIR}"/*/ 2>/dev/null | sed 's:/*$::' || true)
if (( ${#ALL_RELEASES[@]} > KEEP_RELEASES )); then
  for old_dir in "${ALL_RELEASES[@]:${KEEP_RELEASES}}"; do
    if [[ "${old_dir}" != "${CURRENT_TARGET}" && "${old_dir}" != "${PREVIOUS_RELEASE}" ]]; then
      rm -rf "${old_dir}"
    fi
  done
fi

echo "==> Deployment ${SAFE_RELEASE_ID} succeeded!"
