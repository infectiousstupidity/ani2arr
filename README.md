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

ani2arr is a browser extension that matches the anime you’re browsing to a
series or movie. It checks your connected services and shows you what’s
already in your library and what’s been requested.

## What you can do

| Service | Actions |
| --- | --- |
| **Sonarr** | Add series, choose which seasons to monitor and edit existing entries. |
| **Radarr** | Add movies, choose a quality profile and edit existing entries. |
| **Seerr** | Request movies or individual TV seasons and check their request status. |

You need access to at least one of these services. If someone shares their
Seerr server with you, you can use it without setting up Sonarr or Radarr.

<p align="center">
  <a href="docs/images/modal-add.png"><img src="docs/images/modal-add.png" width="48%" alt="Review the match for Kagurabachi and choose a Sonarr quality profile and series type"></a>
  <a href="docs/images/modal-seerr-request.png"><img src="docs/images/modal-seerr-request.png" width="48%" alt="Choose which One Piece seasons to request through Seerr on MyAnimeList"></a>
</p>

With saved defaults, **Add to Sonarr** and **Add to Radarr** work in one
click. To review your settings first, open the menu beside the button.
You can [correct a match](docs/troubleshooting.md#fix-a-match) if ani2arr
picks the wrong title.

## Browse an entire season

On [AniList](https://anilist.co/search/anime), you can hide titles you’re
not interested in, select several anime or choose **Add season** to review
a season’s lineup, such as Spring 2027.

Filter the list, check the matches and remove anything you don’t want before
confirming. Sonarr and Radarr skip existing entries. To request several
titles together, [use a signed-in Seerr 3.5.2 session](docs/troubleshooting.md#request-through-seerr).

![AniList season review showing a movie to add, a series that needs a match and a series already in Sonarr](docs/images/bulk-review.png)

## Getting started

1. Install ani2arr for Firefox 142+ or Chrome/Chromium 120+ using the links above.
2. Open the extension settings and enter the full address of each service you use.
3. Connect your service.
   - For **Sonarr or Radarr**, enter your API key and choose a quality profile, root folder and monitoring preferences.
   - For **Seerr**, sign in to Seerr in the same browser profile and select **Check Seerr session**.
4. Open an anime on [AniList](https://anilist.co/search/anime), [AniChart](https://anichart.net/) or [MyAnimeList](https://myanimelist.net/anime/season).

For a guided tryout, open **Quick settings → Take the tour** on a supported page.
Open a title’s options or request dialog during the tour for tips on that screen.
Press **Escape** to stop. You can replay the tour from settings.

<details>
<summary>See the tour on MyAnimeList</summary>

<img src="docs/images/tour-quality.webp" width="360" alt="A tour tip pointing to the quality profile in Radarr options">
<img src="docs/images/tour-seasons.webp" width="360" alt="A tour tip pointing to a season checkbox in Seerr">

</details>

Your existing services handle requests and downloads. There’s no extra server
to install. ani2arr can’t delete titles from your library.

## Privacy

ani2arr stores settings and API keys in your browser. It sends each key only
to the service you configure. It uses AniList, Jikan and AniBridge to identify
anime. There are no ads, analytics or developer-operated servers.

[Privacy and permissions](PRIVACY.md)

## Help and support

[Using ani2arr and troubleshooting](docs/troubleshooting.md) ·
[Report a bug](https://github.com/infectiousstupidity/ani2arr/issues/new?template=bug_report.yml) ·
[Report a mapping issue](https://github.com/infectiousstupidity/ani2arr/issues/new?template=mapping_issue.yml) ·
[Request a feature](https://github.com/infectiousstupidity/ani2arr/issues/new?template=feature_request.yml)

[Report a security issue privately](SECURITY.md) ·
[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [GPL-3.0](LICENSE)

Thanks to [AniBridge](https://github.com/anibridge/anibridge-mappings) for maintaining the anime matching database.
