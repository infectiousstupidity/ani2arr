# ani2arr Privacy Policy

Last updated: December 31, 2026

## Summary

ani2arr does not collect, sell, or transmit user data to the developer.

The extension connects AniList, AniChart, and MyAnimeList pages to the user's
own self-hosted Sonarr, Radarr, and optional Seerr servers. To do that, it
stores configuration locally in the browser and sends limited request data to
external services that are necessary for the feature to work.

## What ani2arr stores locally

ani2arr stores the following data in the browser's local extension storage on the user's device:

- Sonarr and Radarr URLs entered by the user
- Sonarr and Radarr API keys entered by the user
- the configured Seerr URL and authentication mode
- an optional global Seerr API key when advanced API-key mode is used
- a minimal last-verified Seerr account summary: numeric account ID, display
  name, and optional avatar path
- Sonarr and Radarr default add settings selected by the user
- UI preferences, mapping overrides, and manual Seerr targets created by the
  user
- The AniList ID and a short last-known title for each anime the user hides
  in AniList search
- Cached AniList, MyAnimeList, and mapping metadata used to reduce repeated
  lookups

This data is not sent to the developer.

The hidden list stays in this browser. Hiding a title does not change any
AniList list or provider library. Clearing caches or changing connections
keeps hidden titles. Restore individual titles under **UI & Actions → Hidden
anime** or clear the list with **Advanced → Reset all settings**.

In Seerr session mode, the browser stores and manages the Seerr session cookie.
ani2arr does not collect or store Seerr, Plex, Jellyfin, or Emby passwords. It
also does not read, store, log, or return the Seerr session-cookie value.

## What ani2arr transmits

Sonarr, Radarr, and Seerr requests do not follow HTTP redirects. This prevents
the browser from resending provider requests and their credentials to a redirect
destination. Configure the final URL, including any reverse-proxy base path.

ani2arr may transmit data to the following destinations:

### 1. The user's configured Sonarr and Radarr servers

ani2arr sends requests to the exact Sonarr and Radarr URLs entered by the user in the extension settings. These requests are used to:

- test Sonarr and Radarr connections
- read quality profiles, root folders, tags, and library state
- search for series or movie matches
- add or update series in Sonarr or movies in Radarr

Requests to Sonarr or Radarr may include:

- the relevant Sonarr or Radarr API key entered by the user
- TVDB or TMDB IDs for the selected series or movie
- search terms based on AniList or MyAnimeList titles, years, synonyms, and
  mapping information
- Sonarr or Radarr add or update settings chosen by the user

Sonarr and Radarr can return library titles and status, root folders, quality
profiles, tags, and search results. ani2arr may show this information and
your saved add settings on AniList, AniChart, and MyAnimeList pages.

If the user configures a provider URL that starts with `http://`, the provider API key is sent over cleartext HTTP to that configured host. ani2arr supports HTTP for localhost and trusted LAN setups, but HTTPS is recommended for any provider exposed beyond a trusted local network.

### 2. The user's configured Seerr server

ani2arr sends requests to the exact Seerr URL entered by the user. These
requests are used to:

- verify the browser's existing Seerr login
- search for Seerr media and read request or availability status
- create a media request after an explicit user action

In the default session mode, ani2arr asks the browser to include applicable
cookies with background requests to the configured Seerr server. The browser
handles the cookie; its value does not enter ani2arr storage, logs, or RPC
payloads.

Before a session-authenticated media request, ani2arr verifies that the current
Seerr account ID matches the last account confirmed in extension settings. If
the account changed, ani2arr blocks the request until the user confirms the new
account.

Seerr requests may include:

- TMDB or TVDB media identifiers and selected seasons
- search terms derived from AniList or MyAnimeList titles
- the optional global Seerr API key when advanced API-key mode is used

The global Seerr API key is a privileged server credential. If a configured
Seerr URL starts with `http://`, that key is sent without transport encryption
to the configured host. HTTPS is recommended outside trusted localhost or LAN
setups.

Session mode depends on the browser making the configured Seerr login available
to extension background requests. Third-party-cookie blocking, Firefox
Containers, incognito separation, or other browser privacy settings may prevent
that.

If a CSRF-protected Seerr server rejects a request, ani2arr can ask for optional
browser cookie permission after the user clicks **Enable CSRF support**. With
that permission, ani2arr reads only the configured server's readable
`XSRF-TOKEN` cookie and sends it in Seerr's XSRF request header. It does not read
or expose the HTTP-only session cookie. If permission is denied, no cookie is
read and request creation remains unavailable while that Seerr server requires
CSRF validation. Advanced API-key mode does not bypass CSRF-protected writes.

### 3. AniList GraphQL

ani2arr sends AniList IDs and related query parameters to `https://graphql.anilist.co` to fetch media metadata used for matching and display. **Add season** sends the selected quarter and year to AniList and requests each page of results for that review. ani2arr does not save a season catalog.

### 4. The public Jikan API

For entries whose source is MyAnimeList, ani2arr sends MyAnimeList IDs to
`https://api.jikan.moe` to fetch public anime metadata, such as titles,
synonyms, media format, and related identifiers, used for matching and display.
Requests are rate-limited at one request per second, and responses are cached
locally on the user's device. ani2arr sends no user-entered settings,
credentials, or cookies to Jikan.

### 5. Public mapping files hosted on GitHub

ani2arr downloads the public [AniBridge mapping file](https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json)
to match AniList and MyAnimeList entries to TVDB and TMDB IDs locally.
GitHub may serve the download through `release-assets.githubusercontent.com`.

### 6. Covers, banners and posters

ani2arr may load artwork from AniList
(`s4.anilist.co`) or MyAnimeList (`cdn.myanimelist.net`). The **UI & Actions**
settings page also loads a sample cover from AniList. Seerr matches and search
results can load posters from TMDB (`image.tmdb.org`).

Your browser requests these images directly. The image host can see your IP
address and the image requested. ani2arr does not include your Sonarr, Radarr
or Seerr API keys in these requests.

## What ani2arr does not do

ani2arr does not:

- send data to a developer-owned backend
- include analytics, advertising, or tracking SDKs
- sell user data
- sync settings to a developer service

## Permissions

ani2arr declares optional HTTP and HTTPS host permissions because you choose
where to host your providers. These declarations do not grant access to every
site. The extension requests the configured scheme and host at runtime. Host
permissions cannot isolate subfolders, and Firefox cannot isolate ports.
Provider requests still use the exact URL you configured.

When the user changes or clears a configured provider URL, ani2arr attempts to remove the previous host permission.

## User control

Users can control data use by:

- choosing whether to configure Sonarr, Radarr, or Seerr at all
- changing or removing the saved Sonarr or Radarr URL and API key
- disconnecting Seerr or switching between browser-session and advanced
  API-key mode
- disconnecting Sonarr or Radarr from the extension
- removing the extension and its stored local data through the browser

## Contact

Questions about this policy can be directed to the contact address used for the extension listing and repository.
