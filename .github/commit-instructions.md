# Commit Instructions

Use Foundation's [Scoped Commits standard](https://github.com/infectiousstupidity-labs/foundation/blob/b22ece06990250434444b860bb4947495c9addbf/src/content/docs/standards/scoped-commits.md).

```text
<scope>: <description>

[optional body and trailers]
```

Choose a scope identifying the affected subsystem, package or path. Use an
imperative description. Separate the body from the subject with a blank line.
Multiple scopes and optional ticket references are supported. Git-generated
merge, revert, reapply, fixup, amend and squash subjects are accepted.
Conventional Commits syntax such as `feat(mapping): ...` is not used.

```text
mapping: preserve ambiguous upstream targets
providers, rpc: share connection state
tooling (210): migrate development tooling
release: prepare vX.Y.Z
```

Install the native prek hook once per checkout after installing the mise tools
and project dependencies. Remove any old Husky-only `core.hooksPath` override
from this repository after confirming it is not a user-managed hook location.

```sh
mise exec -- prek install --hook-command 'mise exec -- prek'
```

The hook checks the actual subject and separator without rewriting history.
