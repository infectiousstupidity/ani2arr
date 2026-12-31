# Working on ani2arr

Install the tools pinned in `mise.toml` and the locked dependencies. The install
runs `wxt prepare` to generate the globals used by Oxlint.

```sh
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- prek install --hook-command 'mise exec -- prek'
```

If mise is inactive, prefix `pnpm` commands with `mise exec --`.

| Task | Command |
| --- | --- |
| Run locally | `pnpm dev` (Firefox) or `pnpm dev:chrome` |
| Format or check formatting | `pnpm format` or `pnpm format:check` |
| Lint, type-check or test | `pnpm lint`, `pnpm compile` or `pnpm test` |
| Check dependencies and code, run tests and build for both browsers | `pnpm validate` |
| Scan Git history for secrets, scan source code and audit dependencies | `pnpm run security` |
| Lint GitHub Actions workflows | `mise run lint-workflows` |
| Build both browsers or create ZIPs in `.output/` | `pnpm build:all` or `pnpm zip:all` |

See the [commit instructions](.github/commit-instructions.md) and
[release guide](docs/dev/git-release-workflow.md).
