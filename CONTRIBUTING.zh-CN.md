[English](CONTRIBUTING.md) · **简体中文**

# 贡献指南

感谢你对 Holly Music 的兴趣！欢迎提交 Issue、Pull Request 或改进音源脚本。

> 📢 **第一次参与开源？** 从带 [`good first issue`](https://github.com/redcatH/HollyMusic/labels/good%20first%20issue) 标签的 Issue 入手，这些是适合新人的任务；使用问题和想法讨论请到 [Discussions](https://github.com/redcatH/HollyMusic/discussions)。

## 🐛 提交 Issue

- Bug 报告请使用 Bug Report 模板，附上复现步骤、预期/实际行为、环境信息（部署方式 / 浏览器 / 版本）
- 功能建议请使用 Feature Request 模板，说明使用场景与期望效果
- 提交前请先搜索是否已有相同 Issue，避免重复

## 🔧 开发准备

### 环境要求

- Node.js 24 LTS（版本范围见 `.node-version`，与 CI、Docker 镜像一致）
- pnpm 10.22.0（前后端版本均由 `package.json` 的 `packageManager` 字段锁定，`corepack enable` 后自动匹配）

### 本地启动

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm -C frontend install --frozen-lockfile
test -f .env || cp .env.example .env
openssl rand -hex 32
```

将最后一条命令生成的随机值填入新建的 `.env` 的 `AUTH_SECRET`。保留已有密钥，确认 `DATABASE_URL` 指向独立开发库。应用已有迁移即可，首次启动无需新建迁移。

```bash
pnpm prisma:generate
pnpm exec prisma migrate deploy
pnpm dev:all
```

在可信网络打开 [Web 前端](http://localhost:5173)，设置新库的管理员密码。Vite 将 API 请求转发到 3000 端口。详见[开发指南](docs/DEVELOPMENT.md)。漏洞请按[安全政策](SECURITY.md#中文)私下报告。

## 提交前检查

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm -C frontend test
pnpm build:all
```

CI 还会校验发布元数据、听众 API 契约、听众端集成流程和双架构 Docker 首次启动。修改首页时请同步中英文版本。

## 🔄 提交与 PR 流程

### 分支策略

- 基于 `main` 分支创建 feature 分支：`feat/<简短描述>`、`fix/<简短描述>`
- 不要直接向 `main` 提交

### Commit Message

遵循 [约定式提交](https://www.conventionalcommits.org/zh-hans/)：

```
<type>(<scope>): <subject>

[可选 body]
[可选 footer]
```

常用 type：

| type | 说明 |
|------|------|
| `feat` | 新功能 |
| `fix` | Bug 修复 |
| `docs` | 文档变更 |
| `style` | 代码格式（不影响功能） |
| `refactor` | 重构（非新功能、非修 Bug） |
| `perf` | 性能优化 |
| `test` | 测试相关 |
| `chore` | 构建 / 工具 / 依赖变更 |

示例：`feat(player): 支持锁屏拖动进度`、`fix(auth): 修复重启反复要求改密`

### Pull Request

1. PR 请使用 Pull Request 模板填写
2. 一个 PR 只做一件事，保持变更聚焦
3. 描述清楚「改了什么」「为什么改」「如何测试」
4. 确保本地 `pnpm lint`、`pnpm typecheck`、`pnpm test` 通过（CI 也会自动检查）
5. 如涉及数据库 schema 变更，请创建新的 Prisma migration

### 合并与署名

- PR 以 **Squash and merge** 方式合入 `main`：一个 PR 对应 `main` 上一个提交，保持线性历史
- 合并提交的 **author 自动归属 PR 发起者**；其他参与者（包括一起改过代码的维护者）会以 `Co-authored-by` 尾注保留署名，贡献计入 GitHub 贡献图
- 更新日志由提交标题自动生成（见下方「发布」），请把 PR 标题当作更新日志条目来写：说清楚「改了什么、对用户意味着什么」

## ⚠️ 注意事项

- LX 自定义音源由 `lib/music-core/` 加载和执行。修改兼容引擎前请说明原因，保留 CommonJS 加载、沙箱和子进程隔离。协议参考 `lx-music-desktop-master/`。
- 平台原生能力使用 TypeScript 实现。内置平台适配器保留 `musicSearch`、`musicInfo`、`lyric`、`pic` 和 `musicUrl` 接口。
- 涉及鉴权、用户数据的改动请额外说明安全考量
- 新增常规 JSON API 接口（协议兼容路由除外）请遵循统一响应格式 `{ success, data?, error? }`

## 📦 发布

版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)：

- `MAJOR`：不兼容的 API 变更
- `MINOR`：向后兼容的新功能
- `PATCH`：向后兼容的 Bug 修复

更新日志由 git-cliff 根据提交标题生成草稿，经发布准备 PR 审阅后，与两个 package 的版本号一起合入 `main`。目标提交的 CI 成功后再打 tag，发布双架构镜像和 GitHub Release；发布任务不向受保护分支回写。具体命令和失败恢复见[维护者发布指南](docs/releasing.md)。

---

再次感谢你的贡献！如有疑问，欢迎提 Issue 讨论。
