# Changelog

All notable user-facing changes to ani2arr are documented in this file.

## v2.2.1 - Season filters, keyboard navigation and settings fixes

Released: 2026-12-27

### Highlights

- Restored the sans-serif font on injected buttons and form fields.
- Tab and Shift+Tab now show keyboard focus without adding rings to mouse
  clicks. Media dialogs keep focus inside and return it when closed.
- **Add season** keeps the year reported by AniList, so filtering no longer
  excludes titles because local metadata is missing or outdated.
- AniList browsing reuses unchanged cards when titles change or more results load.
- Connection forms wait for saved settings before you can type. If settings
  fail to load, you can retry from the popup or options page.

## v2.2.0 - MyAnimeList support, bulk actions and seasonal discovery

Released: 2026-12-26

### Highlights

Use Sonarr, Radarr and Seerr on MyAnimeList anime pages and listings. On
AniList, you can now hide titles, review a selection or an entire season,
and send multiple additions or requests in one go.

Before upgrading, check your provider URLs. ani2arr no longer follows
redirects. Use the final Sonarr, Radarr or Seerr URL, including any proxy
path. If a movie has different Radarr and Seerr overrides,
the automatic migration keeps only the Radarr choice. Note any Seerr choices
you want to keep before updating.

Firefox may ask for access to Jikan for MyAnimeList lookups. Cookie access
is optional and only needed for Seerr servers that require CSRF protection.

### Added

- Hide titles on AniList anime search and browse pages without changing your
  AniList account or library. Undo a hide, reveal hidden titles temporarily,
  or restore them by title or ID under **UI & Actions**. (#191)
- Select individual titles or all loaded results on AniList. Loading another
  page does not select the new cards. (#195)
- Review selected titles before adding them to Sonarr and Radarr. Check matches,
  exclude titles and see how many distinct entries will be created. Existing
  entries are skipped, not edited. Stop remaining additions or review failures
  separately. (#192)
- Choose **Add season** to review a full AniList release quarter for Sonarr
  and Radarr without scrolling through every result. (#192)
- Filter the review by format and season year. (#194)
- Review and send Seerr movie and TV requests from AniList. Shared seasons
  count once. Check the requester, quota and missing seasons before sending,
  then see request IDs, approval status and interruptions. (#193)
- Added MyAnimeList support: ani2arr actions on MyAnimeList anime pages and on
  MyAnimeList seasonal, ranking, and search listings.
- Added MyAnimeList metadata lookups through the public Jikan API, cached
  locally and rate-limited to one request per second.
- Added MyAnimeList source rows from the public AniBridge mapping files. For an
  entry whose source is MyAnimeList, the direct MyAnimeList mapping takes
  precedence.

### Changed

- To avoid forwarding credentials, provider requests reject redirects, even
  on the same host or from HTTP to HTTPS. If a connection stops working, use
  the final address, such as `https://media.example/sonarr`. (#153)

- Mapping and settings storage now key entries by source identity (AniList or
  MyAnimeList) instead of AniList IDs only. Existing v2.1 data migrates on the
  first run after the update.
- Consolidated manual movie mappings: when v2.1.0 stored different Radarr and
  Seerr movie overrides for one title, only the Radarr override is kept.
- Flattened the mapping lists and normalized media format and routing handling.
- Kept released Seerr TV seasons that were previously dropped.
- Seerr now preselects no seasons for a TV title when no season mapping exists,
  so the season is chosen explicitly; mapped seasons still preselect.
- Skipped unchanged storage writes and decoded only the upstream mapping records
  that were requested.
- Updated dependencies to pass the security audit, and updated the build
  toolchain (Node.js and pnpm).
- MyAnimeList metadata lookups require `https://api.jikan.moe/*`. The extension
  still runs on AniList and AniChart, but no longer requests separate background
  host access to those pages. Optional cookie access is requested only when
  you choose **Enable CSRF support** after a Seerr rejection.

### Notes

- **Select loaded** is not an entire season or a complete search. Bulk Seerr
  requests require a verified browser session on Seerr 3.5.2. API keys remain
  available for individual requests.
- Bulk adds use existing tags only. Immediate searches are off unless selected
  for this run. Radarr does not monitor collections. Sonarr monitoring applies
  to the series, which may include episodes from hidden installments.
- Keep the tab open. Stopping cannot undo an addition already sent. Verify
  uncertain results in the library before trying again. Browsers without the
  Navigation API require a separate confirmation for each addition.

## v2.1.0 - Seerr support added

Released: 2026-06-16

### Added

- Added Seerr as an optional request provider.
- Added Seerr request actions on AniList and AniChart.
- Added Seerr status checks for requested, processing, partially available, available, and unavailable media.
- Added Seerr target selection for cases where ani2arr needs a manual TMDB or season target.
- Added Seerr configuration in the options page.
- Added UI options for choosing whether Arr or Seerr is the primary browse-card action.

### Changed

- Updated browse overlays so Sonarr/Radarr and Seerr actions can be used side by side.
- Improved handling of Seerr TV seasons.
- Ignored Seerr seasons with zero episodes.
- Updated README and project metadata for Sonarr, Radarr, and Seerr support.

### Notes

- Sonarr and Radarr still work as before.
- Seerr is optional and only needs to be configured if you want request-based actions.

## v2.0.0 - Radarr support added

Released: 2026-06-06

### Added

- Added Radarr support.
- Added movie handling for AniList entries that should be routed to Radarr.
- Added support for Sonarr and Radarr actions in the same extension workflow.
- Added or improved request management features related to provider actions.

### Changed

- Updated the README for Sonarr and Radarr support.
- Updated project links to open in a new tab where relevant.
- Updated dependency versions through Dependabot.

### Notes

- This version expanded ani2arr from a Sonarr-only extension to a Sonarr and Radarr extension.
- Seerr support was added later in v2.1.0.

## v1.0.1 - First GitHub release

Released: 2026-03-10

### Added

- Added the first GitHub release for ani2arr.
- Added one-click Sonarr integration for AniList and AniChart.
- Added Sonarr actions on AniList anime detail pages.
- Added Sonarr actions on AniList browse/search pages.
- Added Sonarr actions on AniChart browse pages.
- Added AniList to TVDB mapping flow.
- Added mapping caching, throttling, and retry handling.
- Added options UI for Sonarr connection settings.
- Added options UI for Sonarr credentials.
- Added options UI for default Sonarr add settings.
- Added Firefox XPI release asset.

### Notes

- This release was approved for Firefox AMO.
- This version only supported Sonarr.
- Radarr support was added later in v2.0.0.
- Seerr support was added later in v2.1.0.
