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

From a trusted checkout on Linux, with `gh` signed in as the repository owner,
`jq` and `mise` installed, run:

```sh
bash scripts/setup-store-auth.sh
```

Use `--status` for a read-only check of the settings, not their validity.
The script is specific to this repository. It checks both deployment
environments and offers to protect an unprotected `main` from deletion and
force pushes. Normal pushes stay enabled.

1. Generate [Mozilla credentials](https://addons.mozilla.org/developers/addon/api/key/).
   Paste the issuer and secret into the hidden `gh` prompts, never into chat.
   They go directly to `FIREFOX_JWT_ISSUER` and `FIREFOX_JWT_SECRET` in the
   `firefox` environment. Reruns skip existing secrets; replace a wrong or
   expired pair with `gh secret set NAME --env firefox` for each name.
2. Sign in to Google if prompted and confirm the account. The script uses
   mise's Google Cloud CLI to create or resume `ani2arr-store-1005526840`,
   enable the necessary APIs and configure a dedicated service account with
   [short-lived credentials](https://github.com/google-github-actions/auth#setup)
   for the Chrome release and verification jobs. It does not link billing,
   create private keys or change your default project.
3. In the [Chrome developer dashboard](https://chrome.google.com/webstore/devconsole/),
   [link the displayed account](https://developer.chrome.com/docs/webstore/service-accounts)
   and paste the publisher ID, not the extension ID. This grants authority
   over all items owned by that publisher. **Stop if another service account
   is already linked.** The script sets `GCP_SERVICE_ACCOUNT`,
   `GCP_WORKLOAD_IDENTITY_PROVIDER` and `CHROME_PUBLISHER_ID` in `chrome`,
   then runs the no-upload rehearsal. If Google permissions are still
   propagating, wait a few minutes and rerun the same command.

The repository already restricts `firefox` and `chrome` to branch `main` and
release tags `v*.*.*`. Two active tag rulesets restrict creation to the owner
and block updates and deletions. Keep these restrictions in place. Tagging
is approval; push the tag as the owner, not with Actions' built-in token.

### Store listings

Review the [store files](../../store/) in the release PR. Everything here is
public, including reviewer instructions. **Never include passwords, API keys,
private server URLs or personal data**, even in screenshots.

- **What's new:** GitHub gets the first changelog section. Firefox gets its
  `### Highlights` text, or the section body without the heading and release
  date for shorter releases. Keep that text and `store/reviewer-notes.txt`
  at or below 3,000 characters each. Only the latter goes in Mozilla's reviewer
  field. Chrome has no equivalent per-version field in its publishing API.
- **Description:** edit `extDescription` in [the English messages](../../src/locales/en.yml)
  for the shared short description and [description.txt](../../store/description.txt)
  for the English listing. Use plain text that works in both stores.
- **Firefox screenshots:** [the ordered gallery](../../store/firefox-screenshots.json)
  references opaque PNGs in `docs/images/` (up to 2400×1800). The authenticated
  rehearsal compares actual pixels, captions and order, not file encodings.
  [AMO](https://mozilla.github.io/addons-server/topics/api/addons.html#preview-create)
  does not replace images in place. New images must be verified before old
  ones are removed. Only an exact image and caption from the previous tag,
  matching the live version, can be retired. Reconcile unexpected or duplicate
  images with the dashboard before tagging.
- **Chrome screenshots:** keep 1–5 numbered PNGs in [store/chrome](../../store/chrome/),
  1280×800 or 640×400, in display order. The initial five are the original
  640×400 crops from the live v2.1.0 listing; no need to upload them again.

The release artifact's `store/` folder contains the Firefox inputs and a
ready-to-use `chrome/` folder. The job summary flags Chrome description and
screenshot changes against the previous release tag, **not** the live listing.
When flagged, compare those files with the [Chrome dashboard's Store listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
and save only the changed fields as a draft before tagging. Don't submit a
second review. Check the draft for unrelated edits. The workflow submits the
package but cannot edit or verify these fields. If you miss this step, finish
in the dashboard after the pending review. Check permissions, privacy and
support information separately; these are not managed by the workflow.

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

   Inspect **Release** in Actions, including the Firefox change counts and
   [Chrome dashboard handoff](#store-listings). This read-only rehearsal does
   not prove upload permission or store approval.
4. With explicit release approval, tag the exact reviewed SHA, not an arbitrary
   local HEAD. Replace the example version and SHA:

   ```sh
   git fetch origin main --tags
   git tag vX.Y.Z <reviewed-main-sha>
   git push origin refs/tags/vX.Y.Z
   ```

The tag run repeats validation and both store checks. It creates the GitHub
release with three ZIPs and `SHA256SUMS.txt`, then independently submits the
same checked files through WXT. Mozilla receives the listed build, release
notes and reviewer notes, then the source ZIP. Only after WXT succeeds does
the Firefox job update changed listing fields and screenshots. They can be
visible before approval. Chrome receives the MV3 ZIP via API v2. **Submitted
is not published.**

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
  in the dashboard. If Firefox accepted the version but a source or listing
  update failed, check the source attachment, notes and gallery individually.
  Use the original checksummed assets and store artifact, never a rebuild.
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
