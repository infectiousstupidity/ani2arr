# Post-merge decisions

- Mapping precedence is manual, then upstream (AniBridge), then automatic,
  independently for each value. Manual wins; clear it to return to AniBridge.
  The proposed gap-fill/override model was rejected.
- Seerr uses TMDB season numbering. Do not preselect seasons without TMDB
  season evidence; TVDB seasons are not a substitute.
- Radarr and Seerr share one `tmdbMovie` mapping.
- Upstream and automatic stores are caches: they do not decode legacy data and
  discard malformed records. Only the manual store migrates legacy data.
- Keep the settings public/private split, but do not treat it as a security
  boundary: content scripts can read extension local storage.
- Share Sonarr/Radarr code through plain values where behavior is identical;
  keep their library caches and RPC handlers separate intentionally.
- **Add season** uses AniList’s [advanced browse query](https://docs.anilist.co/guide/graphql/queries/media#advanced-browse-page)
  for one user-selected quarter. Keep this an interactive search, not a
  scheduled import or stored catalog: the [API terms](https://docs.anilist.co/guide/terms-of-use)
  prohibit mass collection. Follow [pagination](https://docs.anilist.co/guide/graphql/pagination)
  via `hasNextPage`, not the unreliable totals.
- Anti-churn: optimize for the smallest understandable resulting codebase.
  Every change must provide a concrete benefit and avoid unnecessary code,
  abstractions, dependencies and tests. Net line growth is acceptable when
  justified by required behavior, correctness, security, readability or
  demonstrated performance improvements. Never remove useful safeguards or
  tests, compress readable code, or introduce unrelated cleanup to satisfy a
  size target. Keep documentation consolidated.

For current mapping behavior and boundaries, see [the mapping README](../src/mapping/README.md),
which is the mapping source of truth.
