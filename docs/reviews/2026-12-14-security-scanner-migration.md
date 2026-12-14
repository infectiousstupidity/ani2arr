# Security scanner and Renovate qualification (#210)

Retires the legacy Gitleaks and Semgrep CI jobs in favour of the pinned
Betterleaks and Opengrep checks introduced by #211. Measured on Linux with
mise 2026.12.6, Opengrep 2.1.0, Betterleaks 1.10.1 and the maintained Semgrep
rules pinned at `8eb1ac1` (2026-12-05). The comparison used the legacy
`p/default` inventory from
[job 151503419671](https://github.com/infectiousstupidity/ani2arr/actions/runs/49245842492/job/151503419671).
Rules are fetched for internal development and CI use only and are not
bundled or redistributed.

## Result

| Check | Before | After |
| --- | --- | --- |
| Secrets in CI | Gitleaks 8.24.3 action, PR range only | Betterleaks, full history |
| Secrets before commit | Betterleaks staged scan | Unchanged |
| Source scan | Semgrep `p/default` (registry, floating) plus 36 Opengrep rule files | 55 pinned Opengrep rule files |
| Rule fixture qualification | Every CI run | `Security rules` workflow on scanner or rule changes; `mise run security-source:qualify` locally |
| Removed | | `Gitleaks` and `Semgrep` jobs, `.gitleaks.toml`, legacy inventory step |

The Oxlint `no-unsanitized` and regexp fallback from #209 is unchanged. No
dependency, lockfile, application or release workflow change.

## Opengrep coverage

The legacy job ran 266 rules over 447 files. Its timing data held 307 distinct
rule IDs. The count is not a target: each ID was judged against this
repository's actual files, imports and rule semantics.

| Disposition | IDs |
| --- | ---: |
| Configured in Opengrep | 45 |
| Covered by Betterleaks | 32 |
| Covered by another configured rule | 1 |
| Not applicable to this repository | 219 |
| Accepted gap (secret families) | 10 |
| Total | 307 |

Tracked code imports React, Radix, TanStack Query, WXT, valibot, idb,
p-queue and p-retry, plus Node `child_process`, `fs`, `path` and `url` in
scripts. `ajv`, `bluebird`, `jsonwebtoken` and `sax` occur only as locked
transitive tool dependencies, never in scanned source.

### Added in this change

Each rule is a legacy ID applicable to current contents and passes its
upstream fixtures:

- Browser and React: `detect-replaceall-sanitization`,
  `unknown-value-with-script-tag`, `unsafe-formatstring`,
  `react-unsanitized-method`, `react-insecure-request` (plain-HTTP `fetch` in
  any TS/JS), `detect-insecure-websocket`.
- Node scripts: `detect-child-process`, `spawn-shell-true`, `spawn-git-clone`,
  `path-join-resolve-traversal`, `bypass-tls-verification`.
- Dependency policy: the three pnpm workspace rules, Renovate and Dependabot
  minimum-age rules.
- Repository content: `bash_reverse_shell`, `detected-generic-api-key`,
  `detected-generic-secret`.

The two generic secret rules are kept because they detect ani2arr's own
credential shape. Ten random 32-hex keys per assignment form were caught
30/30 by `detected-generic-api-key` and 24/30 by Betterleaks, whose generic
rule is entropy-filtered.

The main scan now uses `--enable-interfile`. The upstream open-redirect rule
then follows a `URLSearchParams(location.search)` source into another module.
Legacy Semgrep ran it per file only.

### Covered elsewhere

- `detect-shai-hulud-backdoor` matches only `.github/workflows/discussion.yaml`.
  `run-shell-injection` covers the same expressions in every workflow and
  rejected that payload shape.
- 32 `generic.secrets` IDs map to Betterleaks families.

### Not applicable

219 IDs target languages, frameworks or infrastructure absent from the
repository:

- Server frameworks: Express (47), AWS Lambda (10), NestJS (3), Sequelize (4)
  and SQL clients.
- Infrastructure: Kubernetes (14), Docker Compose (6), nginx (10), AWS CDK
  and JSON (8), Argo, OpenAPI and Dockerfile.
- Other languages and templates: Python, Ruby, Java, C#, Scala and Go, plus
  Visualforce templates.
- Absent libraries: Angular, Vue, Playwright, Puppeteer, JWT libraries, node
  crypto and other single-library rules.
- Node `http`/`https`/`ftp`/`telnet`/`tls` transport rules: those modules are
  not imported. Plain-HTTP `fetch` is covered above.
- Express-request taint (`code-string-concat`), server CORS, mustache, CSRF,
  and Bun/npm/Yarn/uv/Poetry age gates. pnpm reads its age gate from
  `pnpm-workspace.yaml`.

`curl-pipe-bash` stays configured but has no current targets. The repository
tracks no shell files.

### Accepted gaps

- Betterleaks has no detector family for Amazon MWS, AWS AppSync or session
  tokens, bcrypt hashes, `/etc/shadow`, HockeyApp, Kolide, Braintree,
  SoftLayer or `sshpass` passwords. None is used here; add the matching
  maintained rule if that changes.
- `bypass-tls-verification` matches `NODE_TLS_REJECT_UNAUTHORIZED = 0` and
  `rejectUnauthorized: false`, not the string `"0"`. Legacy Semgrep ran the
  same rule.
- The pnpm `trustPolicy` and `blockExoticSubdeps` rules only report a missing
  setting when the workspace declares `packages` or `catalog`. Neither is set,
  and Foundation does not set them either. Adopting them would be a separate
  dependency-policy decision.

### HTML fixture exclusion

Reviewed again. `html-in-template-string` flags eight interpolated fixed
literals in two MyAnimeList happy-dom test fixtures. Only that rule excludes
those two exact files; every other rule scans them. The completeness check
requires all other source.

## Qualification

- 55/55 rule files pass their upstream annotated fixtures. The main scan
  loads 53 rules: `curl-pipe-bash` has no targets.
- Clean scan of 463 tracked files with zero findings, errors or skipped
  rules. `pnpm-lock.yaml` and two files over 1 MB are skipped, as in the
  legacy job.
- The completeness check now covers all tracked JS/TS, HTML, workflows and the
  pnpm, Renovate and Dependabot policy files.
- `mise run security-source` failure probes, each on a disposable clean
  clone:

| Probe | Exit | Reported by |
| --- | ---: | --- |
| `minimumReleaseAge: 1440` | 1 | `pnpm-minimum-release-age` |
| Renovate rule without age | 1 | `renovate-missing-minimum-release-age` |
| Dependabot entry without cooldown | 1 | `dependabot-missing-cooldown` |
| Committed 32-hex API key | 1 | `detected-generic-api-key` |
| `fetch("http://…")` | 1 | `react-insecure-request` |
| `discussion.yaml` payload | 1 | `run-shell-injection` |
| `spawnSync(…, { shell: true })` | 1 | `spawn-shell-true` |
| TLS verification disabled | 1 | `bypass-tls-verification` |
| Unencrypted WebSocket URL | 1 | `detect-insecure-websocket` |
| Cross-module open redirect | 1 | `js-open-redirect` |
| `scripts/`, `src/` or an HTML entrypoint ignored | 1 | Completeness check |
| Unavailable rule revision | 2 | Opengrep configuration error |

The earlier #211 probes still apply: ignored findings, malformed output,
scan errors, skipped rules and missing configuration all fail.

## Betterleaks replacement

- Rules: Betterleaks 1.10.1 has 466 default rules; Gitleaks 8.24.3 has 208.
  Four Gitleaks IDs are absent by name and have Betterleaks equivalents:
  Datadog, Etsy and two JFrog/Artifactory rules.
- On the 50 upstream Semgrep secret fixtures, Betterleaks found 26 files and
  Gitleaks 25. Betterleaks deliberately ignores the documented
  `…EXAMPLE` AWS key. It also reports an AWS key ID only together with its
  secret access key; a synthetic random pair was reported and redacted.
- Scope widens from the PR commit range to the full history in CI, plus the
  staged pre-commit hook. Validation stays off, and output stays redacted.
  `gitleaks:allow` comments are ignored.
- `.gitleaks.toml` allowlisted all of `pnpm-lock.yaml`. Betterleaks ignores
  that file unless explicitly loaded, so the lockfile stays scanned. The
  file is removed.
- Full history is clean in about 2 seconds. Without `.betterleaksignore` it
  reports exactly two findings: a "Hide/Show password" `aria-label` and a
  placeholder credential URL in a malformed-URL rejection test. Both
  fingerprints are exact single-line entries; no path-wide exception exists.

## Renovate

Renovate 45.34.0 was run locally in lookup-only mode, with a read-only token.
Strict config validation passed.

- **Extraction:** 46 direct dependencies, 5 overrides, 6 mise tools including
  `github:opengrep/opengrep`, and SHA-pinned Actions.
- **Schedule:** active only on Monday 00:00–03:59 UTC.
- **Grouping:** non-major updates are grouped; majors and pnpm get their own
  branches.
- **pnpm for lockfile generation:** 12.26.0 from mise. Without that pin,
  `lockfileVersion: '9.0'` alone would select the latest pnpm. Supported
  since Renovate 44.218.0.
- **Fixed:** the digest-pinning rule also matched `jdx/mise-action`'s
  `with: version`. That raised a repository warning and dropped mise CLI
  updates. It now applies only to `uses:` actions.
- **Opengrep:** Renovate updates `version` but not the five `checksum` entries.
  A stale checksum makes `mise install` fail closed. Opengrep updates now get
  their own branch with a reviewer note.
- **Rule revision:** a `github-digest` custom manager proposes new
  `semgrep-rules` revisions from `develop`. Each proposal triggers the
  `Security rules` workflow. The seven-day age uses the branch head's commit
  time, so steady upstream activity can hold an update indefinitely.

Hosted operation is not verified. `renovate.json` reached main after this
week's window, no Renovate branch, PR or event exists, and installing the
Mend app needs maintainer approval. Dependabot version updates stay enabled
until the first Renovate PRs are reviewed. The dependency graph, Dependabot
alerts and security updates stay on.

Open maintainer decisions:

1. A repository without merged Renovate PRs runs daily, then every four hours
   after the first merge. Hosted runs can miss a four-hour weekly window.
2. Renovate security PRs ignore the schedule and PR limits by default. Pick
   one provider for security PRs to avoid duplicates with Dependabot.
3. The `uuid` security override will receive major-update proposals
   (11 → 14).

## Rollback

Revert this change to restore the `Gitleaks` and `Semgrep` jobs,
`.gitleaks.toml`, the per-run fixture step and the previous `renovate.json`.
Tool pins and dependencies are unaffected.
