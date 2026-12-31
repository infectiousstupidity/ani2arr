<p align="center">
  <img src="src/assets/icon.png" alt="" width="76" height="76">
</p>

<h1 align="center">ani2arr</h1>

<p align="center">
  Add anime to Sonarr and Radarr or request it through Seerr directly from
  <strong>AniList</strong>, <strong>AniChart</strong> and <strong>MyAnimeList</strong>.
</p>

<p align="center">
  <a href="https://addons.mozilla.org/en-US/firefox/addon/ani2arr/"><img alt="Get for Firefox" src="https://img.shields.io/badge/Get_for_Firefox-6336BD?style=for-the-badge&amp;logo=firefoxbrowser&amp;logoColor=white"></a>
  <a href="https://chromewebstore.google.com/detail/ani2arr/eabpmdcepaidljblhlojckmkmnhdlfcc"><img alt="Get for Chrome" src="https://img.shields.io/badge/Get_for_Chrome-1559B4?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white"></a>
</p>

![AniList with green checks for titles in the library and blue plus signs for titles you can add](docs/images/browse-page.png)

For Sonarr and Radarr, a **green check** means the title is already in
your library. A **blue plus** lets you add it. Hover over the icon or focus it
with Tab to see what clicking will do.

## Getting started

Install the browser extension for Firefox 142+ or Chrome/Chromium using the
links above. You only need one service. If someone shares their Seerr server
with you, you can request anime without running Sonarr or Radarr.

1. Click the ani2arr toolbar icon and choose **Full**.
2. Choose a service and enter its final address, including any path such as
   `https://media.example/sonarr`. Redirects won’t work. Allow access when prompted.
3. Connect the service.
   - For **Sonarr or Radarr**, copy the API key from the service’s **Settings → General**.
     In ani2arr, paste the key, choose **Connect and save**, then set your
     quality profile, root folder and monitoring preferences.
   - For **Seerr**, sign in to Seerr in the same browser profile and choose
     **Check Seerr session** in ani2arr.

## Where to find the buttons

| Site | Where to look |
| --- | --- |
| [AniList](https://anilist.co/search/anime) | Below the cover on anime pages and on browse cards. Only here can you hide titles, select several or review an entire season. |
| [AniChart](https://anichart.net/) | Top left of each seasonal card. |
| [MyAnimeList](https://myanimelist.net/anime/season) | Below your list status on anime pages, on seasonal cards and in rankings and search results. |

| AniChart | MyAnimeList |
| :---: | :---: |
| [![AniChart seasonal cards with ani2arr buttons in the upper left](docs/images/anichart.png)](docs/images/anichart.png) | [![Trigun on MyAnimeList with the Sonarr menu open to Sonarr options and Change match](docs/images/myanimelist.png)](docs/images/myanimelist.png) |
| Look at the top left of each cover. | Open the arrow beside **Add to Sonarr**. |

## Add or request a title

Check the label before clicking. **Add to Sonarr** adds a series immediately
with your defaults. **Add to Sonarr…** opens the options first. The same
applies to movies in Radarr. To review before adding, click the arrow beside
the button and choose **Sonarr options…** or **Radarr options…**.

| Sonarr | Seerr |
| :---: | :---: |
| [![Kagurabachi matched to a Sonarr series](docs/images/modal-add.png)](docs/images/modal-add.png) | [![One Piece season checklist in Seerr](docs/images/modal-seerr-request.png)](docs/images/modal-seerr-request.png) |
| Check the match and quality profile. | Choose which TV seasons to request. |

Click **In Sonarr** or **In Radarr** to edit a library entry. Seerr lets
you request movies or TV seasons and check their status. ani2arr can’t
delete titles from your library. [Wrong match?](docs/usage.md#fix-a-match)

## Browse an entire season

On [AniList](https://anilist.co/search/anime), use the toolbar at the bottom.

- **Add season** reviews an entire release lineup, such as Spring 2027, for Sonarr and Radarr.
- **Select** lets you pick titles to review or [request through Seerr](docs/usage.md#request-through-seerr)
  using a verified Seerr 3.5.2 browser session.

[![AniList with Hirayasumi and Spirit Circle checked, hover actions open on Spirit Circle and Review 2 titles in the toolbar](docs/images/anilist-selection.png)](docs/images/anilist-selection.png)

*Hover over a cover for individual actions, or use the toolbar to review your selection.*

Filter the list and uncheck anything you don’t want before confirming.
Bulk additions skip existing library entries.

![AniList review with a movie to add, a series that needs a match and a series already in Sonarr](docs/images/bulk-review.png)

## Privacy

ani2arr stores settings and API keys in your browser. It sends each key only
to the service you configure. It uses AniList, Jikan and AniBridge to identify
anime. There are no ads, analytics or developer-operated servers.

[Privacy and permissions](PRIVACY.md)

## Help and support

[Using ani2arr and troubleshooting](docs/usage.md) ·
[Report a bug](https://github.com/infectiousstupidity/ani2arr/issues/new?template=bug_report.yml) ·
[Report a mapping issue](https://github.com/infectiousstupidity/ani2arr/issues/new?template=mapping_issue.yml) ·
[Request a feature](https://github.com/infectiousstupidity/ani2arr/issues/new?template=feature_request.yml)

[Report a security issue privately](SECURITY.md) ·
[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [GPL-3.0](LICENSE)

Thanks to [AniBridge](https://github.com/anibridge/anibridge-mappings) for maintaining the anime matching database.
