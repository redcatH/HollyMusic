**English** · [简体中文](CONTRIBUTING.zh-CN.md)

# Contributing to Holly Music

Start with [open issues](https://github.com/redcatH/HollyMusic/issues) or look for a [good first issue](https://github.com/redcatH/HollyMusic/labels/good%20first%20issue). English and Chinese are both welcome. Follow the [code of conduct](CODE_OF_CONDUCT.md).

Search existing reports before opening an issue. For bugs, include a minimal reproduction, expected and observed behavior, server version, deployment method and client. For features, describe the problem and alternatives. Use [Discussions](https://github.com/redcatH/HollyMusic/discussions) for questions and [private reporting](SECURITY.md) for vulnerabilities.

## Local setup

Use Node.js 24, pnpm 10.22.0 and a POSIX shell with OpenSSL. From the repository root on a new branch off `main`, run the following commands.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm -C frontend install --frozen-lockfile
test -f .env || cp .env.example .env
openssl rand -hex 32
```

For a new environment, paste the generated value into `AUTH_SECRET` in `.env`. Keep existing secrets intact. Check that `DATABASE_URL` points to a dedicated development database. Apply the checked-in migrations so the first-run setup record exists.

```bash
pnpm prisma:generate
pnpm exec prisma migrate deploy
pnpm dev:all
```

On a trusted network, open [the web app](http://localhost:5173) and set the initial admin password. Vite forwards API requests to Next.js on port 3000. See the [development guide](docs/DEVELOPMENT.md) in Chinese for details.

## Before opening a pull request

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm -C frontend test
pnpm build:all
```

CI also checks release metadata, listener API consistency, listener integration and first-run setup on AMD64 and ARM64 Docker images.

- Keep TypeScript strict and follow nearby code. Add regression tests for fixes.
- Keep listener types in `lib/contracts/`. Use `{ success, data?, error? }` for regular JSON endpoints and preserve protocol-specific formats.
- For schema changes, create and review a Prisma migration with `pnpm exec prisma migrate dev`.
- Preserve LX compatibility. Explain changes to simulator or reference code and include compatibility tests. Keep private scripts, credentials and user data out of commits.
- Explain security implications for authentication or user data. Update both README languages together.

## Review and release

Open one focused PR against `main`. Link the issue, explain the user impact, list checks and include screenshots for visual changes. Use [Conventional Commits](https://www.conventionalcommits.org/en/) for commits and PR titles, e.g. `fix(player): resume playback after reconnecting`.

Maintainers squash PRs and credit collaborators with `Co-authored-by` trailers. PR titles feed the git-cliff changelog. Release preparation updates both packages and the changelog together. After CI passes, maintainers tag the revision to publish multi-architecture images and a GitHub release. See the [release guide](docs/releasing.md).
