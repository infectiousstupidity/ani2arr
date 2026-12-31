# Using ani2arr

[Connect a service](../README.md#getting-started) · [Fix a match](#fix-a-match) · [Troubleshooting](#troubleshooting)

## Add, edit or request a title

On AniList and AniChart, hover over the button on a cover or press Tab to
focus it. The label tells you what will happen. On MyAnimeList, look below
your list status on an anime page or in the **Status** column on rankings.

| What you see | What to do |
| --- | --- |
| Blue plus (Sonarr/Radarr) | **Add to Sonarr** or **Add to Radarr** adds immediately. If the label ends in **…**, you’ll choose settings first. |
| Green check (Sonarr/Radarr) | Click to edit the existing library entry. |
| Sliders | Review the options before adding. On an anime page, use the arrow beside the button instead. |
| Wrench | Find or change a match. |
| Seerr status | Open it to see availability or request a movie or individual TV seasons. **Requested** does not mean **Available**. |

To change what appears, click the ani2arr icon and choose **Full → UI & Actions**.
Set each service’s browse buttons to **Always**, **On hover** or **Hidden**.
Under **Primary browse-card status**, choose **Arr** (Sonarr/Radarr) or
**Seerr** for titles both can handle. Anime pages have separate switches.

## Fix a match

**Sonarr or Radarr**

1. Choose **Find match…** if there’s no match. For a wrong match, open the
   arrow menu and choose **Change match…**. If the options are already open,
   choose **Change mapping**.
2. Search for the title, check the year and select the correct result.
3. Choose **Overwrite mapping**. To undo this later, return to the same
   screen and choose **Reset to automatic**.

[![Sonarr search results for Trigun with the 1998 series selected and its preview on the right](images/sonarr-match.png)](images/sonarr-match.png)

*Check the year and TVDB ID in the preview before changing the match.*

**Seerr**

Open **Find Seerr match…** or the current Seerr status. Choose
**Change Seerr target** if the search isn’t already open.
Selecting a movie **saves the match immediately**.
For TV, select the series, choose its TMDB seasons and click **Save TV target**.
Use **Clear manual target** to return to automatic matching.

Radarr and Seerr share the same movie match. Your choice takes priority
over [AniBridge](https://github.com/anibridge/anibridge-mappings) and
automatic search. Saving a match doesn’t add or request the title.

## Hide and select anime on AniList

On [Browse anime](https://anilist.co/search/anime), hover over or focus a card
and choose the crossed-out eye to hide it in this browser. **Undo hide**
reverses the change. Use **Show hidden → Restore** to bring a card back,
or search by title or ID in **UI & Actions → Hidden anime**. Hiding never
changes your AniList account or library.

Use the toolbar at the bottom of the page. **Add season** covers a release
quarter like Spring 2027. To monitor or request season 2 of a single show,
open that show’s Sonarr options or Seerr dialog instead.

| Action | What goes into review |
| --- | --- |
| **Select** | The titles you pick. Changing the search or leaving selection mode clears your selection. |
| **Select loaded** | Cards already loaded on the page. New results stay unselected. |
| **Add season** | All pages of the chosen season and year for Sonarr and Radarr, excluding hidden titles and titles AniList marks as adult. Retry if a page fails or repeats. |

Nothing is added until you confirm. Filter by format or season year using local
metadata. A title must match one value in each active filter. Missing values
are marked **Unverified** and excluded. **Clear filters** keeps manual exclusions.

### Add to Sonarr or Radarr

Choose **Select**, tick the titles you want, then click **Review** or
**Review library adds**. For a whole lineup, choose the season and year
and click **Add season** instead.

Review matches and monitoring settings. Several titles can map to one Sonarr
series, which may include episodes from hidden titles. Bulk adds never edit
existing entries or monitor Radarr collections. Only existing tags are supported.
Immediate searches are off unless you enable them for this run.

If your browser asks you to confirm one item at a time, choose
**Review remaining** after each addition.

### Request through Seerr

Choose **Select**, tick the titles you want, then click **Preview Seerr**.
This requires Seerr **3.5.2** exactly, a verified browser session and Seerr
browse buttons enabled. You can do this without Sonarr or Radarr. API keys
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

## Troubleshooting

### Missing buttons

1. Check [where buttons appear](../README.md#where-to-find-the-buttons).
   The selection toolbar only appears on AniList anime search pages.
2. Click the ani2arr icon. Check the service connection and make sure
   **Browse cards** or **Anime pages** is enabled for that service.
3. If **On hover** is selected, move the pointer over a cover. To keep
   buttons visible, choose **Always**.

### Can’t connect to a server

Enter the full address you see after the page loads, including any path such
as `https://media.example/sonarr`. ani2arr rejects redirects, including HTTP
to HTTPS. Allow access to the server when your browser asks. Access covers
the whole host, including other paths and, in Firefox, other ports.

### Seerr troubleshooting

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

## Manual installation

- **Firefox:** Install from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/ani2arr/).
  The GitHub Firefox ZIP is a build artifact, not an installer.
- **Chrome / Chromium:** Download the Chrome MV3 ZIP from
  [GitHub Releases](https://github.com/infectiousstupidity/ani2arr/releases),
  verify its SHA-256 checksum and extract it. In `chrome://extensions`,
  enable **Developer mode**, choose **Load unpacked** and select the extracted folder.
