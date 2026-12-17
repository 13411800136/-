-- F（R01）受控设备：账号可要求仅在已登记设备登录。
ALTER TABLE users ADD COLUMN device_control_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN device_id TEXT;

CREATE TABLE device_bindings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  revoked_at TEXT,
  revoked_by TEXT REFERENCES users(id),
  UNIQUE (user_id, device_id)
) STRICT;

CREATE INDEX idx_device_bindings_user ON device_bindings(user_id, status);
CREATE INDEX idx_sessions_device ON sessions(user_id, device_id);
