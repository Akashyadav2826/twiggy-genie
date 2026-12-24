import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type { AuditEventType, AuditEventView } from '../../shared/trustshield.js';

const SENSITIVE_KEY_RE =
  /password|secret|token|authorization|cookie|api_?key|jwt|hash_secret|credential/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ')) return 'Bearer [REDACTED]';
    if (value.length > 500) return `${value.slice(0, 497)}...`;
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else if (k === 'confirmationId' && typeof v === 'string' && v.length > 14) {
        // Store only safe non-replayable prefix in audit logs
        out[k] = `${v.slice(0, 10)}…`;
      } else {
        out[k] = sanitizeValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface RecordAuditParams {
  eventType: AuditEventType;
  actorId: string | null;
  correlationId?: string | null;
  resourceType: string;
  resourceId: string;
  result: 'ALLOWED' | 'BLOCKED' | 'RECORDED' | 'FAILED' | 'OBSERVED' | 'DENIED';
  reasonCode: string;
  message: string;
  evidence?: Record<string, unknown> | null;
}

export function recordAuditEvent(db: DatabaseSync, params: RecordAuditParams): AuditEventView {
  const eventId = `evt_${crypto.randomUUID()}`;
  const timestamp = new Date().toISOString();
  const safeResourceId =
    params.resourceType === 'confirmation' &&
    params.resourceId.startsWith('conf_') &&
    params.resourceId.length > 14
      ? `${params.resourceId.slice(0, 10)}…`
      : params.resourceId;
  const safeEvidence = params.evidence
    ? (sanitizeValue(params.evidence) as Record<string, unknown>)
    : null;

  db.prepare(
    `INSERT INTO audit_events (
      event_id, timestamp, event_type, actor_id, correlation_id,
      resource_type, resource_id, result, reason_code, message,
      evidence_json, policy_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    eventId,
    timestamp,
    params.eventType,
    params.actorId,
    params.correlationId ?? null,
    params.resourceType,
    safeResourceId,
    params.result,
    params.reasonCode,
    params.message,
    safeEvidence ? JSON.stringify(safeEvidence) : null,
    config.policyVersion
  );

  return {
    eventId,
    timestamp,
    eventType: params.eventType,
    actorId: params.actorId,
    correlationId: params.correlationId ?? null,
    resourceType: params.resourceType,
    resourceId: safeResourceId,
    result: params.result,
    reasonCode: params.reasonCode,
    message: params.message,
    evidence: safeEvidence,
    policyVersion: config.policyVersion,
  };
}

export interface AuditQuery {
  actorId: string;
  eventType?: string;
  resourceType?: string;
  resourceId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export function queryAuditEvents(
  db: DatabaseSync,
  query: AuditQuery
): { items: AuditEventView[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(query.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;

  // Strictly scoped to the authenticated actor — ordinary users never read other users' events.
  const clauses: string[] = ['actor_id = ?'];
  const params: Array<string | number | null> = [query.actorId];

  if (query.eventType) {
    clauses.push('event_type = ?');
    params.push(query.eventType);
  }
  if (query.resourceType) {
    clauses.push('resource_type = ?');
    params.push(query.resourceType);
  }
  if (query.resourceId) {
    clauses.push('resource_id = ?');
    params.push(query.resourceId);
  }
  if (query.from) {
    clauses.push('timestamp >= ?');
    params.push(query.from);
  }
  if (query.to) {
    clauses.push('timestamp <= ?');
    params.push(query.to);
  }

  const where = clauses.join(' AND ');
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM audit_events WHERE ${where}`).get(...params);
  const total = Number(countRow?.cnt ?? 0);

  const rows = db
    .prepare(
      `SELECT event_id, timestamp, event_type, actor_id, correlation_id,
              resource_type, resource_id, result, reason_code, message,
              evidence_json, policy_version
       FROM audit_events
       WHERE ${where}
       ORDER BY timestamp DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset);

  const items: AuditEventView[] = rows.map((row) => ({
    eventId: String(row.event_id),
    timestamp: String(row.timestamp),
    eventType: String(row.event_type) as AuditEventType,
    actorId: row.actor_id ? String(row.actor_id) : null,
    correlationId: row.correlation_id ? String(row.correlation_id) : null,
    resourceType: String(row.resource_type),
    resourceId: String(row.resource_id),
    result: String(row.result),
    reasonCode: String(row.reason_code),
    message: String(row.message),
    evidence: row.evidence_json ? (JSON.parse(String(row.evidence_json)) as Record<string, unknown>) : null,
    policyVersion: String(row.policy_version),
  }));

  return { items, total, page, pageSize };
}
