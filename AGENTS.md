# Holly Music 仓库协作说明

用中文交流。修改子目录时遵循沿途适用的 `AGENTS.md`。

## 架构与边界

- Web 页面在 `frontend/src/`，新增页面通过 React Router 注册。使用 Vite、React 19、Tailwind CSS v4 和 Zustand。共享组件与 hooks 位于根目录的 `components/` 和 `hooks/`。`@@/*` 指向前端源码，`@/*` 指向仓库根目录。
- 前端通过 `lib/api/` 访问 Next.js 16 App Router 提供的 `app/api/` 和 `app/rest/`（Subsonic）。新接口放在 `app/api/`，业务逻辑放在 `lib/services/`。组件不直接调用服务端实现。
- `lib/contracts/` 的听众契约仅使用相对路径和 ES 标准库，跨层使用类型导入。保持 Web、iOS 和 Subsonic 兼容。
- Prisma + SQLite 使用 `DATABASE_URL`。通过 `prisma migrate dev` 生成迁移。保留 `lib/db.ts` 的 upsert checksum 校验。

## 编码与安全

- 遵循现有 TypeScript 风格，尽量为导出函数和组件标注类型。使用函数式组件、React hooks、refs 和 Tailwind 原子类，不直接操作 DOM。优先复用现有工具和 hooks。
- 组件用 PascalCase，函数用 camelCase，常量用 UPPER_SNAKE_CASE。依次导入第三方包、`lib/` 和 `hooks/`、同目录模块。
- 生产日志使用 `@/lib/logger` 的 `logger`，不用 `console.log`。缓存复用 `@/lib/cache-manager` 的 `searchCache`、`urlCache` 单例。外部请求设置超时并处理错误。
- 不忽略类型错误，不提交 `.env` 或凭据。避免引入大型依赖，提出新增依赖前先查看 `package.json` 并征求同意。

## 音源与兼容

- `lib/music-source-manager.ts` 同档先尝试其他音源，再按现有策略降档。保留母带、Hi-Res、多声道和立体声兼容行为。
- 自定义脚本遵循 `custom-sources/` 的现有格式，在 `config/music-sources.json` 注册。保留每次请求检查 MD5 并热重载的机制。删除或重命名现有脚本前须提供迁移步骤并更新配置。
- LX 引擎在 `lib/music-core/src/` 使用 TypeScript 开发，通过 `pnpm build:core` 编译为 CommonJS。用户仍导入原始 JS 音源，保持协议兼容。保留 `musicSearch`、`musicInfo`、`lyric`、`pic` 和 `musicUrl`。
- 修改网络或音源解析时，保持 LX 自定义音源脚本的协议兼容、沙箱和子进程隔离。平台原生能力使用 TypeScript 实现。修改兼容引擎或协议参考 `lx-music-desktop-master/` 的核心逻辑前说明原因。

## 开发与验收

使用 Node.js 24 和 pnpm 10.22.0。按[贡献指南](CONTRIBUTING.zh-CN.md)安装两套依赖并初始化开发库。`pnpm dev:all` 联合开发，`pnpm dev` 仅启动后端。

- 按影响范围选择 `pnpm lint`（仓库 ESLint 配置）、`pnpm typecheck`、后端 `pnpm test`、前端 `pnpm -C frontend test`。跨层集成或构建变更验证 `pnpm build:all`。
- 修改听众契约时执行 `pnpm api:check`。首页变更同步维护 README.md 和 README.zh-CN.md。
- 发布时按[发布指南](docs/releasing.md)核对两套包版本及更新日志，执行 `pnpm release:check` 和 `pnpm test:release`。
- 每个 PR 聚焦一项功能或修复，说明变更和复现步骤。提交信息示例为 `fix(api): handle timeout for music-url route`。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
