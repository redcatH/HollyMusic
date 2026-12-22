# 更新日志

重要变更先在发布准备 PR 中审阅并合并，再创建版本 tag。历史说明与迁移指导保留在此文件；完整发布记录见 [GitHub Releases](https://github.com/redcatH/HollyMusic/releases)，操作步骤见 [发布指南](docs/releasing.md)。

版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。v0.30.3 及以前缺失的正式版记录已按 GitHub Release 补齐；历史预发布说明保留在对应版本内。

## v0.36.0（2026-12-22）

**完整对比**：[v0.35.0 → v0.36.0](https://github.com/redcatH/HollyMusic/compare/v0.35.0...v0.36.0)

### 🐛 搜索修复

- 修复 preview.1 在 Webpack 打包后无法加载公共请求模块的问题，恢复 QQ 音乐、网易云音乐、酷我、酷狗和咪咕的单曲搜索。
- 网易云单曲搜索改用 Cloud Search 接口，保留分页、歌曲 ID 和音质信息。详见 [#152](https://github.com/redcatH/HollyMusic/pull/152)。

### ♻️ 重构优化

- LX 自定义音源兼容引擎迁移至 TypeScript 源码（`lib/music-core/src/`），运行时仍输出 CommonJS；同步清理 `lx-env-simulator/` 旧目录与相关文档，用户导入的 JS 音源保持兼容，无需重新导入。
- 构建、测试、类型检查与调试脚本统一先执行 `pnpm build:core` 生成 `lib/music-core/dist/`，Next.js standalone 仅追踪该产物目录。

### 升级提示

升级前备份 SQLite 数据库。源码部署时先执行 `pnpm install` 与 `pnpm build:all`，无需重新导入已有自定义音源。

## v0.35.0（2026-12-16）

**完整对比**：[v0.34.0 → v0.35.0](https://github.com/redcatH/HollyMusic/compare/v0.34.0...v0.35.0)

### ✨ 新增功能

- Web 播放器支持逐词歌词高亮，OpenSubsonic 客户端可获取逐词歌词；已有歌词缓存会在后台升级，同时保留普通歌词和翻译回退。 (#148)

### 🐛 修复

- 修复共享音频下载期间快进可能回到起点的问题。 (#148)

## v0.34.0（2026-12-15）

**完整对比**：[v0.33.2 → v0.34.0](https://github.com/redcatH/HollyMusic/compare/v0.33.2...v0.34.0)

### ✨ 新增功能

- 手机和桌面客户端可通过 JWT 登录、刷新会话和管理设备，同时保留网页 Cookie 和 Subsonic 接入方式。
- 站点设置新增音源直连（默认关闭）与直链探测（默认开启）。探测失败时优先尝试同音质的其他音源，再降级；网页直连播放失败时可回退至中转。
- 更新多平台搜索和播放架构，提供客户端 SDK、OpenAPI 契约和接入示例。

### 📝 文档

- 补充 iOS 客户端链接、部署和发布通道说明，以及中英文项目指南与私密安全问题报告方式。

### 升级提示

升级前备份 SQLite 数据库。源码部署请执行 `pnpm exec prisma migrate deploy` 和 `pnpm prisma:generate`，生产环境配置至少 32 字符的 `AUTH_SECRET`。

## ✨ 新增功能

- **listener**：upgrade search and playback architecture, add device sessions and verified direct streams


### 📝 文档

- link the Holly Music iOS client
- clarify Holly Music setup, release channels and listener features
- add English and Chinese project guides and private security reporting (#146)

## v0.33.2（2026-12-03）

**完整对比**：[v0.33.1 → v0.33.2](https://github.com/redcatH/HollyMusic/compare/v0.33.1...v0.33.2)

### 新增功能

- 播放条与歌词面板在歌手旁显示歌曲来源平台标识，便于分辨聚合搜索结果来自哪个音源；歌词面板同时显示当前实际播放音质，无损档位高亮。

### 问题修复

- 调整歌词面板操作区布局：桌面端改为三栏结构，播放控制居中，左侧为播放模式与音质切换，右侧为收藏、分享与队列入口；移动端自适应换行，收藏不再独占一行。
- 歌词面板顶部补充「歌词」标题，底部控制区改为多段渐变遮罩，歌词滚动到控制区附近时过渡更自然。

### 升级说明

- 这是问题修复版本，发布双架构镜像并推进 `latest` 通道，不包含数据库迁移。

## v0.33.1（2026-12-02）

**完整对比**：[v0.33.0 → v0.33.1](https://github.com/redcatH/HollyMusic/compare/v0.33.0...v0.33.1)

### 问题修复

- 修复收藏的平台歌单在 Subsonic 客户端中打开为空、网页端歌单详情接口 `/api/discover/playlists/[id]` 返回 500 的问题。部分平台（如汽水音乐）的歌单接口在最后一页仍返回下一页游标，平台插件据此报告「还有下一页」并在其后的空页上报错，导致整个歌单加载失败。现在平台插件给出可信总数时，服务端取满总数即停止翻页，不再请求末页之后的空页。网页发现页通过单页接口显示第一页，此前不受影响。
- 修复平台收藏歌单的快照封面失效时，Subsonic 无法回退到实时封面的问题；回退依赖同一个歌单详情流程，随上一条一并恢复。

### 升级说明

- 这是问题修复版本，发布双架构镜像并推进 `latest` 通道，不包含数据库迁移。
- 网页端的「加载更多」是否还有下一页由平台插件决定。汽水音乐等插件的脚本由部署者自行维护，建议同步修正：仅当上游明确还有下一页时返回 `nextCursor`，末页没有歌曲时返回空 `items` 而不是报错。

## v0.33.0（2026-11-30）

**完整对比**：[v0.32.0 → v0.33.0](https://github.com/redcatH/HollyMusic/compare/v0.32.0...v0.33.0)

### 新增功能

- **母带与多声道音质**：音质菜单新增母带、Hi-Res、空间混音与六声道版。取流失败时先在支持同一档位的其他音源间尝试，再逐级降档；歌名旁显示实际播放的档位。「优先环绕」开关默认关闭，开启后优先尝试六声道版，回退立体声。打开已有歌单、收藏或播放历史时会补查音质信息，歌曲行显示最高已知立体声档位。下载弹窗列出已识别的档位。
- **平台插件**：管理员可在「系统管理 → 平台插件」导入目录脚本，为一个或多个平台提供单曲搜索、歌单、分类、榜单和漫游内容。导入后自动启用，测试可在导入后按需进行。插件请求支持自定义请求头与文本响应，并提供跨调用的键值存储，令牌等少量数据可在服务端内存中复用。详见[平台插件开发指南](https://github.com/redcatH/HollyMusic/blob/v0.33.0/docs/platform-plugins.md)。

### 问题修复

- 修复以 MP4/M4A 容器提供的音源无法播放、日志报 `AUDIO_PARSE_FAILED` 的问题。探测现在只读取元数据，不再因文件大于采样而失败，也不会为此额外下载媒体数据；码率、声道、位深等校验保持不变。
- 修复网易云歌单详情无法打开的问题。网易云已停止服务旧的转发接口，歌单详情改走 EAPI 通道，与上游 lx-music-desktop v2.12.7 的修复一致。
- 打开已有歌单、收藏或播放历史时刷新歌曲音质信息，无需重新添加。

### 升级说明

- 这是正式版本，发布双架构镜像并推进 `latest` 通道。
- 从 `v0.32.0` 升级新增平台插件数据表。Docker 启动流程自动应用迁移；源码部署需运行 `pnpm exec prisma migrate deploy`。升级前备份数据库、配置和音源目录。
- 平台插件为可选的目录数据来源，不启用时搜索与发现继续使用内置接口。真实平台脚本由部署者自行维护并确认授权，仓库只提供不访问真实平台的离线 demo。
- 音质可播放档位取决于歌曲、已启用的音源和浏览器；环绕输出取决于浏览器和播放设备。

## v0.32.0（2026-11-13）

**完整对比**：[v0.31.1 → v0.32.0](https://github.com/redcatH/HollyMusic/compare/v0.31.1...v0.32.0)

### ✨ 新增功能

- **download**：allow choosing audio quality
- **history**：allow deleting individual play records

## v0.31.1（2026-11-06）

**完整对比**：[v0.31.0 → v0.31.1](https://github.com/redcatH/HollyMusic/compare/v0.31.0...v0.31.1)

### 🐛 问题修复

- 音源测试支持选择单个或多个平台，开始测试、完整检查和重试失败项均按所选范围执行。部分重测保留其他平台的历史结果，展示检测时间并只统计本轮进度。([#137](https://github.com/redcatH/HollyMusic/pull/137))
- 「最近测试」列表可直接删除报告或待处理候选，并清理对应的试听音频；已导入音源继续保留。([#137](https://github.com/redcatH/HollyMusic/pull/137))

### 📝 文档

- 更新首页文档，突出近期功能及音源测试流程。

### 升级说明

- 从 v0.31.0 升级无需新增数据库迁移，原有音源、测试歌曲和报告继续保留。

## v0.31.0（2026-11-05）

**完整对比**：[v0.30.5 → v0.31.0](https://github.com/redcatH/HollyMusic/compare/v0.30.5...v0.31.0)

### 新增功能

- 音源列表和平台矩阵可点击名称打开共用详情窗口，集中展示当前脚本、完整订阅地址和脚本更新时间，支持复制及编辑订阅地址。
- 管理员可下载当前已安装的音源 JS 脚本，用于备份、分享及重新导入；导出保留原始字节，不重新拉取上游内容。
- 正式提供音源测试流程：各平台配置测试歌曲，上传、订阅和更新先形成候选，支持快速检测、完整检查、试听、取消、重试及更新前后对比，由用户确认导入和启用平台。
- 关于页面显示当前应用版本。

### 问题修复

- 保存订阅地址不替换当前脚本、不改变脚本更新时间；后续更新继续经过测试和确认，旧地址对应的候选不能覆盖新配置。
- 打开已有音源的测试窗口仅预校验，明确开始后才保存测试记录；未测试的上传及订阅候选可从「最近测试」的待处理区域恢复。
- 修复音源子进程权限参数和聚合脚本并发请求排队兼容问题。
- 加强试听片段及不完整音频识别，修复正式播放与离线缓存误用异常音频的问题，并支持清理、恢复受影响的缓存。

### 升级说明

- 这是正式版本，发布双架构镜像并推进 `latest` 通道。
- 从 `v0.31.0-preview.2` 升级无需新增数据库迁移。账号、收藏、歌单、音源配置和有效测试报告继续使用。
- 从 `v0.30.5` 升级新增 `SourceTestDraft` 表；Docker 启动流程自动应用迁移，源码部署需运行 `pnpm exec prisma migrate deploy`。升级前备份数据库、配置和音源目录。
- 保存新订阅地址后，点击「拉取并测试更新」获取候选并确认应用。单独下载的 JS 文件不保留订阅关系，需要持续更新时同时分享订阅链接。
- 详细操作及检测含义见 [音源测试说明](https://github.com/redcatH/HollyMusic/blob/v0.31.0/docs/source-testing.md)。

## v0.30.5（2026-11-04）

**完整对比**：[v0.30.3 → v0.30.5](https://github.com/redcatH/HollyMusic/compare/v0.30.3...v0.30.5)

### 🐛 问题修复

- 修复发布镜像清单丢失版本号与来源提交注解、导致发布流程中断的问题。显式发布 OCI 多架构索引，并增加回归测试。
- 包含 v0.30.4 的全部修复：部分音源分组日志导致播放地址解析失败，以及搜索渠道按钮边框裁切。（[#134](https://github.com/redcatH/HollyMusic/pull/134)）

### 升级说明

- v0.30.4 的镜像已上传，但发布流程因清单注解缺失中断，未更新 latest 或创建 GitHub Release；其标签和镜像保持不变。
- 建议从 v0.30.3 直接升级至本版本。源码部署使用 Node.js 24 和 pnpm 10.22.0；工程与依赖更新详见 [v0.30.4 说明](https://github.com/redcatH/HollyMusic/blob/v0.30.4/docs/releases/v0.30.4.md)。

## v0.30.4（2026-11-03）

**完整对比**：[v0.30.3 → v0.30.4](https://github.com/redcatH/HollyMusic/compare/v0.30.3...v0.30.4)

### 🐛 问题修复

- 修复部分音源调用分组日志方法时解析播放地址失败、未缓存歌曲无法播放的问题。（[#134](https://github.com/redcatH/HollyMusic/pull/134)）
- 修复搜索页未选中渠道按钮的边框被横向滚动容器裁切的问题。（[#134](https://github.com/redcatH/HollyMusic/pull/134)）
- 修正版本号与历史更新日志，发布前校验版本元数据和 main CI，避免发布信息与实际代码不一致。（[#131](https://github.com/redcatH/HollyMusic/pull/131)）

### 🔧 工程与依赖

- 统一前后端依赖和工具链，增加 amd64、arm64 两种架构的容器验证。（[#130](https://github.com/redcatH/HollyMusic/pull/130)）
- 将 CI 的 setup-node 升级至 v7。（[#132](https://github.com/redcatH/HollyMusic/pull/132)）
- 调整 Dependabot 为按月分组更新，安全更新继续保持开启。（[#133](https://github.com/redcatH/HollyMusic/pull/133)）

### 升级说明

- 源码部署请使用 Node.js 24 和 pnpm 10.22.0；Docker 部署可更新至本版本镜像。

## v0.30.3（2026-10-30）

**完整对比**：[v0.30.2 → v0.30.3](https://github.com/redcatH/HollyMusic/compare/v0.30.2...v0.30.3)

### 🐛 问题修复

- **search**：paginate platform results and load complete toplists (#129)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/129)）

## v0.30.2（2026-10-28）

**完整对比**：[v0.30.1 → v0.30.2](https://github.com/redcatH/HollyMusic/compare/v0.30.1...v0.30.2)

### 🐛 问题修复

- **player**：preserve shuffle history and playback queue order

## v0.30.1（2026-10-28）

**完整对比**：[v0.30.0 → v0.30.1](https://github.com/redcatH/HollyMusic/compare/v0.30.0...v0.30.1)

### 🐛 问题修复

- **mobile**：improve player actions and add screen wake lock
- **favorites**：add search across saved songs


### ♻️ 重构优化

- **brand**：centralize generic logo and preserve holly drafts


### 🔧 工程与依赖

- remove unused root HTTP test file
- remove unused legacy code and assets

## v0.30.0（2026-10-21）

**完整对比**：[v0.29.5 → v0.30.0](https://github.com/redcatH/HollyMusic/compare/v0.29.5...v0.30.0)

### ✨ 新增功能

- **站点设置**：管理员可配置站点名称与简介，默认使用 Holly Music 和「把时间交给音乐」，支持预览与恢复默认值。
- **统一品牌展示**：导航、登录、浏览器标题、分享页与 PWA 清单同步使用站点设置；保留项目署名和「关于 Holly Music」。
- **离线体验**：保留最近成功的公开站点设置，PWA 清单优先联网并支持离线回退。

### ✅ 验证

- 通过 732 项后端测试、337 项前端测试、类型检查及前后端生产构建。
- 完成桌面、手机长名称布局、设置保存与重置、分享转义及真实 Service Worker 离线启动验证。

## v0.29.5（2026-10-20）

**完整对比**：[v0.29.4 → v0.29.5](https://github.com/redcatH/HollyMusic/compare/v0.29.4...v0.29.5)

### 🐛 问题修复

- 优化播放体验与更新安卓播放优化说明 (#124)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/124)）

## v0.29.4（2026-10-20）

**完整对比**：[v0.29.3 → v0.29.4](https://github.com/redcatH/HollyMusic/compare/v0.29.3...v0.29.4)

### ✨ 新增功能

- **playlists**：add platform playlist favorites
- **subsonic**：expose platform playlist favorites（[@redcatH](https://github.com/redcatH/HollyMusic/pull/125)）


### 🐛 问题修复

- **ui**：use full width for mobile playlist details
- **ui**：compact mobile discovery header
- **subsonic**：resolve prefixed playlist covers


### 📝 文档

- **readme**：explain iOS EQ background playback compatibility

## v0.29.3（2026-10-20）

**完整对比**：[v0.29.2 → v0.29.3](https://github.com/redcatH/HollyMusic/compare/v0.29.2...v0.29.3)

### 🐛 问题修复

- **player**：restore native playback when disabling EQ on iOS

## v0.29.2（2026-10-20）

**完整对比**：[v0.29.1 → v0.29.2](https://github.com/redcatH/HollyMusic/compare/v0.29.1...v0.29.2)

### 🐛 问题修复

- **pwa**：修复快速下载时本地歌曲缓存被提前放弃 (#123)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/123)）

## v0.29.1（2026-10-19）

**完整对比**：[v0.29.0 → v0.29.1](https://github.com/redcatH/HollyMusic/compare/v0.29.0...v0.29.1)

### ✨ 新增功能

- **player**：重设计声音设置页面并修复 EQ 开关 (#122)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/122)）

## v0.29.0（2026-10-19）

**完整对比**：[v0.29.0-preview.2 → v0.29.0](https://github.com/redcatH/HollyMusic/compare/v0.29.0-preview.2...v0.29.0)

### ✨ 新增功能

- **discovery**：添加 QQ 推荐歌单选项 (#120)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/120)）


### v0.29.0-preview.2（2026-10-19）

**完整对比**：[v0.29.0-preview.1 → v0.29.0-preview.2](https://github.com/redcatH/HollyMusic/compare/v0.29.0-preview.1...v0.29.0-preview.2)

#### ✨ 新增功能

- **player**：添加兼容 PWA 的十段均衡器 (#118)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/118)）


#### 🐛 问题修复

- **sources**：sync LX search APIs and complete playlist pagination (#119)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/119)）


### v0.29.0-preview.1（2026-10-19）

**完整对比**：[v0.28.0 → v0.29.0-preview.1](https://github.com/redcatH/HollyMusic/compare/v0.28.0...v0.29.0-preview.1)

#### ✨ 新增功能

- **pwa**：完善离线播放与应用安装功能 (#117)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/117)）

## v0.28.0（2026-10-16）

**完整对比**：[v0.28.0-preview.4 → v0.28.0](https://github.com/redcatH/HollyMusic/compare/v0.28.0-preview.4...v0.28.0)

### 🐛 问题修复

- **docker**：发布经过验证的 AMD64 和 ARM64 镜像 (#116)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/116)）


### v0.28.0-preview.4（2026-10-15）

**完整对比**：[v0.28.0-preview.3 → v0.28.0-preview.4](https://github.com/redcatH/HollyMusic/compare/v0.28.0-preview.3...v0.28.0-preview.4)

#### 🐛 问题修复

- **subsonic**：统一网页音质选择并修复原格式与码率映射 (#114)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/114)）


### v0.28.0-preview.3（2026-10-15）

**完整对比**：[v0.28.0-preview.2 → v0.28.0-preview.3](https://github.com/redcatH/HollyMusic/compare/v0.28.0-preview.2...v0.28.0-preview.3)

#### ✨ 新增功能

- **player**：刷新后保留音量并恢复播放队列与进度 (#113)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/113)）


### v0.28.0-preview.2（2026-10-15）

**完整对比**：[v0.28.0-preview.1 → v0.28.0-preview.2](https://github.com/redcatH/HollyMusic/compare/v0.28.0-preview.1...v0.28.0-preview.2)

#### 🐛 问题修复

- **ci**：修复 preview 镜像发布与累计更新说明 (#112)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/112)）


### v0.28.0-preview.1（2026-10-15）

**完整对比**：[v0.27.3 → v0.28.0-preview.1](https://github.com/redcatH/HollyMusic/compare/v0.27.3...v0.28.0-preview.1)

#### ✨ 新增功能

- **auth**：支持网页首次初始化并兼容历史部署 (#110)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/110)）

## v0.27.3（2026-10-09）

**完整对比**：[v0.27.2 → v0.27.3](https://github.com/redcatH/HollyMusic/compare/v0.27.2...v0.27.3)

### 🐛 问题修复

- **pwa**：修复 iOS 独立模式首次打开时的底部空白 (#108)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/108)）

## v0.27.2（2026-10-09）

**完整对比**：[v0.27.1 → v0.27.2](https://github.com/redcatH/HollyMusic/compare/v0.27.1...v0.27.2)

### 🐛 问题修复

- **player**：修复歌词自动跟随导致底部留白 (#107)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/107)）


### 📝 文档

- **readme**：精简项目介绍并更新脱敏界面截图 (#106)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/106)）

## v0.27.1（2026-10-09）

**完整对比**：[v0.27.0 → v0.27.1](https://github.com/redcatH/HollyMusic/compare/v0.27.0...v0.27.1)

### 🐛 问题修复

- **ui**：修复桌面主面板滚动条超出圆角并稳定内容布局 (#105)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/105)）

## v0.27.0（2026-10-08）

**完整对比**：[v0.26.6 → v0.27.0](https://github.com/redcatH/HollyMusic/compare/v0.26.6...v0.27.0)

### ✨ 新增功能

- **ui**：新增可切换主题并优化桌面、移动端与 PWA 体验 (#103)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/103)）

## v0.26.6（2026-10-03）

**完整对比**：[v0.26.5 → v0.26.6](https://github.com/redcatH/HollyMusic/compare/v0.26.5...v0.26.6)

### 📝 文档

- **ui**：explain NetEase CSV export (#101)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/101)）

## v0.26.5（2026-10-03）

**完整对比**：[v0.26.4 → v0.26.5](https://github.com/redcatH/HollyMusic/compare/v0.26.4...v0.26.5)

### ✨ 新增功能

- **playlist**：import QQ public playlists (#99)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/99)）


### 📝 文档

- **readme**：clarify playlist import matrix (#100)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/100)）

## v0.26.4（2026-10-03）

**完整对比**：[v0.26.3 → v0.26.4](https://github.com/redcatH/HollyMusic/compare/v0.26.3...v0.26.4)

### ✨ 新增功能

- **playlist**：import NetEase CSV playlists (#98)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/98)）


### 🐛 问题修复

- **admin**：用户列表同时显示最近登录和最近活跃 (#97)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/97)）

## v0.26.3（2026-09-30）

**完整对比**：[v0.26.2 → v0.26.3](https://github.com/redcatH/HollyMusic/compare/v0.26.2...v0.26.3)

### ✨ 新增功能

- 支持从歌单移除歌曲并优化多渠道搜索 (#95)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/95)）

## v0.26.2（2026-09-28）

**完整对比**：[v0.26.1 → v0.26.2](https://github.com/redcatH/HollyMusic/compare/v0.26.1...v0.26.2)

### ✨ 新增功能

- **admin**：音源平台矩阵与批量管理，完善配置并发和失败恢复 (#81)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/81)）


### 🐛 问题修复

- **auth**：redirect to login after logout (#94)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/94)）

## v0.26.1（2026-09-21）

**完整对比**：[v0.26.0 → v0.26.1](https://github.com/redcatH/HollyMusic/compare/v0.26.0...v0.26.1)

### 🐛 问题修复

- **player/favorites**：修复单曲循环与时长归零，完善收藏竞态及歌单事务 (#88)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/88)）

## v0.26.0（2026-09-06）

**完整对比**：[v0.25.0 → v0.26.0](https://github.com/redcatH/HollyMusic/compare/v0.25.0...v0.26.0)

### 🛡️ 安全修复

- **security**：音源脚本改在 vm 沙箱执行，移除主进程 eval (#79)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/79)）
- **security**：音源执行迁入独立子进程，叠加进程隔离与权限加固 (#80)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/80)）


### 🔧 工程与依赖

- **release**：同步 v0.22.1~v0.25.0 更新日志与版本号

## v0.25.0（2026-09-06）

**完整对比**：[v0.24.3 → v0.25.0](https://github.com/redcatH/HollyMusic/compare/v0.24.3...v0.25.0)

### ✨ 新增功能

- **playlist**：完善歌单管理、搜索与多音源详情 (#77)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/77)）


### 🐛 问题修复

- **auth**：在服务启动时初始化用户 (#76)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/76)）


### 🔧 工程与依赖

- 移除误提交的空 node.js 文件
- gitignore 忽略 Next.js dev 日志与 GUI 测试截图

## v0.24.3（2026-08-25）

**完整对比**：[v0.24.2 → v0.24.3](https://github.com/redcatH/HollyMusic/compare/v0.24.2...v0.24.3)

### ✨ 新增功能

- **player**：频谱无分析数据时降级为合成动画


### 🐛 问题修复

- **player**：修复 iOS PWA 退后台停播


### 🔧 工程与依赖

- **deps**：批量合并 dependabot 升级 #46-#53
- **deps**：bump react and @types/react
- **deps**：bump dayjs from 1.11.19 to 1.11.21
- **deps-dev**：bump eslint from 9.39.2 to 9.39.5
- **deps**：bump needle from 3.3.1 to 3.5.0
- **deps-dev**：bump eslint-config-next from 16.1.1 to 16.3.1
- **deps**：bump react-use from 17.6.0 to 17.6.1
- **deps**：bump next from 16.2.12 to 16.3.1
- **deps**：bump dexie from 4.2.1 to 4.4.4
- **deps**：升级 tailwindcss 4.3.3 + vitest 3.2.7

## v0.24.2（2026-08-24）

**完整对比**：[v0.24.1 → v0.24.2](https://github.com/redcatH/HollyMusic/compare/v0.24.1...v0.24.2)

### 🐛 问题修复

- **discover**：图片加载改混合模式——仅被拦的 gtimg 域走代理，其余直连

## v0.24.1（2026-08-24）

**完整对比**：[v0.24.0 → v0.24.1](https://github.com/redcatH/HollyMusic/compare/v0.24.0...v0.24.1)

### 🐛 问题修复

- **discover**：图片代理白名单补充 qpic.y.qq.com 域名族

## v0.24.0（2026-08-24）

**完整对比**：[v0.23.0 → v0.24.0](https://github.com/redcatH/HollyMusic/compare/v0.23.0...v0.24.0)

### ✨ 新增功能

- **search**：搜索页交互改进——显式搜索按钮与 chips 源切换


### 🐛 问题修复

- **discover**：远程封面改走后端图片代理，规避浏览器拦截
- **dev**：Windows 下 vite 轮询监听根目录共享代码，修复 HMR 偶发失效
- **search**：修复加载/空态混淆与网络失败静默为空结果
- **ui**：小屏隐藏页内大标题，与 MobileHeader 标题去重

## v0.23.0（2026-08-23）

**完整对比**：[v0.22.1 → v0.23.0](https://github.com/redcatH/HollyMusic/compare/v0.22.1...v0.23.0)

### ✨ 新增功能

- **discover**：榜单封面——五源列表获取、60分钟缓存防击穿、详情首曲兜底

## v0.22.1（2026-08-23）

**完整对比**：[v0.22.0 → v0.22.1](https://github.com/redcatH/HollyMusic/compare/v0.22.0...v0.22.1)

### 🛡️ 安全修复

- **security**：镜像不再内置初始密码文件，构建日志不再打印密码 (#63)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/63)）


> 🔐 **安全修复，建议所有用户升级**：自首个 Docker 版本起，构建过程会把初始管理员密码文件（`config/users.json`）打进镜像，且该密码打印在公开的构建日志中。未挂载 `./config` 卷直接 `docker run` 的实例受影响，应升级并立即修改 admin 密码；按 README 推荐 compose 部署并挂载卷的实例不受影响。详见 [#63](https://github.com/redcatH/HollyMusic/pull/63)。

## v0.22.0（2026-08-23）

**完整对比**：[v0.21.4 → v0.22.0](https://github.com/redcatH/HollyMusic/compare/v0.21.4...v0.22.0)

### ✨ 新增功能

- 完善发现页、在线音源订阅、歌词缓存与播放器体验 (#60)（[@a-ke](https://github.com/redcatH/HollyMusic/pull/60)） ⚠️ **破坏性变更**：匿名调用 /api/music-url、/api/lyrics、/api/track、/api/random 将返回 401，外部直连需先登录获取会话。


### 🔧 工程与依赖

- **release**：同步 v0.21.4 更新日志与版本号
- 新增 PR 质量门禁与贡献指南对齐开源惯例 (#61)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/61)）

## v0.21.4（2026-08-22）

**完整对比**：[v0.21.3 → v0.21.4](https://github.com/redcatH/HollyMusic/compare/v0.21.3...v0.21.4)

### 🐛 问题修复

- **subsonic**：search3 空 query 与 PC 发现音乐同源（白名单随机），恢复 songCount (#58)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/58)）


### 🔧 工程与依赖

- **release**：同步 v0.21.3 更新日志与版本号

## v0.21.3（2026-08-22）

**完整对比**：[v0.21.2 → v0.21.3](https://github.com/redcatH/HollyMusic/compare/v0.21.2...v0.21.3)

### 🐛 问题修复

- **subsonic**：歌曲元数据真实化——bitRate/size/suffix 按默认播放音质推断 (#56)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/56)）


### ⚡ 性能优化

- **cover**：压缩默认 404 封面，2048px/3.6MB → 512px/107KB (#57)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/57)）


### 🔧 工程与依赖

- **release**：同步 v0.21.2 更新日志与版本号

## v0.21.2（2026-08-22）

**完整对比**：[v0.21.1 → v0.21.2](https://github.com/redcatH/HollyMusic/compare/v0.21.1...v0.21.2)

### ✨ 新增功能

- **ci**：tag 发布自动创建 GitHub Release 并自动维护 CHANGELOG
- **subsonic**：统一响应构造层，支持 XML/JSON/JSONP 输出 (#55)（[@redcatH](https://github.com/redcatH/HollyMusic/pull/55)）


### 🐛 问题修复

- **ci**：release job 显式 always()，修复补发时被隐式 success() 跳过
- **ci**：release notes 改在 main 上按 tag 区间生成，修复老 tag 缺 cliff.toml 回退默认模板


### 🔧 工程与依赖

- **release**：同步 v0.20.0 更新日志与版本号
- **release**：同步 v0.20.0 更新日志与版本号
- **release**：同步 v0.20.1 更新日志与版本号
- **release**：同步 v0.21.1 更新日志与版本号

## v0.21.1（2026-08-21）

**完整对比**：[v0.21.0 → v0.21.1](https://github.com/redcatH/HollyMusic/compare/v0.21.0...v0.21.1)

### 🐛 问题修复

- **layout**：safe-area-bottom 改为安全区叠加基础间距，修复内容贴死屏幕底边


### 🎨 界面与样式

- **home**：手机端首页收紧留白与头部间距，卡片隐藏音质角标

## v0.21.0（2026-08-21）

**完整对比**：[v0.20.2 → v0.21.0](https://github.com/redcatH/HollyMusic/compare/v0.20.2...v0.21.0)

### ✨ 新增功能

- **player**：重写"下一首播放"为插播队列模型，修复静默失效并补全首页/手机端入口
- **mobile**：长按呼出歌曲菜单 + 触屏扩大"⋯"/收藏命中区，对齐商业 App 交互标准


### 🐛 问题修复

- **menu**："加入歌单"弹窗独立于菜单挂载，修复 playlistUid 残留导致开菜单即弹弹窗

## v0.20.2（2026-08-20）

**完整对比**：[v0.20.1 → v0.20.2](https://github.com/redcatH/HollyMusic/compare/v0.20.1...v0.20.2)

### 🐛 问题修复

- **docker**：移除 docker-compose.yml 私有外部网络依赖，源码构建方式开箱即用
- **lyrics**：解码音源返回的 HTML 实体编码歌词（&#x660E; 等），特征检测保障未编码歌词零影响


### 📝 文档

- **docker**：新增 docker-compose.example.yml 镜像直拉部署示例，README 改为下载示例文件

## v0.20.1（2026-08-20）

**完整对比**：[v0.20.0 → v0.20.1](https://github.com/redcatH/HollyMusic/compare/v0.20.0...v0.20.1)

### 🐛 问题修复

- **cache**：试听片段不落库，解析真实时长与 interval 对比，存量缓存命中自愈

## v0.20.0（2026-08-19）

**完整对比**：[v0.20.0-beta.1 → v0.20.0](https://github.com/redcatH/HollyMusic/compare/v0.20.0-beta.1...v0.20.0)

### 🐛 问题修复

- **a11y**：队列抽屉与歌词面板支持 Esc 关闭并补 dialog 语义
- **admin**：/admin/users|sources|recommend 历史路由重定向到对应 tab，不再固定显示用户管理
- **mobile**：队列移除/歌曲行收藏等悬停按钮在触屏设备可见，桌面保留 hover 渐显
- **lyrics**：tx/kw/mg 纯文本歌词回退展示，不再误显示「暂无歌词」
- **ui**：修改密码两次不一致时错误提示只显示一次，去掉与内联提示重复的横幅
- **download**：缓存 miss 时完整交付不截断，透传 Range 支持断点续传

## v0.20.0-beta.1（2026-08-19）

**完整对比**：[v0.19.2 → v0.20.0-beta.1](https://github.com/redcatH/HollyMusic/compare/v0.19.2...v0.20.0-beta.1)

### ✨ 新增功能

- **download**：下载音质跟随播放音质偏好


### 🛡️ 安全修复

- **security**：AI 密钥外发防护——服务端 env key 与 env baseUrl 强制绑定

## v0.19.2（2026-08-18）

**完整对比**：[v0.19.1 → v0.19.2](https://github.com/redcatH/HollyMusic/compare/v0.19.1...v0.19.2)

### 🛡️ 安全修复

- **security**：Subsonic /rest/* 默认强制认证，杜绝冒名越权
- **security**：登录限速改双维度 + 修复 XFF 伪造绕过
- **security**：改密码后旧会话全部失效（sessionVersion 会话纪元）


### 🐛 问题修复

- **audio**：音频链路补齐超时，防音源脚本挂起永久卡死
- **player**：前端 AbortError 误判修复，点暂停不再跳歌/停播
- **ci**：apt 换源改为可选 build-arg，修复 CI 访问清华源 403


### 📝 文档

- **readme**：新增 QQ 交流群入口与 docker run 单命令部署方式
- **readme**：重写项目初衷，突出简单/洛雪音源/轻存储/分享
- **readme**：交流群改为顶部徽章+文末二维码布局
- **env**：补充 REQUIRE_AUTH / TRUST_PROXY 环境变量说明与变更记录

## v0.19.1（2026-08-13）

**完整对比**：[v0.19.0 → v0.19.1](https://github.com/redcatH/HollyMusic/compare/v0.19.0...v0.19.1)

### 🐛 问题修复

- **build**：AUTH_SECRET 改为惰性求值，修复 CI 构建失败
- **config**：music-sources.json 缺失时自动初始化，修复首次部署上传音源报错

## v0.19.0（2026-08-13）

**完整对比**：[v0.18.0 → v0.19.0](https://github.com/redcatH/HollyMusic/compare/v0.18.0...v0.19.0)

### 🛡️ 安全修复

- **security**：修复三处致命安全漏洞


### 🐛 问题修复

- **auth**：修复 Docker 部署 HTTP 直连下登录后未登录


### 📝 文档

- **deploy**：README 补充预构建镜像快速部署说明
- **readme**：重写开头突出洛雪音源兼容卖点
- **readme**：补充项目初衷——浏览器即用/换机免装/iOS 通吃
- **readme**：新增部署条件速查表


### 🔧 工程与依赖

- **docs**：清理过期文档与死代码
- **deps**：升级低风险依赖

## v0.18.0（2026-08-11）

**完整对比**：[v0.17.0 → v0.18.0](https://github.com/redcatH/HollyMusic/compare/v0.17.0...v0.18.0)

### ✨ 新增功能

- **playlist**：多源搜索深度可配 + PC 弹窗排版优化
- **auth**：登录安全加固 + 删除公开缓存清理接口
- **auth**：优化改密便利性与交互体验


### 🐛 问题修复

- **auth**：修复重启反复要求改密 + 强制改密页增加退出登录
- **ci**：修复 Docker 构建因 custom-sources 缺失失败 + 升级 Actions 版本


### 📝 文档

- **readme**：更新 AI 建歌单多源搜索说明
- **readme**：补充手机端单曲分享落地页截图
- **readme**：重新排版界面预览区
- **readme**：重新排版界面预览区
- 项目开源规范化治理


### 🔧 工程与依赖

- 删除 pages router 死代码（含历史硬编码测试路径）

## [v0.17.0] - 2026-08-06

首个提供 Docker 镜像与版本 tag 的发布，涵盖此前全部功能：

- **多源聚合播放**：QQ / 网易 / 酷我 / 酷狗 / 咪咕统一搜索，音质回退（`flac24bit → flac → 320k → 128k`），音源热重载
- **服务端磁盘缓存 + 边下边播**：音频服务端落盘，HTTP Range 支持，浏览器原生 seek / 暂停 / 恢复；多用户共享缓存，LRU 自动清理
- **用户系统**：多用户数据隔离、签名 Cookie（HMAC-SHA256）鉴权、admin 用户管理、登录安全加固
- **AI 能力**：AI 协助建歌单（用户侧）、AI 推荐任务（admin）
- **Subsonic 协议兼容**、**一键分享**、**PWA**、**Docker 一键部署**

> v0.17.0 之前的完整提交历史可执行 `git log v0.17.0` 查看。
