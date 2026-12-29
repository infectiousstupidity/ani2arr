<p align="center">
  <img src="src/assets/icon.png" alt="ani2arr icon" width="96" height="96">
</p>

<h1 align="center">ani2arr</h1>

<p align="center">
  Add or request anime from AniList, AniChart, and MyAnimeList.
</p>

<p align="center">
  <a href="https://addons.mozilla.org/en-US/firefox/addon/ani2arr/" target="_blank" rel="noopener noreferrer"><img alt="Firefox Add-on" src="https://img.shields.io/badge/Firefox-AMO-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white"></a>
  <a href="https://chromewebstore.google.com/detail/ani2arr/eabpmdcepaidljblhlojckmkmnhdlfcc" target="_blank" rel="noopener noreferrer"><img alt="Chrome Web Store" src="https://img.shields.io/badge/Chrome-Web%20Store-4285F4?style=for-the-badge"></a>
  <a href="https://github.com/infectiousstupidity/ani2arr/releases" target="_blank" rel="noopener noreferrer"><img alt="Release 2.2.1" src="https://img.shields.io/badge/Release-v2.2.1-6e6e6e?style=for-the-badge&logo=github&logoColor=white"></a>
  <br>
  <a href="https://github.com/infectiousstupidity/ani2arr/actions/workflows/ci.yml" target="_blank" rel="noopener noreferrer"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/infectiousstupidity/ani2arr/ci.yml?branch=main&label=CI&style=for-the-badge&logo=githubactions&logoColor=white"></a>
  <img alt="Languages: en | ja" src="https://img.shields.io/badge/Languages-en%20%7C%20ja-6e6e6e?style=for-the-badge">
  <a href="LICENSE"><img alt="License GPL-3.0-only" src="https://img.shields.io/badge/License-GPL--3.0--only-6e6e6e?style=for-the-badge"></a>
</p>

> This README and the version badge describe `main`. Check the [changelog](CHANGELOG.md)
> for unreleased features and the [latest release](https://github.com/infectiousstupidity/ani2arr/releases/latest)
> for the published build. Store updates may arrive later.

ani2arr adds controls to [AniList](https://anilist.co/search/anime) anime pages
and browse results, [AniChart](https://anichart.net/) charts, and
[MyAnimeList](https://myanimelist.net/anime/season) anime pages, seasonal lists,
rankings and search results. Connect the self-hosted services you use:

| Provider | Actions |
| --- | --- |
| Sonarr | Add and edit series. |
| Radarr | Add and edit movies. |
| Seerr | Request movies or TV seasons and check request status. Seerr applies its own server defaults. |

Use Sonarr and Radarr directly, use Seerr alone, or combine them. ani2arr
cannot delete library items.

## Install

- **Firefox 142+:** [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ani2arr/)
- **Chrome / Chromium 120+:** [Chrome Web Store](https://chromewebstore.google.com/detail/ani2arr/eabpmdcepaidljblhlojckmkmnhdlfcc)

### Manual install

- **Firefox:** Install from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ani2arr/).
  The GitHub Firefox ZIP is a build artifact, not an installer.
- **Chrome / Chromium:** Download the Chrome MV3 ZIP from
  [GitHub Releases](https://github.com/infectiousstupidity/ani2arr/releases),
  verify its SHA-256 checksum and extract it. In `chrome://extensions`,
  enable **Developer mode**, choose **Load unpacked** and select the extracted folder.

## Setup

1. Open the extension options. Enter each provider’s final URL, including any
   reverse-proxy path (for example, `https://media.example/sonarr`). ani2arr
   rejects redirects, even on the same host or from HTTP to HTTPS.
2. **Sonarr or Radarr:** Enter the API key and choose a quality profile, root
   folder, monitoring settings and other defaults.
3. **Seerr:** Choose **Check Seerr session**. If prompted, sign in on Seerr’s
   own page in the same browser profile, then choose **I have signed in — check again**.
4. Open an anime page or listing. Check the match before adding or requesting it.

### Fix a match

Your manual mappings take precedence over public
[AniBridge mappings](https://github.com/anibridge/anibridge-mappings) and automatic
matches. If a title is missing or wrong, choose the correct series or movie
manually. Radarr and Seerr share the same TMDB movie override. Clearing an
override restores automatic lookup, starting with AniBridge.

## Hide and select anime on AniList

On [Browse anime](https://anilist.co/search/anime), hover over or focus a card
to hide it locally. **Undo hide** reverses the change. **Show hidden** reveals
hidden cards without selecting them. To restore a title later, search by title
or ID in **UI & Actions**. Hiding never changes your AniList account or library.

| Action | What goes into review |
| --- | --- |
| **Select** | The titles you pick. Changing the search or leaving selection mode clears your selection. |
| **Select loaded** | Cards already loaded on the page. New results stay unselected. |
| **Add season** | All pages of the chosen season and year for Sonarr and Radarr, excluding hidden titles and titles AniList marks as adult. Retry if a page fails or repeats. |

Nothing is added until you confirm. Filter by format or season year using local
metadata. A title must match one value in each active filter. Missing values
are marked **Unverified** and excluded. **Clear filters** keeps manual exclusions.

### Add to Sonarr or Radarr

Review matches and monitoring settings. Several titles can map to one Sonarr
series, which may include episodes from hidden titles. Bulk adds never edit
existing entries or monitor Radarr collections. Only existing tags are supported.
Immediate searches are off unless you enable them for this run.

On browsers without the Navigation API, confirm each addition separately with
**Review remaining**.

### Request through Seerr

**Preview Seerr** requires Seerr 3.5.2, a verified browser session and Seerr
browse actions. It does not require Sonarr or Radarr in ani2arr. API keys
support single-title requests only.

Check the server, requester, movies and missing TV seasons. Shared seasons
count once. Resolve missing matches individually. If Seerr requires a whole
series, select all missing seasons or exclude that series. **Request** uses
standard quality and respects Seerr quotas and approvals. Approval does not
mean a title is available.

### Stop or retry a batch

Keep the tab open. **Stop remaining** cannot undo an operation already sent. If the run pauses, review the remaining titles again. Check uncertain
results in the destination service before retrying. Closing the tab discards
the report and does not resume requests automatically.

## Screenshots

| AniList anime page | AniList browse | AniChart browse |
| --- | --- | --- |
| <a href="docs/images/anilist-anime-page.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/anilist-anime-page.png" alt="ani2arr Sonarr, Radarr, and Seerr actions on an AniList anime page" width="260"></a> | <a href="docs/images/browse-page.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/browse-page.png" alt="ani2arr actions on AniList browse results" width="260"></a> | <a href="docs/images/anichart.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/anichart.png" alt="ani2arr actions on AniChart seasonal anime listings" width="260"></a> |

| Sonarr/Radarr add modal | Sonarr/Radarr edit modal | Mapping modal |
| --- | --- | --- |
| <a href="docs/images/modal-add.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/modal-add.png" alt="ani2arr Sonarr and Radarr add modal" width="260"></a> | <a href="docs/images/modal-edit.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/modal-edit.png" alt="ani2arr Sonarr and Radarr edit modal" width="260"></a> | <a href="docs/images/modal-mapping.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/modal-mapping.png" alt="ani2arr manual mapping modal for missing or incorrect matches" width="260"></a> |

| Seerr request modal | Seerr target picker |
| --- | --- |
| <a href="docs/images/modal-seerr-request.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/modal-seerr-request.png" alt="ani2arr Seerr request modal" width="260"></a> | <a href="docs/images/modal-seerr-target.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/modal-seerr-target.png" alt="ani2arr Seerr target picker for missing or ambiguous TMDB matches" width="260"></a> |

| Provider options | Mapping options | UI options |
| --- | --- | --- |
| <a href="docs/images/options-provider.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/options-provider.png" alt="ani2arr provider options for Sonarr, Radarr, and Seerr" width="260"></a> | <a href="docs/images/options-mapping.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/options-mapping.png" alt="ani2arr mapping options" width="260"></a> | <a href="docs/images/options-ui.png" target="_blank" rel="noopener noreferrer"><img src="docs/images/options-ui.png" alt="ani2arr UI options" width="260"></a> |

## Seerr troubleshooting

**Session not found?** Third-party cookie blocking, Firefox Containers and
private browsing can prevent the extension from using your Seerr session.
Check that you signed in at the configured URL in the same browser profile.
For servers without CSRF protection, **Connection method → Global API key**
is an alternative. This key is privileged. Never share it with untrusted users.

**Session verified but requests rejected?** If Seerr requires CSRF protection,
choose **Enable CSRF support** after a rejection. This requests optional cookie
access to read the configured server’s `XSRF-TOKEN`. ani2arr never reads the
HTTP-only session cookie. Without permission, requests to that server stay
blocked. A global API key does not bypass CSRF protection.

**Missing episode counts?** ani2arr shows Seerr request status, but does not
inspect Plex libraries or count available Plex episodes.

## Privacy and permissions

ani2arr stores settings and API keys locally and sends each key only to its
configured provider. It requests metadata from AniList GraphQL and Jikan
(MyAnimeList) and downloads AniBridge mappings from GitHub. There is no
developer-operated backend or analytics service.

The extension runs on AniList, AniChart and MyAnimeList. It requests access to
provider hosts when you configure them. Host permissions cannot be limited to
subfolders, and Firefox cannot limit them by port. See the
[privacy policy](PRIVACY.md) for the data sent to each service and optional
Seerr cookie access.

## Support and issues

[Report a bug](https://github.com/infectiousstupidity/ani2arr/issues/new?template=bug_report.yml) ·
[Report a mapping issue](https://github.com/infectiousstupidity/ani2arr/issues/new?template=mapping_issue.yml) ·
[Request a feature](https://github.com/infectiousstupidity/ani2arr/issues/new?template=feature_request.yml)

Report [security vulnerabilities privately](SECURITY.md), not in a public issue.

## Development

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
| Scan for secrets and source vulnerabilities, then audit dependencies | `pnpm run security` |
| Lint GitHub Actions workflows | `mise run lint-workflows` |
| Build both browsers or create ZIPs in `.output/` | `pnpm build:all` or `pnpm zip:all` |

See the [commit instructions](.github/commit-instructions.md) and
[release guide](docs/dev/git-release-workflow.md). Direct dependencies use
caret ranges. The lockfile records reviewed versions, subject to a seven-day
minimum release age.

## License

[GNU General Public License v3.0](LICENSE). Thanks to the AniBridge contributors
for maintaining the public mapping database.
