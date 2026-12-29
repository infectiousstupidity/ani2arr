/** Sonarr media-action workflow shared by AniList browse overlays and anime-page buttons. */
// src/features/media-action/use-sonarr-media-action.ts

import { getProviderRouteSlug } from "@/providers/provider-route-slug";
import { parseTvdbIdOrNull } from "@/providers/schemas";
import type { SonarrFormState } from "@/providers/sonarr/form-state";
import { useAddSeries, useSeriesStatus } from "@/queries/sonarr";
import {
	buildMediaActionStatusQuery,
	type MediaAction,
	type MediaActionInputBase,
	useMediaAction,
} from "./use-media-action";

type SonarrMediaActionInput = MediaActionInputBase<SonarrFormState>;
export type SonarrMediaAction = MediaAction;

export function useSonarrMediaAction(
	input: SonarrMediaActionInput,
): SonarrMediaAction {
	const statusQuery = buildMediaActionStatusQuery(input);
	const seriesStatus = useSeriesStatus(
		statusQuery.payload,
		statusQuery.options,
	);
	const addSeries = useAddSeries();
	const { mapping, connectionRevision } = seriesStatus.data ?? {};
	const tvdbId = parseTvdbIdOrNull(
		mapping?.kind === "mapped" ? mapping.providerId : undefined,
	);

	return useMediaAction({
		...input,
		provider: "sonarr",
		statusQuery: seriesStatus,
		addStatus:
			addSeries.variables?.tvdbId === tvdbId &&
			addSeries.variables.connectionRevision === connectionRevision
				? addSeries.status
				: "idle",
		hasProviderId: tvdbId !== null,
		providerRouteSlug: getProviderRouteSlug(
			"sonarr",
			seriesStatus.data?.series ?? null,
		),
		runQuickAdd: () => {
			if (tvdbId !== null && connectionRevision && input.defaultForm) {
				addSeries.mutate({
					source: input.source,
					tvdbId,
					connectionRevision,
					form: input.defaultForm,
				});
			}
		},
	});
}
