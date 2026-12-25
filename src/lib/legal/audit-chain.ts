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
const AUDIT_VERIFY_BATCH_SIZE = 1000;
const AUDIT_CHAIN_HEAD_ID = 'MAIN';
let auditChainQueue: Promise<void> = Promise.resolve();

function isRetryableTxError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'P2034';
}

type AuditChainTx = Pick<typeof prisma, 'auditLog'> & {
  $queryRaw?: typeof prisma.$queryRaw;
  $executeRaw?: typeof prisma.$executeRaw;
};

interface AuditChainHeadRow {
  last_hash: string;
  last_created_at: Date | string | null;
}

export async function appendChainedAuditEntry(
  tx: AuditChainTx,
  params: ChainedAuditLogParams
): Promise<void> {
  // 1. Serialize chained writes at the DB level using a single-row InnoDB FOR UPDATE lock
  //    on audit_chain_head so concurrent transactions across workers cannot fork the chain.
  let lockedHead: AuditChainHeadRow | null = null;
  if (typeof tx.$queryRaw === 'function') {
    const existingRows = await tx.$queryRaw<AuditChainHeadRow[]>`
      SELECT last_hash, last_created_at
      FROM audit_chain_head
      WHERE id = ${AUDIT_CHAIN_HEAD_ID}
      FOR UPDATE
    `;
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      lockedHead = existingRows[0];
    } else if (typeof tx.$executeRaw === 'function') {
      await tx.$executeRaw`
        INSERT INTO audit_chain_head (id, last_hash, last_created_at)
        VALUES (${AUDIT_CHAIN_HEAD_ID}, ${GENESIS_HASH}, NULL)
        ON DUPLICATE KEY UPDATE id = id
      `;
      const insertedRows = await tx.$queryRaw<AuditChainHeadRow[]>`
        SELECT last_hash, last_created_at
        FROM audit_chain_head
        WHERE id = ${AUDIT_CHAIN_HEAD_ID}
        FOR UPDATE
      `;
      if (Array.isArray(insertedRows) && insertedRows.length > 0) {
        lockedHead = insertedRows[0];
      }
    }
  }

  // Fallback to auditLog.findFirst when head row is uninitialized or in mocked unit tests
  let previousHash = GENESIS_HASH;
  let latestMs = 0;

  if (lockedHead && lockedHead.last_created_at !== null && lockedHead.last_hash) {
    previousHash = lockedHead.last_hash;
    latestMs = new Date(lockedHead.last_created_at).getTime();
  } else if (typeof tx.auditLog?.findFirst === 'function') {
    const latestLog = await tx.auditLog.findFirst({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, hash: true, createdAt: true },
    });
    if (latestLog) {
      previousHash = latestLog.hash || GENESIS_HASH;
      latestMs = latestLog.createdAt ? new Date(latestLog.createdAt).getTime() : 0;
    }
  }

  const entryId = crypto.randomUUID();
  const nowMs = Date.now();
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

  // 4. Advance the locked chain head within the same transaction (auto-rolled back on failure)
  if (lockedHead && typeof tx.$executeRaw === 'function') {
    await tx.$executeRaw`
      UPDATE audit_chain_head
      SET last_hash = ${hash}, last_created_at = ${now}
      WHERE id = ${AUDIT_CHAIN_HEAD_ID}
    `;
  }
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
  const tampered: { id: string; action: string; expectedHash: string; actualHash: string; createdAt: string }[] = [];
  let expectedPrevHash = GENESIS_HASH;
  let totalChecked = 0;
  let unbroken = 0;
  let cursorCreatedAt: Date | null = null;
  let cursorId: string | null = null;

  interface AuditLogChainRow {
    id: string;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: Date;
    oldValue: unknown;
    newValue: unknown;
    previousHash: string | null;
    hash: string | null;
  }

  while (true) {
    const batch: AuditLogChainRow[] = await prisma.auditLog.findMany({
      where:
        cursorCreatedAt !== null && cursorId !== null
          ? {
              OR: [
                { createdAt: { gt: cursorCreatedAt } },
                { createdAt: cursorCreatedAt, id: { gt: cursorId } },
              ],
            }
          : undefined,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: AUDIT_VERIFY_BATCH_SIZE,
      select: {
        id: true,
        actorId: true,
        action: true,
        entityType: true,
        entityId: true,
        createdAt: true,
        oldValue: true,
        newValue: true,
        previousHash: true,
        hash: true,
      },
    });

    if (batch.length === 0) {
      break;
    }

    for (let i = 0; i < batch.length; i++) {
      const log = batch[i];
      totalChecked++;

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

    const tail = batch[batch.length - 1];
    cursorCreatedAt = new Date(tail.createdAt);
    cursorId = tail.id;

    if (batch.length < AUDIT_VERIFY_BATCH_SIZE) {
      break;
    }
  }

  return {
    isValid: tampered.length === 0,
    totalChecked,
    unbrokenCount: unbroken,
    tamperedCount: tampered.length,
    tamperedLogs: tampered,
    verifiedAt: new Date().toISOString(),
  };
}
