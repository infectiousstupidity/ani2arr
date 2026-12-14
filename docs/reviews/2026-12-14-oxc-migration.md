# Oxlint and Oxfmt migration (#207)

Status: qualification preparation, not a completed migration. No dependency or
validation gate has been removed. The replacement tools have not been executed.

## Verified baseline

Repository `infectiousstupidity/ani2arr`, main
`62982f0c6723235a9c61892bcc20d9e71554d1c6` (merged #208).

- Node 26.13.1, pnpm 12.21.0, TypeScript 6.0.3 range, ESLint 9.39.5
  range, Prettier 3.10.2. Exact installed resolutions must be taken from
  the frozen lockfile and actual install, not inferred from ranges.
- 21 runtime and 33 development direct dependency declarations. These are
  manifest counts, not installed or unique transitive dependency counts.
- #205 records clean strict frozen installation, both audits zero, 822/822
  tests in 96 files, both extension builds, perf 15/15 and green PR CI at
  this revision. This migration has not reproduced those results.
- `pnpm lint` checks `src`; `pnpm lint:target` accepts arbitrary files;
  lint-staged fixes staged source TS/TSX. Preserve those entry points.
- `pnpm validate` performs audit, formatting, lint, compilation, tests, and
  both builds. CI also runs Gitleaks and Semgrep independently.
- The formatter checks source TS/TSX/CSS/HTML/YML, perf TS/TSX, scripts MJS,
  root TS/MJS, package.json, tsconfig.json and pnpm-workspace.yaml. It does
  not currently format the generated public metadata, lockfile, or docs.
  Preserve this scope and cover the requested additional extensions without
  accidentally including generated files. Decide whether workflow YAML is in
  scope explicitly rather than silently changing unrelated files.

## Rule inventory and migration risks

The existing flat config expands ESLint recommended, browser globals,
Node globals for MJS, WXT-generated auto imports, import-x recommended and
TypeScript, typescript-eslint recommended, React recommended and JSX runtime,
unnecessary-effect recommended, React Refresh Vite, React Hooks
recommended-latest, Unicorn recommended and no-unsanitized recommended.
Preset names are not evidence of their complete effective rules.

| Existing check | Candidate / required verification |
| --- | --- |
| ESLint core recommended | Native `eslint` rules; compare each effective rule, severity, options and file class. |
| TypeScript recommended | Native `typescript` plus TS-aware core rules; preserve test-only `_` ignore options. Keep `tsc --noEmit`. |
| Import-x recommended/TS | Native `import` where equivalent; verify WXT generated tsconfig, `@/` aliases, extension resolution and missing imports. |
| React recommended / JSX runtime | Native `react` where equivalent; preserve prop-types off and display-name error with `ignoreTranspilerName: false`. |
| React Refresh Vite | Native `react/only-export-components`, including `allowConstantExport: true` and all effective preset options. |
| Hooks / Compiler | Native hooks and compiler diagnostics where present in the installed release; evaluate `eslint-plugin-react-hooks` via `jsPlugins` for gaps. |
| Unnecessary effects | Evaluate the existing plugin using `jsPlugins`; compiler overlap alone does not establish equivalence. |
| Unicorn recommended | Native `unicorn` first. Map every effective rule. Preserve prevent-abbreviations and no-null off. |
| Unicorn better-regex | Existing warning. Native support not established; verify installed inventory and evaluate JS fallback. |
| no-unsanitized | Preserve both Mozilla property and method checks with original options via a proven native equivalent or the existing plugin. JSX-only checks are not equivalent. |
| Structural limits | Native `complexity` 20, `max-depth` 4, `max-nested-callbacks` 4 and `max-params` 6; exercise each boundary. |
| WXT auto imports | Preserve globals from `.wxt/eslint-auto-imports.mjs` without a manually maintained stale list. Verify generated alias and globals after `wxt prepare`. |

Check all inline disable directives (including parser complexity, Seerr
set-state-in-effect, tests with HTTP URLs, and mocked Hooks); preserve their
narrow scope and verify the migration does not silently ignore them.

The current Foundation main declares Oxlint 1.96.0, Oxfmt 0.81.0 and
oxlint-tsgolint 7.0.2009. These are initial candidates, not new ani2arr pins.
Verify actual registry versions, peer dependencies, release age and platform
packages. Use the repository's configured Node/pnpm and do not bypass release
age or strict peer policy. Keep TypeScript 6 until #205 separately qualifies
TypeScript 7, including WXT, Vitest and compiler behavior.

Relevant upstream docs:
- https://oxc.rs/docs/guide/usage/linter/migrate-from-eslint
- https://oxc.rs/docs/guide/usage/linter/js-plugins
- https://oxc.rs/docs/guide/usage/linter/type-aware
- https://oxc.rs/docs/guide/usage/linter/rules
- https://oxc.rs/docs/guide/usage/formatter/config

## Run the qualification

Use an isolated worktree, not the owner's checkout. Before changing the
manifest or the existing ESLint configuration, run with the pinned toolchain:

```sh
mkdir -p docs/local/oxc-207
pnpm install --frozen-lockfile --strict-peer-dependencies
node scripts/lint-migration-baseline.mjs > docs/local/oxc-207/baseline.json
node scripts/lint-migration-probes.mjs > docs/local/oxc-207/baseline-probes.json
pnpm list --depth Infinity --json > docs/local/oxc-207/baseline-deps.json
pnpm audit --audit-level low
pnpm audit --prod --audit-level low
pnpm validate
```

A baseline probe failure is evidence to investigate, not permission to waive
an expected rule. The probes are intentionally scoped to named diagnostics;
other diagnostics are retained for review. They do not prove every preset
rule or that the positive files are wholly lint-clean. The probe script
creates disposable source files below `src` and removes them in `finally`;
do not run the dev server or any other lint/build operation concurrently.
Do not execute the fixture source. If interrupted forcibly, remove only the
specific untracked `src/lint-parity-*` directory created by this run.

Install the eligible candidate Oxlint/Oxfmt in the worktree using pnpm.
Resolve and record the eligible `@oxlint/migrate` version and run the official
migrator against `eslint.config.mjs` after WXT preparation. Its output is a
starting point, not proof. Keep the legacy config and dependencies unchanged
until parity is established; do not commit the temporary dual stack.

```sh
pnpm exec oxlint --rules --format json > docs/local/oxc-207/oxlint-rules.json
node scripts/lint-migration-probes.mjs .oxlintrc.json > docs/local/oxc-207/candidate-probes.json
```

Review the rule inventory against each effective baseline group, including
rules unsupported by the native implementation. The probe runner recognizes
native rule names and the explicit aliases `unicorn-js`, `react-hooks-js`,
`react-refresh-js` and `import-x-js`. Use the original plugin namespace for
Mozilla DOM checks and the unnecessary-effect plugin. JS plugin compatibility
is experimental: run actual paired behavior tests. Do not substitute weaker
rules by name. Extend probes for every remaining Compiler, unnecessary-effect
and security rule that cannot be established by the inventory and upstream
conformance evidence; run actual hook and CI rejection tests separately.

Evaluate oxlint-tsgolint separately. Compare runtime, generated TS config
support and diagnostics; do not enable unrelated type-aware rules solely
because Foundation uses them. Do not remove the TypeScript compiler check.

## Formatting and cutover

The supplied `.oxfmtrc.json` is a candidate matching `.editorconfig` and
`prettier.config.ts`: tabs, width 2, line length 80, double quotes, semicolons,
LF, trailing commas and no import/Tailwind/package sorting. Verify the actual
installed schema and effective parser behavior, including YAML, CSS and HTML.

Use the same tracked file set for before/after timing. Run each formatter's
check and each linter several times under identical conditions; report median
wall time, versions, file counts and diagnostics. Confirm Oxfmt covers JS/MJS,
TS/TSX, CSS, HTML, JSON and YAML within the agreed scope and excludes generated
metadata and lockfiles. Format twice and compare resulting file bytes or tree
hashes. Keep mechanical reformatting in a separate commit.

Only after successful rule-by-rule and paired-probe qualification, switch
`lint`, `lint:target`, `format`, `format:check` and lint-staged to the new tools.
Preserve the staged fix behavior, CI/validate ordering, audit/security steps
and both builds. Avoid broad automatic lint fixes. Remove obsolete packages
and configs via pnpm, regenerate the lockfile through the configured resolver,
update README, and discard one-time migration tooling when its evidence has
been retained. Keep only proven required JS plugin fallbacks. If important
coverage cannot be reproduced, do not remove the old check or call the issue
complete; report the specific blocker.

Final acceptance: clean strict frozen install, both low-level audits, full
validate and PR CI; compare dependency counts and timing to baseline, test
real staged-file hook and CI rejection, review exact diff, record any remaining
TypeScript 7 constraints in #205. No merge, release or deployment implied.
