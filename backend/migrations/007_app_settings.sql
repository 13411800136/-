-- 007: 应用设置键值表
-- 持久化运行期可切换的配置（如归档目录）。只新增表，不改历史迁移。
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;