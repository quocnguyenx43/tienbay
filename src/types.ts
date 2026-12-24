export type MessageKind = 'text' | 'image';
export type MessageStatus = 'pending' | 'parsed' | 'ignored' | 'duplicate' | 'failed';
export type Direction = 'in' | 'out';
export type Channel = 'sheets' | 'notion';
export type SyncStatus = 'pending' | 'done' | 'failed';

export interface MessageRow {
  id: string;
  received_at: string;
  kind: MessageKind;
  app: string | null;
  title: string | null;
  body: string | null;
  image_key: string | null;
  content_hash: string;
  status: MessageStatus;
  attempts: number;
  error: string | null;
  model: string | null;
  transaction_id: string | null;
}

export interface TransactionRow {
  id: string;
  message_id: string;
  occurred_at: string;
  bank: string;
  account_tail: string | null;
  direction: Direction;
  amount: number;
  balance: number | null;
  counterparty: string | null;
  memo: string | null;
  category: string;
  confidence: number;
  needs_review: 0 | 1;
  source_kind: MessageKind;
  image_key: string | null;
  created_at: string;
}

export interface SyncStateRow {
  transaction_id: string;
  channel: Channel;
  status: SyncStatus;
  attempts: number;
  remote_id: string | null;
  last_error: string | null;
  updated_at: string;
}

// What the model must return, after validation and normalization.
export interface ParsedTransaction {
  is_transaction: true;
  bank: string; // upper-case short code
  account_tail: string | null;
  direction: Direction;
  amount: number; // positive integer VND
  balance: number | null;
  occurred_at: string; // UTC ISO; falls back to received_at
  counterparty: string | null;
  memo: string | null;
  category: string; // one of config.categories; unknown -> "Other"
  confidence: number; // 0..1
}

export type ParseResult =
  | { kind: 'transaction'; tx: ParsedTransaction; model: string }
  | { kind: 'not_transaction'; model: string }
  | { kind: 'error'; error: string; model: string };

// One row as sent to a sync channel.
export interface SyncPayload {
  id: string;
  time: string; // local ISO with offset, e.g. 2026-12-24T12:31:00+07:00
  bank: string;
  direction: Direction;
  amount: number;
  balance: number | null;
  counterparty: string | null;
  memo: string | null;
  category: string;
  image: string | null; // signed link or null
}

export type PushResult = { ok: true; remoteId?: string } | { ok: false; error: string };

export interface Health {
  date: string; // local date the counts are for
  received: number;
  parsed: number;
  ignored: number;
  duplicate: number;
  pending: number;
  failed: number; // messages received on that date, by status
  failed_total: number; // all messages with status failed
  needs_review: number; // transactions created on that date
  sync_backlog: number; // sync_state rows with status pending
  sync_failed: number; // sync_state rows with status failed
  last_message_at: string | null; // UTC ISO
  last_error: string | null;
}
