/** Provider resolution helper for browse-card overlay targets. */
// src/content/browse/browse-card-provider.ts

import type { AniListMediaHint } from "@/anilist/types";
import {
	resolveAnimeTargetRoute,
	resolveRouteForAnimeFormat,
	type AnimeTargetRoute,
} from "@/rpc/target-provider";
import type { MappingIdentity } from "@/rpc/types";
import type { PublicOptions } from "@/settings/types";
import type { HostMediaTarget } from "./types";

export function providerOverlaysEnabled(
	publicOptions: PublicOptions | undefined,
) {
	return (
		(publicOptions?.ui.browseCards.sonarr.enabled ?? true) ||
		(publicOptions?.ui.browseCards.radarr.enabled ?? true) ||
		(publicOptions?.ui.browseCards.seerr.enabled ?? true)
	);
}

export function resolveBrowseCardRoute(input: {
	parsed: HostMediaTarget;
	metadata: AniListMediaHint | null;
	mappedIdentities: readonly MappingIdentity[];
}): AnimeTargetRoute | null {
	if (input.parsed.anilistId === undefined) {
		return resolveRouteForAnimeFormat(
			input.parsed.format ?? input.metadata?.format ?? null,
		);
	}

	return resolveAnimeTargetRoute({
		anilistId: input.parsed.anilistId,
		format: input.parsed.format ?? input.metadata?.format ?? null,
		mappedIdentities: input.mappedIdentities,
	});
}
