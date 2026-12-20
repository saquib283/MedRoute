# Deploying MedRoute India (Afzal Healthcare) to Hostinger CloudPanel

Target server from your CloudPanel setup:
- **Domain:** `neutara.tech`
- **Site User:** `neutara`
- **VPS IP:** `189.72.180.11`
- **Repo:** `https://github.com/saquib283/MedRoute` (`main` branch)

---

## How the CI/CD Pipeline Works

- **Pull Requests & `develop`:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs Lint, Typecheck, Jest tests, and Next.js build against a fresh MySQL 8 service.
- **Push to `main` (or manual Run):** [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
  1. Runs full CI (`npm ci`, `prisma generate`, `prisma migrate deploy`, `lint`, `typecheck`, `test`, `build` with `NEXT_PUBLIC_ENABLE_DEMO_ACCOUNTS=false`).
  2. Packages `.next` (without cache), `public`, `prisma`, `src/data`, `scripts`, `next.config.ts`, `ecosystem.config.cjs`, and lockfile into `medroute-release.tar.gz` so the VPS never runs out of RAM building Next.js.
  3. Uploads over SSH to `/home/neutara/tmp/` and runs [`scripts/deploy-cloudpanel.sh`](scripts/deploy-cloudpanel.sh), which:
     - Extracts into `/home/neutara/releases/<run>-<sha>/`
     - Symlinks persistent `/home/neutara/shared/.env` and `/home/neutara/shared/storage/` (patient uploads & PDFs survive every deploy)
     - Installs production dependencies (`npm ci --omit=dev`), runs `npx prisma generate`, and applies migrations (`npx prisma migrate deploy`)
     - Atomically flips `/home/neutara/current` -> new release
     - Reloads single-fork PM2 app `medroute` (`ecosystem.config.cjs`) on `127.0.0.1:3000`
     - Polls `http://127.0.0.1:3000/api/health` — **automatically rolls back** `/home/neutara/current` and PM2 if the health check fails
     - Prunes releases beyond the latest 5
  4. Verifies `https://neutara.tech/api/health` over HTTPS.

> **Why single-fork PM2 (`instances: 1`)?** Auth rate limiters, the 5s system settings cache, and the audit-chain write queue are currently in-process. Keep `instances: 1` until those move to Redis.

---

## Step 1 — One-Time CloudPanel & VPS Setup

SSH into the VPS as `neutara` (or `root` -> `su - neutara`):

### 1.1 Verify Node.js 20+ & install PM2
```bash
source ~/.nvm/nvm.sh
nvm install 20
nvm use 20
nvm alias default 20
node -v   # must be v20.x or higher
npm install -g pm2
pm2 startup systemd -u neutara --hp /home/neutara
```
*(Run the `sudo env PATH=...` command that `pm2 startup` prints as `root` so PM2 auto-starts after VPS reboots.)*

### 1.2 Create MySQL Database in CloudPanel
1. Open CloudPanel -> **Sites** -> `neutara.tech` -> **Databases**.
2. Create a database (e.g. `medroute`) and database user (e.g. `medroute_user`) with a strong password.
3. URL-encode any special characters in the password (`@`, `#`, `:`, `/`, `%`) if used inside `DATABASE_URL`.

### 1.3 Create Persistent Shared Directories & `.env`
```bash
mkdir -p /home/neutara/shared/storage/uploads /home/neutara/releases /home/neutara/logs /home/neutara/backups /home/neutara/tmp
chmod 700 /home/neutara/shared
```

Generate three real production secrets:
```bash
openssl rand -hex 32   # JWT_ACCESS_SECRET
openssl rand -hex 32   # JWT_REFRESH_SECRET
openssl rand -hex 32   # ENCRYPTION_KEY (64 hex chars — BACK THIS UP OFFLINE!)
```

Create `/home/neutara/shared/.env` (based on `.env.production.example`), then lock down permissions:
```bash
nano /home/neutara/shared/.env
chmod 600 /home/neutara/shared/.env
```

### 1.4 Configure CloudPanel Nginx Reverse Proxy & SSL
1. In CloudPanel -> `neutara.tech` -> **Settings**: confirm App Port matches `3000` (or match `PORT` / `APP_PORT`).
2. In CloudPanel -> `neutara.tech` -> **Vhost**: verify `proxy_pass http://127.0.0.1:3000;` and add `client_max_body_size 30m;` inside the `server` block (App allows uploads up to `25 MB`).
3. In CloudPanel -> `neutara.tech` -> **SSL/TLS**: issue a **Let's Encrypt** certificate for `neutara.tech` (and `www.neutara.tech` if DNS points to `189.72.180.11`) and enable HTTPS redirect.
4. Confirm in `CloudPanel -> Security` or UFW that port `3000` is **not** exposed publicly (PM2 binds strictly to `127.0.0.1:3000`).

---

## Step 2 — SSH Deploy Key & GitHub Secrets

Generate a dedicated passwordless SSH key for GitHub Actions **on your PC** (or on the VPS):
```bash
ssh-keygen -t ed25519 -C "github-actions-medroute" -f medroute_deploy_key -N ""
```

1. Append the contents of `medroute_deploy_key.pub` to `/home/neutara/.ssh/authorized_keys` (ensure `chmod 600 ~/.ssh/authorized_keys`).
2. Get the server host key fingerprint for strict host pinning:
   ```bash
   ssh-keyscan -p 22 -H 189.72.180.11
   ```
3. In GitHub (`https://github.com/saquib283/MedRoute` -> **Settings -> Secrets and variables -> Actions**):

   **Secrets:**
   | Secret Name | Value |
   | --- | --- |
   | `VPS_HOST` | `189.72.180.11` |
   | `VPS_USER` | `neutara` |
   | `VPS_SSH_KEY` | Full contents of private key `medroute_deploy_key` |
   | `VPS_PORT` | `22` *(optional — defaults to `22`)* |
   | `VPS_SSH_KNOWN_HOSTS` | Output of `ssh-keyscan -p 22 -H 189.72.180.11` *(recommended)* |

   **Variables (optional, defaults shown):**
   | Variable Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_APP_URL` | `https://neutara.tech` |
   | `APP_PORT` | `3000` |
   | `PM2_APP_NAME` | `medroute` |

4. *(Recommended)* Create a GitHub **Environment** named `production` under **Settings -> Environments** if you want manual approval before deploying or deployment logs.
5. Delete your local `medroute_deploy_key` after saving it in GitHub Secrets.

---

## Step 3 — First Deploy & Operational Commands

1. Push to `main` (or trigger **Actions -> CI/CD — Build & Deploy to CloudPanel -> Run workflow**).
2. **Optional first-time seed:** Do **not** run `prisma/seed.ts` with default demo passwords (`Admin@123`, `Hotel@123`, etc.) on a public production site unless you immediately rotate every account password or create your own admin account directly.
3. **Useful server commands:**
   ```bash
   pm2 status
   pm2 logs medroute --lines 100
   curl -i http://127.0.0.1:3000/api/health
   ls -la /home/neutara/releases
   ```
4. **Manual Rollback:**
   ```bash
   ln -sfn /home/neutara/releases/<PREVIOUS_RELEASE_ID> /home/neutara/current.rollback
   mv -Tf /home/neutara/current.rollback /home/neutara/current
   cd /home/neutara/current && pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save
   ```
5. **Recommended CloudPanel Cron Jobs** (`neutara.tech -> Cron Jobs`):
   Daily encrypted/compressed MySQL backup + `storage/uploads` archive into `/home/neutara/backups/`:
   ```bash
   0 2 * * * mysqldump -u medroute_user -p'YOUR_DB_PASS' medroute | gzip > /home/neutara/backups/db-$(date +\%F).sql.gz && find /home/neutara/backups -name 'db-*.sql.gz' -mtime +14 -delete
   30 2 * * * tar -czf /home/neutara/backups/uploads-$(date +\%F).tar.gz -C /home/neutara/shared storage && find /home/neutara/backups -name 'uploads-*.tar.gz' -mtime +14 -delete
   ```
   *(Remember to also back up `/home/neutara/shared/.env` securely off-server so `ENCRYPTION_KEY` is never lost.)*
