# 手机端与普通听众接入

[API 总览](API.md) | [全部方法及参数](../lib/contracts/listener.ts) | [共享类型入口](../lib/contracts/index.ts)

目标是用普通账号完成找歌、播放和维护个人曲库。现有 Web API 和未来原生应用共用这些数据定义，不依赖管理权限、音源脚本或 Web 页面。已有 Subsonic 客户端仍走 `/rest`，不要混用两套会话。

[OpenAPI 3.1](listener.openapi.json) 和[源码版 TypeScript SDK](../lib/sdk/listener.ts) 对应当前 HTTP 行为。规范版本 1.1.0 保留原 HTTP 路径，新增设备登录接口。接口表是听众功能的子集，不包括管理员操作和首次设置。契约的范围不替代服务端鉴权。

## 手机与 PC 设备登录

使用 HTTPS。设备和网页任选一种认证方式，不要混用。设备接口不授予管理权限。登录使用账号密码，只适用于受信任的第一方客户端。

```ts
import { createDeviceClient } from '@/lib/sdk/listener'

let access: string | null = null
const api = createDeviceClient('https://music.example.org', () => access)
const session = await api.request('POST /api/v1/auth/login', {
  body: { username, password, deviceName: '手机' },
})
access = session.accessToken
// 先将 session.refreshToken 放入系统安全存储，不记录日志。
const me = await api.request('GET /api/v1/auth/me', {})
```

- 访问令牌为 JWT，默认 900 秒，作为 `Authorization: Bearer <accessToken>` 发送。不要放在 URL 中。SDK 负责附加请求头，不自动刷新或重放写请求。
- 按 `expiresIn` 提前刷新：向 `POST /api/v1/auth/refresh` 提交 `{refreshToken}`，成功后替换两枚令牌。同一设备只允许一个刷新请求在途，其他请求等待同一个结果。旧刷新凭证再次使用会撤销该设备；刷新结果丢失时重新登录。绝对到期时间为首次登录后 30 天，以 `refreshExpiresAt` 为准。
- 若 `mustChangePassword` 为真，先调用 `POST /api/auth/change-password`，传入当前和新密码。改密后清空本地令牌并重新登录。
- `GET /api/v1/auth/devices` 列出本人已登录设备；`DELETE /api/v1/auth/devices/{id}` 移除指定设备。退出用 `POST /api/v1/auth/logout`，退出所有原生客户端用 `POST /api/v1/auth/logout-all`。网页 Cookie 和 Subsonic 不受设备退出影响。
- 设备令牌使用服务端 AUTH_SECRET 派生的独立密钥。升级前备份数据库，运行 `pnpm exec prisma migrate deploy` 和 `pnpm prisma:generate`，再构建应用。不要在设备端配置服务端密钥。

## 播放地址选择

已登录客户端请求 `POST /api/music-url`，传 `{uid,quality}`。默认 `mode: "proxy"` 返回站内相对路径，按实例地址拼接。管理员可在「站点设置」开启「允许客户端直连音源」，此时 `mode: "direct"` 返回原始地址和实际音质。直连时不要向上游发送本站 Cookie 或 Authorization；源地址可能临时失效或要求特定请求头，可回退到原有 `/api/audio`。禁止持久化或记录直链。关闭开关只阻止后续发放，不能撤回已返回的地址。网页刷新站点设置后生效，优先使用本地缓存；直连播放不经本站中转，也不自动写入本站离线缓存。管理员选项「返回直链前探测音频」默认开启：服务器抽样检查格式、音质和可识别的试听片段，同档换源后再降级。全部失败返回 502。关闭探测后只校验地址，音质以音源声明为准。探测通过不保证客户端网络、跨域和解码兼容性。直连失败或 HTTPS 页面收到 HTTP 地址时回退到中转。不使用独立播放令牌。

## 网页登录与播放

1. 配置实例地址，使用该实例的 Cookie 会话。启动时请求 `GET /api/auth/me`，按 `data.authenticated` 判断，未登录也可能是 200。遇到 `setupRequired`、`setupRecoveryRequired` 或 428 时，请实例维护者处理。
2. `POST /api/auth/login` 提交 JSON `{username,password}`，由 HTTP 客户端保存服务端返回的 Cookie。读取 `data.user.mustChangePassword`，必要时调用 `POST /api/auth/change-password` 并接收更新的 Cookie。受保护接口返回 401 时回到登录，切换账号或服务器时隔离会话和离线数据。
3. `GET /api/platforms` 返回平台及能力。以实际能力展示入口，不写死平台列表。`playable: false` 表示仅浏览；缺少该字段不等于禁用。插件目录用 `/api/platforms/catalog`，内置榜单与推荐歌单用 `/api/discover/*`。
4. `GET /api/search?source=kw&keyword=test&page=1&limit=20`，将示例平台替换成已启用的搜索平台。按 `hasMore` 和 `nextPage` 续页；有 `nextCursor` 就原样编码为 `cursor`，保持其余条件不变。总数未知时不能靠 `total` 结束翻页。游标返回 409 时从第一页重取。
5. 使用结果中的 `uid`，例如 `kg-stored-42`。不要从原始 `songId`、`songmid` 或名称拼接。深链恢复用 `GET /api/track?uid=...`；批量音质用 `POST /api/track`，每批提交 1 到 8 个 UID：`{"uids":["kg-stored-42"]}`。
6. 播放器直接读取 `GET /api/audio?uid=kg-stored-42&quality=320k&v=2`，无需先拿上游直链。歌词为 `GET /api/lyrics?id=kg-stored-42`，没有歌词时允许 `hasLyric: false`；封面为 `GET /api/cover/kg-stored-42`。

## 媒体与弱网

- JSON 请求按 HTTP 状态和 `{success,data?,error?}` 处理。音频、封面和下载成功时读取字节流，不做 JSON 解包。下载错误可能是 `{error: string}`。
- 音频可用 HEAD 预检；拖动进度使用字节范围，例如 `Range: bytes=65536-`。区分完整 200 和部分 206，校验 `Content-Range` 后再续传，不把完整文件拼在残片后面。416 时重新核对长度。503 若有 `Retry-After` 则按提示有限重试，切歌取消旧请求。
- 音质可能回退，优先读取实际响应的 `x-holly-quality` 和 `Content-Type`。排障可记录 `x-holly-audio-request-id`、`x-holly-audio-error`；不记录密码、Cookie 或上游直链。
- 下载走登录后的 `GET /api/download?uid=...&quality=320k`。手机端自行管理本地文件和系统媒体会话，不依赖浏览器 Service Worker。

## 个人曲库

| 操作 | 注意事项 |
| --- | --- |
| 收藏歌曲 | `POST /api/favorites` 提交 `{id: uid}`，取消用 DELETE 查询参数 `id`。列表支持 `limit/offset/q`。 |
| 历史记录 | `POST /api/history` 提交 `{musicInfo}`，不是仅传 UID。删除一条用历史记录 ID，DELETE 集合会清空当前用户的历史。 |
| 自建歌单 | `POST /api/playlists` 成功是 201。加歌提交 `{songIds: [uid]}`，移除传歌单条目 `entryId`，不是歌曲 ID。 |
| 收藏平台歌单 | `/api/playlists/favorites` 使用 `source + playlistId`。与数字 ID 的自建歌单分开存储，取消收藏不删除源歌单。 |

## SDK 示例

```ts
import { createListenerClient } from '@/lib/sdk/listener'

const client = createListenerClient('https://music.example.org')
const me = await client.request('GET /api/auth/me', {})
if (me.authenticated) {
  const page = await client.request('GET /api/favorites', { query: { limit: 20 } })
  const uid = page.list[0]?.songId
  if (uid) {
    const url = client.urlFor('GET /api/audio', { query: { uid, quality: '320k', v: '2' } })
    const response = await client.media('HEAD /api/audio', { query: { uid, quality: '320k', v: '2' } })
    // 用 response.status 判断预检结果，将 url 交给系统播放器。
  }
}
```

参见[按平台能力搜索并取得播放地址](../examples/listener.ts)。SDK 是仓库源码，未发布到 npm；默认使用同源浏览器 fetch。原生客户端通过第二个参数传入支持 Cookie 的请求实现，按实例隔离登录状态。JSON 请求出错检查 ListenerError 的 status、code 和 retryAfter；网络错误和主动取消直接抛出。两个请求方法均支持第三个 AbortSignal 参数。媒体响应保留 HTTP 状态和流，由调用方消费或关闭。不要自动重试写操作。

维护者在更新契约后运行 `pnpm api:generate` 并提交规范文件，`pnpm api:check` 检查是否同步。原生客户端可用规范生成接口代码，但平台能力决定的条件必填参数仍以 TypeScript 联合类型为准。

## 类型示例

仓库内按类型引用即可。不需要安装 Next.js 或使用 Zustand 才能理解这些请求。

```ts
import type { ApiResponse, ListenerApi, ListenerMedia } from '@/lib/contracts'

type Search = ListenerApi['GET /api/search']
const query: Search['query'] = { source: 'kw', keyword: 'test', limit: 20 }
type SearchResponse = ApiResponse<Search['data']>
type AudioRequest = ListenerMedia['GET /api/audio']
```

跨设备队列和断点续播、离线写入去重、运行时版本协商是后续设计项，当前不要假定服务端已支持。新功能优先增加可选字段；删除、改名或改变字段含义需要先提供版本化迁移方案。
