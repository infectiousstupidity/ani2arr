import browseLightDomStyles from "./style.css?inline";
import cardOverlayStyles from "@/features/media-overlay/card-overlay.light-dom.css?inline";
import { createBrowseEntrypointShell } from "@/content/browse/create-browse-entrypoint";
import { providerOverlaysEnabled } from "@/content/browse/browse-card-provider";
import { anilistBrowseAdapter, animeSearchContext } from "./adapter";
import { AniListOverlays } from "./search";

export const main = createBrowseEntrypointShell({
	adapter: anilistBrowseAdapter,
	Overlays: AniListOverlays,
	uiName: "a2a-browse-root",
	lightDomStylesText: `${browseLightDomStyles}\n${cardOverlayStyles}`,
	isEligible: ({ url, publicOptions }) => {
		const route = new URL(url);
		if (route.hostname !== "anilist.co") return false;
		if (animeSearchContext(route)) return true;
		return (
			(route.pathname === "/" || route.pathname === "/home") &&
			providerOverlaysEnabled(publicOptions)
		);
	},
});
