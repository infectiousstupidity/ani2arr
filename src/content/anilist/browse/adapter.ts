import { parseAnimeFormatLabel } from "@/shared/types/anime-format";
/** AniList browse surface adapter for card parsing and portal placement. */
// src/content/anilist/browse/adapter.ts

import { parseAniListIdOrNull } from "@/anilist/types";
import type { BrowseAdapter, HostMediaTarget } from "@/content/browse/types";

export function animeSearchContext(url: URL) {
	return /^\/search\/anime(?:\/|$)/.test(url.pathname)
		? url.pathname + url.search
		: null;
}

const CARD_SELECTOR = ".media-card";
const COVER_SELECTOR = "a.cover";
const TITLE_SELECTOR = "a.title";
const parseAniListCard = (card: Element): HostMediaTarget | null => {
	const cover = card.querySelector<HTMLAnchorElement>(COVER_SELECTOR);
	if (!cover) return null;

	const title = card
		.querySelector<HTMLAnchorElement>(TITLE_SELECTOR)
		?.textContent?.replaceAll(/\s+/g, " ")
		.trim();
	if (!title) return null;

	const href = cover.getAttribute("href") ?? "";
	const idMatch = href.match(/^\/anime\/(\d+)(?:\/|$)/);

	const anilistId = parseAniListIdOrNull(
		idMatch ? Number(idMatch[1]) : Number.NaN,
	);
	if (!anilistId) return null;

	const format = parseAnimeFormatLabel(
		card.querySelector<HTMLSpanElement>(".hover-data .info span")?.textContent,
	);

	return {
		source: { source: "anilist", id: anilistId },
		anilistId,
		title,
		format,
		mountTarget: cover,
		resultGrid: card.closest(".search .results"),
		layoutItem:
			card.parentElement?.matches(".media-card-wrap") &&
			card.parentElement.childElementCount === 1
				? card.parentElement
				: card,
	};
};

export const anilistBrowseAdapter: BrowseAdapter = {
	cardSelector: CARD_SELECTOR,
	independentCards: true,
	parseCard: parseAniListCard,
	getObserverRoot: () => document.body ?? document.documentElement,
	getScanRoot: () => document.querySelector(".page-content") ?? document.body,
	anchorCorner: "bottom-left",
	stackDirection: "up",
};
