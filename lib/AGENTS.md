# lib 业务层

沿用根目录的日志、缓存、数据库和音源兼容约定。管理器和缓存统一导出单例，调用方复用已有实例。错误记录必要上下文后抛出含明确说明的异常，日志中避免敏感信息。

| 任务 | 入口与约束 |
|---|---|
| 多源路由 | `music-source-manager.ts` 的 `musicSourceManager`，保持优先级、音质回退和 MD5 热重载 |
| 缓存 | `cache-manager.ts` 的 `searchCache`、`urlCache`，保留 TTL |
| 数据库 | `db.ts` 的 `upsertMusicInfo` 保留 checksum 校验 |
| 下载 | `server/download-utils.ts` 的 `isValidUrl`、`sanitizeFilename` 和 `RateLimiter` |
| 认证与配置 | `auth.ts`、`config-sync.ts`、`config-validator.ts` |
| LX 兼容 | 修改 `music-core/` 时遵循其 [AGENTS.md](music-core/AGENTS.md) |
