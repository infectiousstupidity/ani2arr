# Oxlint and Oxfmt qualification (#207)

Compared main 62982f0 plus the two temporary scripts in 9f68dda with the
migration on Linux, Node 26.13.1, pnpm 12.21.0, TypeScript 6.0.3. Used
Foundation b22ece0's Oxlint 1.96.0 and Oxfmt 0.81.0 pins (registry latest
1.97.0 / 0.82.0). This is a migration of the project's existing policy,
not adoption of Foundation's entire greenfield preset or hook manager.

| Measurement | Before | After |
| --- | ---: | ---: |
| Runtime / dev declarations | 21 / 33 | 21 / 29 |
| Lockfile packages, including platform binaries | 911 | 925 |
| Lint src, 377 TS/TSX files | 11.974 s | 2.918 s |
| Format check, same 413 paths | 2.783 s | 0.088 s |

Medians of three local wall-clock runs including pnpm. ESLint 9.39.5 had
one warning; Oxlint reports that external-store effect and a duplicate
import warning, no errors. Prettier 3.10.2 rejected the two handoff scripts
(stopping baseline validate); Oxfmt reported 19 files before formatting.
The final scope includes JS/MJS, TS/TSX, HTML, CSS, JSON and both YAML
extensions under src, perf, scripts and at root, not workflows, docs,
public metadata, lockfiles or build output. Two writes produced identical
bytes; 418 paths checked. Commit 422f5ce isolates 17 reformatted files.

## Coverage

Ran the supplied inventory, paired probes, Oxlint rule listing and
@oxlint/migrate 1.96.0 with nursery, type-aware and details enabled. The
migrator skipped 44 rules. The explicit list in oxlint.config.mjs is the
mapping: same-name rules retain their severity unless noted below. The
old config and probe sources remain available at 9f68dda.

- Five effective groups including synthetic paths: JS/JSX/CJS, MJS (+Node),
  JS tests (303 enabled each), TS/TSX/MTS/CTS and TS tests (289 each).
  Browser and generated WXT globals apply throughout. Test globs add Vitest
  and ignore underscore-prefixed args, variables and catches. node_modules
  excluded. Strict parsing covers duplicate arguments and legacy octal;
  JSX references count as uses. Native core handles TS array construction,
  unused expressions and unused variables, including values used only in
  type queries. Checked the latter in both production and test files.
- Seven import rules native. import-x plus its TS resolver still checks
  unresolved modules: a missing @/ import fails; @/shared/types/anime-format
  resolves. In JS, defineBackground passes and a fictitious global fails.
- React recommended and JSX runtime use native checks except no-deprecated
  (verified React.createClass). Refresh's Vite preset retains constants and
  compound components via JS: native rejected the three WXT content exports.
  Hooks and Compiler diagnostics are native; config/gating validate compiler
  options that Oxlint fixes internally, not source rules. Keep the compiler
  and tsc. Both Mozilla DOM rules and all nine unnecessary-effect warnings
  run through their original plugins.
- Of 164 Unicorn entries, 122 use native Unicorn and 41 use unicorn-js.
  Beyond missing implementations, native filename-case missed directories,
  import/no-named-default missed exports, and four native checks differed on
  test-local helpers, type guards as callbacks, conditional object spreads
  and error types. Preserve the original rules rather than change runtime
  code. Unicorn 65.0.1's better-regex is a removed-rule stub. No baseline
  warning exists; regexp/prefer-d now warns for /[0-9]/ but not /\d/.
  This replaces the tested behavior, not a general regex optimizer.
- Retained complexity 20, depth 4, callbacks 4 and parameters 6. All four
  boundary pairs passed. All six inline exceptions keep their original
  scope. An unused disable warned. A mixed-case directory and a named
  default export each failed after switching to the JS implementation.

Expanded 17 pairs to 39 and replayed against the final install. All 78
named severities matched, including security sinks, conditional Hooks,
missing dependencies, state updates, immutability, refs, purity, static
components, useMemo, incompatible libraries, globals, error boundaries,
Refresh and all nine effect checks. Three bad examples did **not** trigger
on either side: the removed regex rule above, manual memoization (reported
as exhaustive-deps instead) and an inline class (unsupported-syntax).
The latter two retain their native error and warning respectively; those
fixtures are not positive evidence. Other diagnostics were not required to
match. In particular ESLint flagged random mixed-case fixture directories.

## Gates and constraints

Clean frozen strict-peer install and both low-threshold audits (all and
production) passed with zero advisories. A disposable unformatted source
failed format:check; after formatting, both git hook run pre-commit and
CI=true pnpm validate exited 1 on no-unsanitized/property for dynamic
innerHTML. Removed the fixture. Target lint and full validate passed:
compilation, 822 tests in 96 files, Firefox MV2 and Chrome MV3 builds.
[PR CI](https://github.com/infectiousstupidity/ani2arr/actions/runs/49233174589)
passed validation, Gitleaks and Semgrep at 422f5ce. See #209 for head CI.

oxlint-tsgolint 7.0.2009 resolved the project (~3 s trial) but enabling
Foundation's promise rules added 20 floating and 15 misused promise errors
outside the existing policy. It is not required for these checks. ESLint 9
remains a plugin peer, not a second lint command. React 7.37.5 excludes
ESLint 10; Unicorn 81.0.2 requires >=10.4. The typescript-eslint 8.75.0
<6.1 constraint is removed; TS7 still needs independent qualification (#205).
