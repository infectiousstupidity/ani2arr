# Ani2arr Agent Notes

Use global base skills when relevant.

## Project Shape

Ani2arr is a WXT browser extension for AniList, AniChart, and MyAnimeList pages with Sonarr, Radarr, and Seerr integration.

## Relevant skills:

- `wxt-browser-extension` for extension runtime, entrypoints, storage, messaging, manifest, and content-script work.
- Foundation's `browser-extension-release` for [public store release reviews](docs/dev/git-release-workflow.md).
  Keep WXT submissions in separate protected GitHub Actions jobs for Firefox
  (listed on AMO) and Chrome Web Store. Isolate credentials by store and use
  short-lived Google access. Do not use private signing or OpenBao in Actions.
  For preparation, check the full commit, store IDs, destinations, channels,
  version and archive SHA-256 hashes against independent approval. Report the
  hashes and stop before submission. Track review and publication separately
  for each store. Check store state before retrying only the affected job.
- `react-best-practices` for React UI work.
- `boring-architecture` for boundary or data-flow changes.
- `code-simplicity-review` for code, folder, architecture, and plan simplification.
- `context7` for up to date dependency and API docs. Do not rely on your training data.
- `code-quality` for implementing or reviewing features, fixes, refactors, dependencies, or cleanup where over-engineering is a risk

## Working Method

- Review, explain, and diagnose requests are read-only. Do not edit or scaffold unless explicitly asked.
- For non-trivial work, state: Goal, Non-goals, and Done when.
- Before architecture work, inspect current callers, canonical types, active plans, and the dirty worktree.
- Do not add a wrapper, helper, type, prop, or file without a demonstrated current need. Reuse or inline first.
- Do not add internal compatibility shims unless explicitly requested.
- Use plain English and concrete examples. Avoid unexplained architecture jargon.
- Test only critical behavior with a high risk and cost of regression; otherwise, do not add tests.

## Commands

Use the mise-managed toolchain. In an inactive shell, prefix pnpm commands
with `mise exec --`. Install prek using the command in
[commit instructions](.github/commit-instructions.md).

- Lint touched files: `pnpm lint:target <files>`
- Run focused tests: `pnpm test <files-or-patterns>`
- Full validation when broad behavior changes: `pnpm validate`
- Secret, source and dependency scans: `pnpm run security`
- After changing Opengrep or its rule revision in `mise.toml`:
  `mise run security-source:qualify`. Document coverage changes and the
  qualification results in the commit or PR.

Direct npm dependencies use caret ranges (an ani2arr-specific exception to
Foundation's exact application dependency policy). Keep the resolved lockfile,
security overrides, seven-day release age and review-required updates. Do not
pin direct dependency declarations or remove qualified security checks.

## Code Rules

- Prefer KISS and YAGNI. Do not add speculative abstractions.
- Prefer direct signatures and cohesive inputs. Never pack arguments into rest
  tuples or invent parameter objects, wrappers or helpers solely to pass lint.
- A concise purpose comment is acceptable where useful.
- Do not require duplicated file-path comments or comments that restate obvious code.
- Mark temporary compatibility code with `LEGACY:` and the removal condition.
- No barrel exports.
- Read functions must be pure: no side effects, no silent mutation.
- Do not persist derived UI state.
- Prefer flat discriminated unions over overlapping enums.
- Keep tests focused on behavior with meaningful regression risk.

## Ownership

Respect folder ownership:

- `anilist`: AniList IDs, API, metadata, cache.
- `myanimelist`: MyAnimeList IDs, API, metadata, cache.
- `mapping`: source identities and provider ID mappings.
- `providers`: Sonarr, Radarr, Seerr clients, IDs, metadata, search, library, cache.
- `settings`: persisted extension settings and provider config.
- `rpc`: request/response boundary and DTO composition.
- `queries`: React Query hooks around RPC and settings snapshot reads/watchers.
- `background`: service wiring, lifecycle, startup, reset, scheduled refresh.
- `content`: injected page behavior, DOM parsing, portals, launch snapshots.
- `features`: modal, overlay, provider actions, mapping UI.
- `options-page`: options UI only.
- `shared`: generic utilities only. No domain knowledge.

Dependency boundaries:

- Features, options and content use queries for RPC. Queries must not call
  provider clients or storage directly.
- RPC and background compose mapping and provider services. Providers must not
  call mapping services or RPC.
- [Mapping](src/mapping/README.md#boundaries) uses provider identifiers, schema
  parsers and typed resolver evidence, never clients or provider library state.
- Shared code must not import domain folders.

Queries may read/watch public settings via the settings store; the options page
also reads/watches the full settings snapshot for connection forms. Provider
clients and settings writes are background-owned. This is an ownership convention,
not a security boundary: content scripts can read extension local storage.

Keep cohesive workflows together; split files when responsibilities genuinely
diverge. See `docs/decisions.md` for architectural decisions.
