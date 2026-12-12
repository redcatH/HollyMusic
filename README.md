# Holly Music

**兼容洛雪音源的自托管音乐播放器。**

在电脑和手机上搜索、发现和收藏音乐，把歌单与听歌记录保存在自己的服务器。

[![Release](https://img.shields.io/github/v/release/redcatH/HollyMusic)](https://github.com/redcatH/HollyMusic/releases) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?logo=docker&logoColor=white)](https://github.com/redcatH/HollyMusic/pkgs/container/hollymusic) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[快速部署](#快速部署) · [界面预览](#界面预览) · [音质与播放](#音质与播放) · [平台插件](#平台插件) · [使用文档](#使用文档) · [交流与贡献](#交流与贡献)

## 为什么选 Holly Music

- **复用已有音源**。导入 LX Music 自定义音源脚本，为所选平台提供播放与下载。
- **扩展搜索和发现**。一个平台插件脚本可为多个平台提供单曲搜索、歌单、榜单或漫游内容。
- **音源先测再用**：按平台和音质检测、完整检查与试听，确认后再导入或更新；支持下载当前脚本备份。
- **带上自己的歌单**：导入网易云 CSV 或 QQ 公开歌单，也能收藏随平台更新的歌单；歌曲收藏支持按歌名、歌手或专辑搜索。
- **电脑手机都好用**：响应式界面、深浅主题、沉浸歌词和 PWA 离线听歌，支持锁屏播放控制；浏览器支持时可开启前台播放常亮。
- **[iOS 客户端](https://github.com/redcatH/HollyMusic-IOS)**：与 Web 端共用收藏和歌单，支持后台播放、锁屏控制和离线听歌。
- **按喜好调节声音**：十段均衡器、内置与自定义预设，网页和 PWA 均可使用。
- **适合个人与家庭**：Docker 部署，多账号使用，收藏、歌单和听歌记录各自管理。

还支持 AI 协助建歌单、歌曲分享、下载、服务端音频缓存，以及 Subsonic 客户端接入。[查看完整功能 →](docs/USER-GUIDE.md)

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

## 音质与播放

以下功能可在 `v0.33.0` 预览系列中体验。桌面端点击底部播放栏的音质按钮，手机端打开「更多 → 音质」即可设置播放偏好。[预览版更新说明](docs/releases/v0.33.0-preview.5.md)

- **母带与 Hi-Res**。音质菜单还提供 FLAC、320K 和 128K。可播放的档位取决于歌曲、已启用的音源和浏览器。当前音源取流失败时，播放器会先尝试支持同一档位的其他音源，再降档。歌名旁显示实际播放的音质。
- **优先环绕**。开关默认关闭。开启后优先尝试六声道版（`atmos_plus`），无法播放时回退到立体声。环绕输出取决于浏览器和播放设备。
- **已有歌单和收藏**。打开歌单、收藏或播放历史时，页面会补查可获取的音质信息，已有歌曲无需重新添加。歌曲行显示最高已知立体声档位及环绕标识，下载弹窗列出已识别的档位，例如母带、空间混音（`atmos`）和六声道版。
- **Subsonic**。原格式或不限码率播放默认最高使用 Hi-Res 立体声。要让这类请求尝试母带，可在服务端 `.env` 中设置 `SUBSONIC_STEREO_MAX_QUALITY=master`，然后重建应用容器。[Subsonic 配置与音质说明](docs/API.md)

## 平台插件

管理员可在「系统管理 → 平台插件」导入目录脚本。脚本可以注册一个或多个平台，为它们提供搜索、歌单、榜单或漫游等目录内容。导入后自动启用可用功能，测试可在导入后按需进行。

脚本可附加请求头、读取非 JSON 页面，并把令牌等少量数据暂存在服务端内存中跨调用复用（重启后清空）。具体限制见[平台插件开发指南](docs/platform-plugins.md#请求上游)。

1. 下载[离线 demo 插件](examples/platform-plugins/demo-catalog.js)，用它验证导入、搜索、歌单、榜单和漫游流程。这个 demo 不访问真实平台。
2. 打开「系统管理 → 平台插件 → 导入脚本」，选择 `demo-catalog.js`。导入后可在搜索页和发现页验证全部目录能力。
3. 接入真实平台时，请使用你自行维护并确认授权的脚本。播放仍需在「系统管理 → 音源管理」启用支持对应平台的 LX 音源。

官方 Docker 镜像会在启动时应用插件数据库迁移。源码部署按开发文档执行迁移。[平台插件开发指南](docs/platform-plugins.md) · [本地开发](docs/DEVELOPMENT.md)

## 快速部署

需要 Docker Compose、服务端可访问音源接口的网络，以及自行准备的 LX Music 自定义音源脚本。项目不附带音源脚本；发现内容可独立浏览，歌曲播放取决于已启用的音源。

### 1. 下载部署配置

首次部署在一个新目录中执行。以下命令适用于 Linux、macOS 或 WSL 的 Bash 终端：

```bash
mkdir holly-music
cd holly-music
curl -fsSL -o docker-compose.yml \
  https://raw.githubusercontent.com/redcatH/HollyMusic/main/docker-compose.example.yml
```

### 2. 生成密钥并启动

```bash
printf 'AUTH_SECRET=%s\n' "$(openssl rand -hex 32)" > .env
docker compose up -d
```

没有 OpenSSL 时，可按[部署指南](docs/DEPLOYMENT.md)手动创建 `.env`。默认音频缓存配额为 10GB，可在 `docker-compose.yml` 中调整。

### 3. 登录并导入音源

1. 打开 `http://localhost:3099`；远程部署请替换为服务器地址。
2. 新安装会进入首次设置页面，为 `admin` 设置密码后自动登录；已有实例升级后继续使用原账号密码。
3. 通过侧栏底部账号菜单进入「系统管理 → 音源管理」，在「测试歌曲」中为需要验证的平台各选一首歌曲，再上传 `.js` 脚本或添加在线订阅链接。
4. 在候选音源窗口中开始测试，按需进行完整检查与试听，勾选需要启用的平台，点击「导入并启用」。
5. 开始搜索播放；需要多人使用时，在「用户管理」中创建账号。

点击音源名称可查看详情、下载当前安装的脚本，并复制或修改订阅地址。订阅更新先测试候选，确认后才替换当前脚本；仅保存新地址不会更新脚本。详见[音源测试与导入](docs/source-testing.md)。

管理员可在「系统管理 → 站点设置」修改站点名称与简介，默认分别为 **Holly Music** 和「把时间交给音乐」。保存后当前页面立即更新，其他用户刷新后生效；简介可留空。「恢复默认值」需要保存后才生效。导航、登录页、浏览器标题、分享页与 PWA 清单使用同一份设置；项目署名与「关于 Holly Music」仍保留开源项目信息。已安装应用的名称由浏览器在后续清单更新时刷新，部分系统需要重新安装。详见[站点设置说明](docs/SITE-SETTINGS.md)。

预置管理员、NAS/Windows 部署、HTTPS、持久化目录与源码构建方式见[完整部署指南](docs/DEPLOYMENT.md)。PWA 安装需要 HTTPS 或 localhost。

### 升级

在原部署目录执行；升级前备份用户数据，保留原 `.env` 与挂载目录：

```bash
docker compose pull
docker compose up -d
```

如需固定版本，将 Compose 中的 `:latest` 改为 [Releases](https://github.com/redcatH/HollyMusic/releases) 中的具体版本标签。

体验预览版时，将 Compose 中的镜像改为 `ghcr.io/redcath/hollymusic:preview`，再执行上面的升级命令。`latest` 跟随正式发布，`preview` 跟随预览发布。

## 常见问题

**需要自己准备音源吗？** 播放和下载需要自行准备兼容的 LX Music 自定义音源。搜索和发现由内置平台接口及已启用的平台插件提供。

**能导入哪些歌单？** 当前支持网易云 CSV 和 QQ 公开歌单链接/ID。网易云 CSV 可使用 [Music-Playlist-Exporter](https://github.com/redcatH/Music-Playlist-Exporter) 导出。[导入范围与要求](docs/USER-GUIDE.md#歌单导入)

**不配置 AI 也能用吗？** 可以。AI 建歌单和推荐任务需要单独配置 API，其余功能可正常使用。

**PWA 可以离线听歌吗？** 可以。联网播放约 3 秒后自动缓存完整歌曲，下载成功后会出现在「本地歌曲」中；应用资源准备完成后，断网重开可播放这些歌曲。每账号默认缓存总容量为 500 MB，可在「本地歌曲 → 设置」调整，最低 100 MB，不限制歌曲数量，详情见 [PWA 离线使用说明](docs/PWA-OFFLINE.md)。

**为什么 iPhone / iPad 开启 EQ 后，后台播放可能中断？** 在部分 iOS / iPadOS 设备上，开启均衡器（EQ）后，锁屏或切换到后台可能导致播放中断，PWA 模式下也可能遇到。需要后台播放时，建议在「声音设置」中关闭 EQ。自 `v0.29.3` 起，关闭 EQ 时会自动切回原生音频播放通道并保留播放进度，切换时可能短暂缓冲。

## 使用文档

| 我想…… | 去这里 |
|---|---|
| 部署、升级、配置 HTTPS 或持久化目录 | [部署与升级](docs/DEPLOYMENT.md) |
| 配音源、导入歌单、使用 AI 和分享 | [功能与音源指南](docs/USER-GUIDE.md) |
| 测试与试听音源、更新订阅、备份音源脚本 | [音源测试与导入](docs/source-testing.md) |
| 编写、导入和测试多平台目录脚本 | [平台插件开发指南](docs/platform-plugins.md) |
| 接入 Subsonic 客户端或查看 API | [API 与 Subsonic](docs/API.md) |
| 备份数据、清理缓存、排查播放和登录问题 | [运维与排障](docs/OPERATIONS.md) |
| 从源码运行、了解架构、参与开发 | [本地开发](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.md) |

前端采用 Vite + React，后端采用 Next.js API，数据存储使用 SQLite。更多实现细节见开发文档。

## 交流与贡献

QQ 群：**645630511**，用于使用交流、答疑和版本通知。[查看入群二维码](docs/img/530bce6d-fb5f-41b7-9ddb-46cc1f644814.png)

欢迎通过 [Issues](https://github.com/redcatH/HollyMusic/issues) 反馈问题或提交 PR。参与前请阅读[贡献指南](CONTRIBUTING.md)与[行为准则](CODE_OF_CONDUCT.md)。版本变化以 [Releases](https://github.com/redcatH/HollyMusic/releases) 为准。

## 许可与版权

本项目基于 [MIT License](LICENSE) 开源。

> 版权声明：本项目聚合的音源来自网络公开资源，音频版权归原始权利人所有。本项目仅供学习交流使用，不得用于商业目的。使用本项目产生的一切法律责任由使用者自行承担，请遵守当地版权法律法规。
