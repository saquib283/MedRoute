/**
 * MediRoute India — Cryptographically Chained Tamper-Evident Audit Trail
 * Implements Merkle/Blockchain-style hash chaining for immutable evidentiary logging.
 */

import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { computeSha256 } from './crypto-proof';

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export interface ChainedAuditLogParams {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestMethod?: string | null;
  route?: string | null;
  status?: string;
}

/**
 * Computes deterministic SHA-256 hash for an audit log entry
 */
export function computeAuditEntryHash(params: {
  id?: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  timestamp: string | Date;
  oldValue?: unknown;
  newValue?: unknown;
  previousHash?: string | null;
}): string {
  const payload = {
    id: params.id || '',
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    timestamp: new Date(params.timestamp).toISOString(),
    oldValue: params.oldValue === undefined ? null : params.oldValue,
    newValue: params.newValue === undefined ? null : params.newValue,
    previousHash: params.previousHash || GENESIS_HASH,
  };

  return computeSha256(payload);
}

const MAX_CHAIN_RETRIES = 3;
let auditChainQueue: Promise<void> = Promise.resolve();

function isRetryableTxError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'P2034';
}

export async function appendChainedAuditEntry(
  tx: Pick<typeof prisma, 'auditLog'>,
  params: ChainedAuditLogParams
): Promise<void> {
  // 1. Fetch latest log to retrieve previous hash (fallback safely if mocked in unit tests)
  const latestLog =
    typeof tx.auditLog?.findFirst === 'function'
      ? await tx.auditLog.findFirst({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, hash: true, createdAt: true },
        })
      : null;

  const entryId = crypto.randomUUID();
  const previousHash = latestLog?.hash || GENESIS_HASH;
  const nowMs = Date.now();
  const latestMs = latestLog?.createdAt ? new Date(latestLog.createdAt).getTime() : 0;
  const now = new Date(Math.max(nowMs, latestMs + 1));

  // 2. Compute SHA-256 digest using deterministic entry ID so verifyAuditChainIntegrity matches
  const hash = computeAuditEntryHash({
    id: entryId,
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    timestamp: now,
    oldValue: params.oldValue,
    newValue: params.newValue,
    previousHash,
  });

  // 3. Persist chained audit log (preserve falsy JSON values like 0, false, and "")
  await tx.auditLog.create({
    data: {
      id: entryId,
      actorId: params.actorId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      oldValue:
        params.oldValue !== undefined && params.oldValue !== null
          ? (params.oldValue as object)
          : undefined,
      newValue:
        params.newValue !== undefined && params.newValue !== null
          ? (params.newValue as object)
          : undefined,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      requestMethod: params.requestMethod ?? null,
      route: params.route ?? null,
      status: params.status ?? 'SUCCESS',
      hash,
      previousHash,
      createdAt: now,
    },
  });
}

/**
 * Creates a cryptographically chained audit log entry in the database.
 */
export async function createChainedAuditLog(params: ChainedAuditLogParams): Promise<void> {
  const run = async () => {
    let lastAttempt = 0;
    try {
      for (let attempt = 1; attempt <= MAX_CHAIN_RETRIES; attempt++) {
        lastAttempt = attempt;
        try {
          if (typeof prisma.$transaction === 'function') {
            await prisma.$transaction(
              async (tx) => {
                await appendChainedAuditEntry(tx, params);
              },
              { isolationLevel: 'Serializable' }
            );
          } else {
            await appendChainedAuditEntry(prisma, params);
          }
          return;
        } catch (err) {
          if (attempt < MAX_CHAIN_RETRIES && isRetryableTxError(err)) {
            await new Promise((resolve) => setTimeout(resolve, 15 * attempt));
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      // Do not break the caller transaction if logging fails, but emit a structured critical alert
      const retriesExhausted = lastAttempt >= MAX_CHAIN_RETRIES && isRetryableTxError(err);
      console.error(
        JSON.stringify({
          level: 'CRITICAL',
          component: 'AuditChain',
          event: retriesExhausted ? 'AUDIT_CHAIN_RETRIES_EXHAUSTED' : 'AUDIT_CHAIN_WRITE_FAILED',
          attempts: lastAttempt,
          maxRetries: MAX_CHAIN_RETRIES,
          retriesExhausted,
          actorId: params.actorId,
          action: params.action,
          entityType: params.entityType,
          entityId: params.entityId,
          route: params.route ?? null,
          errorCode: (err as { code?: unknown } | null)?.code ?? null,
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        })
      );
    }
  };

  const pending = auditChainQueue.then(run, run);
  auditChainQueue = pending.catch(() => {});
  await pending;
}

/**
 * Validates the entire cryptographic hash chain across all historical audit logs.
 * Detects any tampered, altered, or deleted rows.
 */
export async function verifyAuditChainIntegrity(): Promise<{
  isValid: boolean;
  totalChecked: number;
  unbrokenCount: number;
  tamperedCount: number;
  tamperedLogs: { id: string; action: string; expectedHash: string; actualHash: string; createdAt: string }[];
  verifiedAt: string;
}> {
  const logs = await prisma.auditLog.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  if (logs.length === 0) {
    return {
      isValid: true,
      totalChecked: 0,
      unbrokenCount: 0,
      tamperedCount: 0,
      tamperedLogs: [],
      verifiedAt: new Date().toISOString(),
    };
  }

  const tampered: { id: string; action: string; expectedHash: string; actualHash: string; createdAt: string }[] = [];
  let expectedPrevHash = GENESIS_HASH;
  let unbroken = 0;

  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];

    // Treat rows with missing/null hash as tampered
    if (!log.hash) {
      const expectedHash = computeAuditEntryHash({
        id: log.id,
        actorId: log.actorId,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        timestamp: log.createdAt,
        oldValue: log.oldValue,
        newValue: log.newValue,
        previousHash: log.previousHash,
      });
      tampered.push({
        id: log.id,
        action: log.action,
        expectedHash,
        actualHash: 'NULL',
        createdAt: log.createdAt.toISOString(),
      });
      continue;
    }

    // Verify link to preceding chained hash (must never accept stripped null previousHash)
    const prevMatches = log.previousHash === expectedPrevHash;

    // Recalculate hash
    const computedHash = computeAuditEntryHash({
      id: log.id,
      actorId: log.actorId,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      timestamp: log.createdAt,
      oldValue: log.oldValue,
      newValue: log.newValue,
      previousHash: log.previousHash,
    });

    const isMatch = computedHash === log.hash && prevMatches;

    if (!isMatch) {
      tampered.push({
        id: log.id,
        action: log.action,
        expectedHash: computedHash,
        actualHash: log.hash || 'NULL',
        createdAt: log.createdAt.toISOString(),
      });
    } else {
      unbroken++;
    }

    expectedPrevHash = log.hash;
  }

  return {
    isValid: tampered.length === 0,
    totalChecked: logs.length,
    unbrokenCount: unbroken,
    tamperedCount: tampered.length,
    tamperedLogs: tampered,
    verifiedAt: new Date().toISOString(),
  };
}
