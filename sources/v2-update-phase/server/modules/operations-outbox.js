import { randomUUID } from 'node:crypto';

// Enqueue only within the caller's transaction. Delivery occurs after commit.
export function enqueueBusinessEvent(type, details, database) {
  if (!database.inTransaction) throw new Error('Business event enqueue requires an active transaction.');
  if (typeof type !== 'string' || !type.trim()) throw new TypeError('An event type is required.');
  database.prepare(`INSERT INTO operations_event_outbox(publication_key,event_type,payload_json,occurred_at)
    VALUES (?,?,?,?)`).run(randomUUID(),type,JSON.stringify(details),new Date().toISOString());
}
