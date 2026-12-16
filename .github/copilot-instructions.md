# Holly Music 开发指引

用中文交流。仓库约定以[根目录 AGENTS.md](../AGENTS.md)和对应子目录规则为准，按任务查阅相关章节。

- Web 使用 Vite、React 19、TypeScript、Tailwind CSS v4 和 Zustand。页面在 `frontend/src/` 通过 React Router 注册。复用根目录的 `components/`、`hooks/` 和 `lib/`。
- Next.js 16 提供 `app/api/` 和 `app/rest/`（Subsonic）。前端通过 `lib/api/` 请求，业务逻辑在 `lib/services/`。外部调用设置超时并处理错误，生产日志使用 `logger`。
- 修改音源时保持 LX、Web、iOS 和 Subsonic 兼容。自定义脚本在 `config/music-sources.json` 注册。删除或重命名前提供迁移步骤并更新配置。修改 LX 核心前说明原因，仅在确认模拟逻辑需更新时动其测试和兼容脚本。
- 不提交凭据。提出新增大型依赖前检查 `package.json` 并征求同意。
- 使用 pnpm。联合开发用 `pnpm dev:all`，仅后端用 `pnpm dev`。按根目录的验收要求选择检查。PR 聚焦单项变更并提供复现步骤。
