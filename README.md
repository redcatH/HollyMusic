<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center"><img src="public/brand/holly-app.svg" width="96" alt=""></p>
<h1 align="center">Holly Music</h1>
<p align="center">A self-hosted music player for households, with pluggable sources and Subsonic support.</p>

<p align="center">
  <a href="https://github.com/redcatH/HollyMusic/releases"><img alt="Release" src="https://img.shields.io/github/v/release/redcatH/HollyMusic"></a>
  <a href="https://github.com/redcatH/HollyMusic/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/redcatH/HollyMusic/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/redcatH/HollyMusic/pkgs/container/hollymusic"><img alt="Docker" src="https://img.shields.io/badge/Docker-ghcr.io-2496ED?logo=docker&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/License-MIT-green.svg"></a>
</p>

[Quick start](#quick-start) · [Screenshots](#screenshots) · [Sources and plugins](#sources-and-plugins) · [Playback](#playback) · [Upgrades](#upgrades) · [FAQ](#faq) · [Architecture](#architecture) · [Documentation](#documentation)

Run one server for your household. Each listener gets a separate account with their own favorites, playlists and listening history. Configure music sources once and use them across devices.

> **Before you deploy**
> Holly Music ships without playable music sources. You can browse catalogs and search without a playback source. To play or download tracks, an administrator must enable a compatible LX Music script for the selected platform. Only use trusted scripts and content you have permission to access.

## Features

- **Discover music** across platforms through search, charts, curated playlists and radio. Add catalogs with platform plugins.
- **Bring your playlists** by importing a NetEase Cloud Music CSV or a public QQ Music playlist. Follow a remote playlist to see changes from its owner.
- **Listen on the web** with synchronized lyrics, light and dark themes, a ten-band equalizer, a sleep timer and track sharing. Install the PWA for offline listening.
- **Connect other clients** through Subsonic or use the [iOS app](https://github.com/redcatH/HollyMusic-IOS) for background playback, lock-screen controls and offline listening. The iOS app shares favorites and playlists with the web player and requires HTTPS and device login, introduced in [v0.34.0-preview.1](docs/releases/v0.34.0-preview.1.md).
- **Manage sources centrally** with quality tests, playback previews, script uploads and subscription updates.

## Screenshots

<p align="center">
  <img src="docs/screenshots/desktop-home.jpg" width="1000" alt="Desktop discovery page with library navigation and a persistent player">
</p>
<p align="center">
  <img src="docs/screenshots/mobile-home.jpg" width="260" alt="Mobile discovery page in light mode">&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-lyrics.jpg" width="260" alt="Synchronized lyrics and playback controls in dark mode">
</p>

The screenshots use demo playlists, original sample lyrics and placeholder artwork. Platform names are obscured.

## Quick start

For a new installation on Linux, macOS or WSL, install Docker with Compose, curl and OpenSSL. For Windows, NAS devices, reverse proxies or source builds, see the [deployment guide](docs/DEPLOYMENT.md) in Chinese. Already running Holly Music? See [Upgrades](#upgrades).

### 1. Choose an image

Download the [image-based Compose example](docker-compose.example.yml). The repository's root `docker-compose.yml` builds from source.

```bash
mkdir holly-music
cd holly-music
curl -fsSL https://raw.githubusercontent.com/redcatH/HollyMusic/main/docker-compose.example.yml -o docker-compose.yml
```

| Image tag | When to use it |
| --- | --- |
| `latest` | Default stable release for everyday use |
| `preview` | Early access to features such as device login and optional direct streaming |
| Exact version | Pin a [published release](https://github.com/redcatH/HollyMusic/releases) such as `v0.33.2` or `v0.34.0-preview.1` |

To switch channels, edit the tag on the `image` line before starting. Preview builds leave `latest` unchanged.

### 2. Start the server

Generate `AUTH_SECRET` only for a fresh installation. If you already have a `.env` file, check that it contains your secret. Back it up with the database and keep it out of Git.

```bash
test -f .env || echo "AUTH_SECRET=$(openssl rand -hex 32)" > .env
docker compose up -d
```

Open [http://localhost:3099](http://localhost:3099) on the host or use its LAN address from another device. Set the `admin` password on a trusted network before exposing the server. If setup must be public, configure HTTPS and a separate `SETUP_TOKEN` first.

### 3. Play your first track

1. Sign in and open **系统管理 → 音源管理** (Administration → Music sources) from the account menu.
2. Select a test track for your platform. Upload an LX script or add a subscription URL.
3. Run the quality test and preview the track. Select the platforms and click **导入并启用** (Import and enable). Search on an enabled platform and play a result.
4. Add listener accounts under **用户管理** (Users). Customize the site name and description under **站点设置** ([Site settings](docs/SITE-SETTINGS.md)).

## Sources and plugins

| Extension | Purpose | Admin menu |
| --- | --- | --- |
| LX Music source | Resolve playback and download URLs for a platform and quality level | 音源管理 |
| Optional platform plugin | Provide search, playlists, categories, charts or radio | 平台插件 |

One plugin can register multiple platforms. The interface shows the features each platform declares. To explore the catalog without contacting an external provider, import the [offline example](examples/platform-plugins/demo-catalog.js). It contains no playable audio.

## Playback

- **Quality** — Set a preference in the desktop player or under More → Quality on mobile. [v0.33.0](docs/releases/v0.33.0.md) added master, Hi-Res and multichannel options. The player tries other sources at the same quality before stepping down. Check the playback bar for the actual quality.
- **Surround** — Off by default. When enabled, the player tries six channels (`atmos_plus`) before stereo. Output depends on the track, source, browser and device.
- **Streaming** — The server proxies audio by default. The example limits its audio cache to 10 GB. On versions with direct streaming, admins can allow clients to receive upstream URLs. Direct streams bypass the server and its cache.
- **Subsonic** — Original-format and unrestricted bitrate requests default to a Hi-Res stereo ceiling. To try master quality, set `SUBSONIC_STEREO_MAX_QUALITY=master` in the server's `.env` and recreate the container.

## Upgrades

Read the [release notes](https://github.com/redcatH/HollyMusic/releases) and follow the [SQLite backup guide](docs/OPERATIONS.md). With the example configuration, preserve `.env`, `docker-compose.yml`, `prisma_data/`, `config/` and `custom-sources/`. Avoid mounting empty directories over existing data.

Update any pinned image tag, then run these commands in the original deployment directory.

```bash
docker compose pull
docker compose up -d
```

The official image applies migrations on startup. Keep your existing secret and admin password. After a schema migration, restore a compatible backup before rolling back to an older image.

## FAQ

**Why can I search but not play a track?** Catalogs and playback sources work independently. Test the track and quality in Music sources and check that the source is enabled for that platform.

**Should I import or follow a playlist?** [Importing](docs/USER-GUIDE.md#歌单导入) creates an editable copy of the track list. Following keeps a reference to the original and may show briefly cached results. Neither downloads audio.

**How does offline listening work?** Use a production build over HTTPS or localhost. After about three seconds of streaming, the PWA starts saving the full track. It appears in Local songs once saved. Each account defaults to 500 MB per browser, adjustable under Local songs → Settings. The server cache cannot provide offline playback.

**Do I need an AI API key?** Only for AI-assisted playlist creation and scheduled admin AI recommendations. Search, playback and library management work without it.

**Why does playback stop when I lock my iPhone or iPad?** Try turning off the equalizer in Sound settings and retest the web player or PWA.

## Architecture

```mermaid
flowchart LR
  Web["Web / PWA · Vite + React"] --> API["Next.js /api"]
  iOS["iOS"] --> API
  Clients["Subsonic"] --> REST["Next.js /rest"]
  API --> S["lib/services"]
  REST --> S
  S --> DB[("Prisma · SQLite")]
  S --> P["Catalogs · Platform plugins"]
  S --> L["Playback URLs · LX scripts"]
```

The diagram shows requests for metadata and playback URLs. In Docker, nginx serves the web app and forwards API requests. Web and iOS clients share the listener API described in `lib/contracts/`. See [Playback](#playback) for audio delivery.

## Documentation

The detailed guides below are in Chinese. The [contribution guide](CONTRIBUTING.md) includes local setup and test commands in English.

| Task | Guide |
| --- | --- |
| Install and maintain a server | [Deployment](docs/DEPLOYMENT.md) · [Backups and troubleshooting](docs/OPERATIONS.md) |
| Manage playlists and offline tracks | [User guide](docs/USER-GUIDE.md) · [PWA storage](docs/PWA-OFFLINE.md) |
| Configure or extend providers | [Source testing](docs/source-testing.md) · [Platform plugins](docs/platform-plugins.md) |
| Connect a client | [Subsonic and API](docs/API.md) · [Device login and listener API](docs/LISTENER-API.md) |
| Work on Holly Music | [Development and architecture](docs/DEVELOPMENT.md) |

## Community and security

Ask questions in [Discussions](https://github.com/redcatH/HollyMusic/discussions) or join the Chinese QQ group **645630511** ([QR code](docs/img/530bce6d-fb5f-41b7-9ddb-46cc1f644814.png)). Use [Issues](https://github.com/redcatH/HollyMusic/issues) for bugs and feature requests. Read the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md) before opening a PR. Report vulnerabilities privately through the [security policy](SECURITY.md).

## License and content rights

The [MIT License](LICENSE) covers the project's code and documentation. Third-party music, lyrics, artwork, scripts and services remain subject to their respective rights and terms. Follow applicable laws and platform agreements. Obtain permission before downloading, redistributing or commercially using third-party content.
