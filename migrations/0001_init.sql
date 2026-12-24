CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text','image')),
  app TEXT,
  title TEXT,
  body TEXT,
  image_key TEXT,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','parsed','ignored','duplicate','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  model TEXT,
  transaction_id TEXT
);
CREATE INDEX idx_messages_status ON messages(status, received_at);
CREATE INDEX idx_messages_hash ON messages(content_hash, received_at);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  bank TEXT NOT NULL,
  account_tail TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount INTEGER NOT NULL,
  balance INTEGER,
  counterparty TEXT,
  memo TEXT,
  category TEXT NOT NULL,
  confidence REAL NOT NULL,
  needs_review INTEGER NOT NULL DEFAULT 0,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('text','image')),
  image_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_tx_occurred ON transactions(occurred_at);
CREATE INDEX idx_tx_match ON transactions(direction, amount, occurred_at);

CREATE TABLE sync_state (
  transaction_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sheets','notion')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  remote_id TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (transaction_id, channel)
);
CREATE INDEX idx_sync_status ON sync_state(status, updated_at);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
