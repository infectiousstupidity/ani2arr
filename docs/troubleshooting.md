# Using ani2arr

## Connecting your server

Enter the full address you see after the page loads, including any path such
as `https://media.example/sonarr`. ani2arr rejects redirects, including HTTP
to HTTPS. Allow access to the server when your browser asks. Access covers
the whole host, including other paths and, in Firefox, other ports.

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

## Fix a match

If ani2arr can’t identify a title, choose **Find match…**. If the match is
wrong, open the menu beside the button and choose **Change match…**.
Select the correct series or movie.

Your choice takes priority over automatic matches. Radarr and Seerr share
the same movie match. Clear your choice to return to automatic lookup,
which checks [AniBridge](https://github.com/anibridge/anibridge-mappings) first.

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

Keep the tab open. **Stop remaining** can’t undo anything already sent.
If the run pauses, review the remaining titles. Check uncertain results in
the destination service before retrying. Closing the tab discards the report.
Requests won’t resume automatically.

## Manual installation

- **Firefox:** Install from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ani2arr/).
  The GitHub Firefox ZIP is a build artifact, not an installer.
- **Chrome / Chromium:** Download the Chrome MV3 ZIP from
  [GitHub Releases](https://github.com/infectiousstupidity/ani2arr/releases),
  verify its SHA-256 checksum and extract it. In `chrome://extensions`,
  enable **Developer mode**, choose **Load unpacked** and select the extracted folder.
