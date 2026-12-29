# Releasing ani2arr

For setup and local checks, see [Development](../../README.md#development)
and the [commit instructions](../../.github/commit-instructions.md).

## Release

Only a **new protected version tag** on the tip of `main` after CI passes
can publish. Pull requests and manual runs never submit to the stores.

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
  references opaque PNG files in `docs/images/` (up to 2400×1800). The authenticated
  rehearsal compares actual pixels, captions and order, not file encodings.
  [AMO](https://mozilla.github.io/addons-server/topics/api/addons.html#preview-create)
  does not replace images in place. New images must be verified before old
  ones are removed. Only an exact image and caption from the previous tag,
  matching the live version, can be retired. Reconcile unexpected or duplicate
  images with the dashboard before tagging.
- **Chrome screenshots:** keep 1–5 numbered PNG files in [store/chrome](../../store/chrome/),
  1280×800 or 640×400, in display order.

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

- **Verify publication** checks each stable release with `SHA256SUMS.txt`
  every six hours for 30 days, independently per store. It reads AMO metadata
  for the exact public version (install from AMO only) and checks Chrome's
  published versions. A newer Chrome version cannot prove an older one went
  live. Checks are stateless and repeat even after success.
- Inspect Actions summaries. An AMO 404 can mean pending or rejected. Pending
  checks fail during a final 24-hour window after day 30. Enable GitHub Actions
  failure notifications; check dashboards if scheduled runs were missed.
  Recheck any release without resubmitting with
  `gh workflow run release-verify.yml --ref main -f tag=vX.Y.Z`.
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

Open a focused PR against `main` with the fix, a new patch version and its
changelog entry. Follow the [same release steps](#rehearse-then-release).
Never reuse or move an existing tag.
