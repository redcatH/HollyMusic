# LX 自定义音源兼容引擎

只维护 LX 必需的搜索、歌曲信息、歌词、封面与播放地址兼容能力。平台原生功能使用 TypeScript 实现，歌单、榜单和发现页放在 `lib/services/discovery-service.ts`，原生歌词放在 `lib/server/music-lyric.ts`。

## 源码与运行方式

- 编辑 `src/*.ts`。`pnpm build:core` 使用本目录的 tsconfig 生成 `dist/` 中的 CommonJS 与类型声明。产物不提交，保留 `require('./dist/index')` 直接返回模拟器构造函数的行为。
- `src/protocol.ts` 定义音源、调用参数和进程消息类型。`src/index.ts` 实现 LX 环境，用户脚本保持 JavaScript。保留 `musicUrl`、`lyric`、`pic` 的请求格式和 `qualitys` 拼写。
- `src/runner-client.ts` 管理进程和恢复，`src/runner.ts` 是 Node 子进程入口，`src/sandbox.ts` 维护 VM 边界。保持隔离、权限白名单、超时与清理逻辑。脚本运行结果需要运行时校验。
- `src/request.ts` 封装 HTTP 请求，`src/music-pic.ts` 处理原生封面。除必要的上游 API 适配，不改动 `src/weapi.ts` 和 `src/wy-eapi.ts` 的算法。
- 搜索实现统一放在 `../adapters/search/`，`music-search.js` 和 `tx-search.js` 仅为 Node 24 兼容入口。

改动后用 `pnpm test lib/music-core` 检查协议与进程行为。调整产物位置或加载方式时一并核实管理页预检、`lib/source-testing/child.cjs`、调试脚本及 Next.js standalone 打包。
