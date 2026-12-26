<!-- docs/dev/git-release-workflow.md documents local git, branch, push, and release workflows for ani2arr maintainers. -->
# Git And Release Workflow

## Workflow Navigator

- [Local commit](#local-commit): use when changes are ready to save in git.
- [Push existing work](#push-existing-work): use when commits should leave your machine.
- [New branch](#new-branch): use before risky, parallel, or multi-task work.
- [Release](#release): use when publishing a normal tagged release.
- [Hotfix](#hotfix): use when shipping a narrow patch release.

## Local Commit

Use local commits when a change is coherent and validated enough to keep. Use the
mise-managed toolchain and the [Scoped Commits hook](../../.github/commit-instructions.md).
Run the commands in a mise-activated shell, or prefix pnpm commands with
`mise exec --`.

Windows:

```powershell
git status --short
git diff
cmd.exe /d /s /c "pnpm run lint"
cmd.exe /d /s /c "pnpm run compile"
cmd.exe /d /s /c "pnpm run test"
git add <intended-files>
git status --short
git commit -m "scope: concise change"
```

Linux/macOS:

```bash
git status --short
git diff
pnpm run lint
pnpm run compile
pnpm run test
git add <intended-files>
git status --short
git commit -m "scope: concise change"
```

Run narrower checks only when the change is tiny and low risk. Run full validation before release prep, larger refactors, dependency changes, workflow changes, or anything that should be CI-ready:

```powershell
cmd.exe /d /s /c "pnpm run validate"
```

```bash
pnpm run validate
```

Stage only intended files. Leave unrelated local files unstaged.

## Push Existing Work

Push when commits are useful outside the local machine:

- review-ready or CI-ready work
- release prep
- a backup point worth preserving remotely
- a branch that another person or machine needs

Avoid pushing broken WIP to `main`. If work is incomplete but worth backing up, push it on a branch.

```powershell
git status --short
git log --oneline --max-count 5
git push origin main
```

## New Branch

Create a branch before work that may need review, rollback, or parallel changes.

Use a branch for:

- risky changes
- public pull requests
- experiments
- multi-task work
- hotfixes
- work that should not block `main`

Small solo-maintainer fixes can land directly on `main` when they are easy to inspect and validate.

```powershell
git switch main
git pull --ff-only
git switch -c short-topic-name
```

## Release

Only a **new protected tag** on the green tip of `main` can publish. A PR or a
manual run cannot submit anything. A person or agent follows the same steps.

### One-time setup

1. Protect `main`. Add active tag rules for `v*`: restrict creation to release
   maintainers and prevent updates and deletions. Tagging is approval. Only
   tag a reviewed commit; local Git credentials must be allowed to create
   tags. A push from Actions using its built-in token won't start Release.
2. Create GitHub environments `firefox` and `chrome` before running store checks.
   Allow only branch `main` and tags `v*`. Set credentials at environment level,
   not in the repository, the working tree, or agent prompts. If using required
   reviewers, each environment job (including status checks) needs approval.
3. In `firefox` save [Mozilla API credentials](https://addons.mozilla.org/developers/addon/api/key/)
   as secrets `FIREFOX_JWT_ISSUER` and `FIREFOX_JWT_SECRET`. The existing
   listed add-on uses the Gecko ID in `wxt.config.ts`.
4. Enable the Chrome Web Store API, link a dedicated [service account](https://developer.chrome.com/docs/webstore/service-accounts)
   to the existing publisher and configure [Google Workload Identity Federation](https://github.com/google-github-actions/auth#setup)
   through that service account. Restrict trust to this repository's numeric
   ID, the `chrome` environment, main or protected release tags, and the
   `release-stores.yml` and `release-verify.yml` job workflows. Grant only this
   trusted identity permission to impersonate that account. Set environment
   variables `GCP_WORKLOAD_IDENTITY_PROVIDER` (full provider resource name),
   `GCP_SERVICE_ACCOUNT` (email) and `CHROME_PUBLISHER_ID` (not the item ID).
   No private key or refresh token is needed.

### Rehearse, then release

1. Prepare a PR. Align the `package.json` version, first `CHANGELOG.md` section
   and README badge. Review permissions, privacy disclosures, listing text
   and upgrade behavior. Replace `Released: Unreleased` with the date before
   tagging. The first changelog section becomes the GitHub notes.
2. In a clean Linux checkout with the frozen install, `unzip` and `diff`, run:

   ```sh
   mise exec -- pnpm run validate
   mise exec -- pnpm run release:package
   ```

   Packaging checks the manifests and rebuilds Firefox from the exact sources
   ZIP using [the reviewer instructions](../../SOURCE_CODE_REVIEW.md). Compare
   the unpacked files, not ZIP timestamps. PRs touching the release pipeline
   upload a rehearsal artifact; CI validates separately. Neither uses store secrets.
3. After merge and green main CI, run the authenticated rehearsal:

   ```sh
   gh workflow run release.yml --ref main -f check_stores=true
   ```

   Inspect **Release** in Actions. This validates, packages and runs WXT's
   read-only store checks. It does not prove upload permission or store approval.
4. With explicit release approval, tag the exact reviewed SHA, not an arbitrary
   local HEAD. Replace the example version and SHA:

   ```sh
   git fetch origin main --tags
   git tag vX.Y.Z <reviewed-main-sha>
   git push origin refs/tags/vX.Y.Z
   ```

The tag run repeats validation and both store checks. It creates the GitHub
release with three ZIPs and `SHA256SUMS.txt`, then independently submits the
same checked files through WXT. Mozilla receives the listed build and sources;
Chrome receives the MV3 ZIP via API v2. **Submitted is not published.**

### Check results and recover

- **Verify publication** checks the latest automated release every six hours
  for 30 days. Run it sooner or for an older tag with
  `gh workflow run release-verify.yml --ref main -f tag=vX.Y.Z`. Inspect the
  job summaries for pending reviews. It checks the live Chrome version and
  adds Mozilla's matching signed XPI and separate `.xpi.sha256` to GitHub after
  checking the AMO digest, manifest and contents against the Firefox ZIP.
  Leave GitHub releases mutable if using this late attachment.
- If a submission fails, check the store dashboard first. Don't cancel or
  repeat a pending review. If no submission was accepted, fix the cause and
  use `gh run rerun RUN_ID --failed` on the original tag run within 30 days.
  Successful jobs aren't repeated. If an upload already succeeded, finish it
  in the dashboard. Use the original checksummed assets, never a rebuild.
- For code, policy or package corrections, prepare a new version. Never move a
  published tag. If a draft GitHub release was left by a failed asset upload,
  inspect it before retrying; automation does not overwrite releases.

## Hotfix

Use hotfixes for narrow fixes that should ship before the next normal release.

```powershell
git switch main
git pull --ff-only
git switch -c hotfix-short-name
```

Fix only the patch issue. Run focused checks while editing, then run full validation before release.

Windows:

```powershell
cmd.exe /d /s /c "pnpm run validate"
git add <intended-files>
git commit -m "scope: correct behavior"
git switch main
git merge --ff-only hotfix-short-name
```

Linux/macOS:

```bash
pnpm run validate
git add <intended-files>
git commit -m "scope: correct behavior"
git switch main
git merge --ff-only hotfix-short-name
```

Then follow [Release](#release) with the next patch version, such as `v2.1.1`.
