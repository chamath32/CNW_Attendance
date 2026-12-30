-- Migration 0004: Web Push Subscriptions for Real-Time Background Mobile Notifications
-- Does NOT modify any existing attendance, salary, advance, or petty cash tables.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  employee_id TEXT,
  role TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subs_emp ON push_subscriptions(employee_id);
CREATE INDEX IF NOT EXISTS idx_push_subs_role ON push_subscriptions(role);
