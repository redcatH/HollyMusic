<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center"><img src="public/brand/holly-app.svg" width="96" alt=""></p>
<h1 align="center">Holly Music</h1>
<p align="center">为个人和家庭打造的自托管音乐播放器，支持可扩展音源与 Subsonic 客户端。</p>

<p align="center">
  <a href="https://github.com/redcatH/HollyMusic/releases"><img alt="Release" src="https://img.shields.io/github/v/release/redcatH/HollyMusic"></a>
  <a href="https://github.com/redcatH/HollyMusic/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/redcatH/HollyMusic/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/redcatH/HollyMusic/pkgs/container/hollymusic"><img alt="Docker" src="https://img.shields.io/badge/Docker-ghcr.io-2496ED?logo=docker&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-green.svg"></a>
</p>

在电脑和手机上搜索歌曲、听歌和整理歌单。收藏、歌单和播放历史保存在你自己的服务器上，家庭成员可以使用各自的账号。

[快速部署](#快速部署) · [界面预览](#界面预览) · [音源与平台插件](#音源与平台插件) · [音质与播放](#音质与播放) · [升级与备份](#升级与备份) · [常见问题](#常见问题) · [项目架构](#项目架构) · [使用文档](#使用文档)

> **部署前请注意**：项目不附带可用的播放音源。内置平台接口或平台插件可以提供搜索和发现内容；要播放或下载歌曲，还需要在 Web 管理端启用支持对应平台的 LX 音源。请只使用可信且有权使用的脚本和内容。

## 为什么选 Holly Music

- **跨平台找歌**：聚合多个平台的搜索结果，浏览榜单、推荐歌单和漫游内容。可通过平台插件扩展目录。
- **把歌单带过来**：在 Web 端导入网易云 CSV 或 QQ 公开歌单，也可以收藏平台歌单，跟随原歌单更新。
- **按设备选择听歌方式**：浏览器直接使用，安装为 PWA 后可以离线听歌；也支持兼容 Subsonic 的第三方客户端。
- **[iOS 客户端](https://github.com/redcatH/HollyMusic-IOS)**：与 Web 端共用收藏和歌单，支持后台播放、锁屏控制和离线听歌，需连接支持设备登录的 HTTPS 服务端（自 `v0.34.0-preview.1` 起）。
- **自定义播放体验**：Web 端提供深浅主题、沉浸歌词、十段均衡器、定时停止、歌曲分享和可调音质。
- **集中管理音源**：管理员可测试音质、试听、导入脚本或订阅更新；听众只需登录，无需在每台设备上重复配置。

## 界面预览

<p align="center">
  <img src="docs/screenshots/desktop-home.jpg" width="1000" alt="桌面发现页：浅色主题、多源发现与底部播放器，平台名称和图像标识已遮挡">
</p>
<p align="center"><sub>桌面发现页 · 收藏、发现和播放在同一个空间</sub></p>

<p align="center">
  <img src="docs/screenshots/mobile-home.jpg" width="260" alt="手机发现页：紧凑布局和底部播放器，平台名称和图像标识已遮挡">&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-lyrics.jpg" width="260" alt="手机深色歌词页：封面、同步歌词与播放控制，使用演示内容">
</p>
<p align="center"><sub>手机发现与歌词 · 浅色与深色主题</sub></p>

截图来自当前界面，使用演示歌单与原创示例歌词；平台名称已打码，封面使用不含第三方标识的马赛克示意图。

## 快速部署

以下命令适用于安装了 Docker Compose、curl 和 OpenSSL 的 Linux、macOS 或 WSL 环境。Windows、NAS、反向代理和源码部署请看[部署指南](docs/DEPLOYMENT.md)。已有实例请直接看[升级与备份](#升级与备份)。

### 1. 准备配置

在新目录中下载[镜像部署示例](docker-compose.example.yml)。它默认使用正式版镜像 `ghcr.io/redcath/hollymusic:latest`，仓库根目录的 `docker-compose.yml` 则用于本地源码构建。

```bash
mkdir holly-music
cd holly-music
curl -fsSL https://raw.githubusercontent.com/redcatH/HollyMusic/main/docker-compose.example.yml -o docker-compose.yml
```

| 镜像标签 | 适用场景 |
| --- | --- |
| `latest` | 日常使用，跟随正式版 |
| `preview` | 体验尚未进入正式版的功能，如设备登录和可选的音源直连 |
| 具体版本号 | 固定到[已发布的版本](https://github.com/redcatH/HollyMusic/releases)，如 `v0.33.2` 或 `v0.34.0-preview.1` |

需要切换版本时，在启动前修改 `docker-compose.yml` 中 `image` 最后的标签。预览版不会覆盖 `latest`。[设备登录版本说明](docs/releases/v0.34.0-preview.1.md)

### 2. 生成密钥并启动

仅在**全新安装**时生成 `AUTH_SECRET`。请将 `.env` 与数据库一起妥善备份，不要把密钥提交到仓库。

```bash
test -f .env || echo "AUTH_SECRET=$(openssl rand -hex 32)" > .env
docker compose up -d
```

在部署机器上打开 [http://localhost:3099](http://localhost:3099)。局域网内其他设备请将 `localhost` 换成服务器地址。先在可信网络设置 `admin` 密码，再开放外部访问；必须通过公网首次设置时，请先配置独立的 `SETUP_TOKEN` 和 HTTPS。

### 3. 启用音源并试听

1. 登录 Web 端，从账号菜单打开「系统管理 → 音源管理」。
2. 为要测试的平台选择测试歌曲，上传 LX 音源脚本或添加在线订阅链接。
3. 检测并试听，勾选需要的平台，点击「导入并启用」。回到搜索页，选择已启用的平台播放歌曲。
4. 需要多人使用时，在「用户管理」创建普通账号。站点名称与简介可在「站点设置」修改。

[音源测试与导入](docs/source-testing.md) · [站点设置说明](docs/SITE-SETTINGS.md)

## 音源与平台插件

| 类型 | 用途 | 配置位置 |
| --- | --- | --- |
| LX 自定义音源 | 为指定平台和音质解析播放与下载地址 | 系统管理 → 音源管理 |
| 平台插件（可选） | 扩展搜索、歌单、分类、排行榜或漫游内容 | 系统管理 → 平台插件 |

一个平台插件可以注册多个平台。导入后，页面按插件声明的能力显示对应入口。只想验证目录功能时，可以导入[离线示例插件](examples/platform-plugins/demo-catalog.js)，它不访问真实平台，也不提供可播放的音乐。详见[平台插件开发指南](docs/platform-plugins.md)。

## 音质与播放

- **偏好音质和实际音质**：Web 端在桌面播放栏或手机「更多 → 音质」中选择。自 [v0.33.0](docs/releases/v0.33.0.md) 起，正式版支持母带、Hi-Res 和多声道选项。可用档位取决于歌曲、音源和设备；取流失败时会先尝试同档其他音源，再降低音质。以播放栏显示的实际档位为准。
- **优先环绕**：默认关闭。开启后优先尝试六声道版本（`atmos_plus`），不可用时回退到立体声。实际输出还取决于浏览器和播放设备。
- **中转与直连**：默认由服务器中转音频，示例配置的服务端音频缓存上限为 10 GB。在支持直连的版本中，管理员可选择允许客户端获取上游地址。直连流量不经过服务器，也不会写入服务器的音频缓存。
- **Subsonic**：原格式或不限码率请求默认最高尝试 Hi-Res 立体声。需要尝试母带时，在服务端 `.env` 设置 `SUBSONIC_STEREO_MAX_QUALITY=master` 并重建容器。[协议与音质说明](docs/API.md)

## 升级与备份

升级前先查看[版本说明](https://github.com/redcatH/HollyMusic/releases)。使用示例配置时，请保留 `.env`、`docker-compose.yml`、`prisma_data/`、`config/` 和 `custom-sources/`。请按[运维与备份指南](docs/OPERATIONS.md)备份 SQLite 数据库，不要用空目录覆盖挂载数据。

在原部署目录中执行，固定版本的用户请先更新镜像标签：

```bash
docker compose pull
docker compose up -d
```

官方镜像启动时自动应用数据库迁移。升级无需重新生成密钥或设置管理员密码。若版本涉及数据库迁移，请勿直接切回旧镜像使用已迁移的数据库。

## 常见问题

**为什么能搜到歌曲，却不能播放？** 搜索结果只表明平台目录可用。请检查对应平台是否启用了可用的 LX 音源，再通过音源管理中的测试和试听确认歌曲及音质是否可用。

**导入和收藏歌单有什么区别？** 导入会把歌曲信息写入自己的歌单，之后可独立编辑；收藏平台歌单保留原平台引用，打开时读取平台内容，可能有短暂缓存。两者都不会自动下载音频。[歌单导入范围与要求](docs/USER-GUIDE.md#歌单导入)

**PWA 和服务器缓存是一回事吗？** 不是。PWA 离线播放需要通过 HTTPS 或 localhost 访问生产版本。在线播放约 3 秒后开始保存完整音频，成功后才会出现在「本地歌曲」。每个账号在当前浏览器默认可用 500 MB，可在「本地歌曲 → 设置」调整。服务器缓存不能代替设备上的离线文件。[PWA 离线说明](docs/PWA-OFFLINE.md)

**不配置 AI 能用吗？** 能。只有 AI 协助建歌单和管理员 AI 推荐任务需要单独配置 API，常规搜索、播放和歌单管理不依赖 AI。

**iPhone 或 iPad 的网页后台播放中断怎么办？** 部分设备开启均衡器后，网页或 PWA 在锁屏时可能中断播放。可先在「声音设置」关闭 EQ，再测试后台播放。

## 项目架构

```mermaid
flowchart LR
  Web["Web / PWA · Vite + React"] --> API["Next.js /api"]
  iOS["iOS"] --> API
  Clients["Subsonic"] --> REST["Next.js /rest"]
  API --> S["lib/services"]
  REST --> S
  S --> DB[("Prisma · SQLite")]
  S --> P["平台目录与插件"]
  S --> L["LX 脚本解析播放地址"]
```

图中展示主要请求路径。Docker 部署由 nginx 托管前端并转发请求。Web 与 iOS 共用听众 API，接口契约位于 `lib/contracts/`。音频传输路径见[音质与播放](#音质与播放)。

## 使用文档

| 我想…… | 去这里 |
|---|---|
| 部署、升级、配置 HTTPS 或持久化目录 | [部署与升级](docs/DEPLOYMENT.md) |
| 配音源、导入歌单、使用 AI 和分享 | [功能与音源指南](docs/USER-GUIDE.md) |
| 测试与试听音源、更新订阅、备份音源脚本 | [音源测试与导入](docs/source-testing.md) |
| 编写、导入和测试多平台目录脚本 | [平台插件开发指南](docs/platform-plugins.md) |
| 接入 Subsonic 客户端或查看 API | [API 与 Subsonic](docs/API.md) |
| 接入普通听众客户端 | [设备登录与听众 API](docs/LISTENER-API.md) |
| 备份数据、清理缓存、排查播放和登录问题 | [运维与排障](docs/OPERATIONS.md) |
| 从源码运行、了解架构、参与开发 | [本地开发](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.zh-CN.md) |

前端采用 Vite + React，后端采用 Next.js API，数据存储使用 SQLite。更多实现细节见开发文档。

## 交流与贡献

QQ 群：**645630511**，用于使用交流、答疑和版本通知。[查看入群二维码](docs/img/530bce6d-fb5f-41b7-9ddb-46cc1f644814.png)

欢迎通过 [Issues](https://github.com/redcatH/HollyMusic/issues) 反馈问题或提交 PR。参与前请阅读[贡献指南](CONTRIBUTING.zh-CN.md)与[行为准则](CODE_OF_CONDUCT.md)。版本变化以 [Releases](https://github.com/redcatH/HollyMusic/releases) 为准。

## 安全反馈

请按照[安全政策](SECURITY.md#中文)私下报告漏洞，避免公开密钥、订阅地址或用户数据。

## 许可与版权

本项目的代码和文档按 [MIT License](LICENSE) 开源。该许可不授予第三方音乐、歌词、封面、音源脚本或平台服务的使用权。

音频及相关内容的权利归各自的权利人所有。请遵守所在地法律法规、平台条款及相应授权范围，未经授权不得下载、传播或商用第三方内容。
