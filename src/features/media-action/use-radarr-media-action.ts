/** Radarr media-action workflow shared by AniList browse overlays and anime-page buttons. */
// src/features/media-action/use-radarr-media-action.ts

import { getProviderRouteSlug } from "@/providers/provider-route-slug";
import type { RadarrFormState } from "@/providers/radarr/form-state";
import { parseTmdbIdOrNull } from "@/providers/schemas";
import { useAddMovie, useMovieStatus } from "@/queries/radarr";
import {
	buildMediaActionStatusQuery,
	type MediaAction,
	type MediaActionInputBase,
	useMediaAction,
} from "./use-media-action";

type RadarrMediaActionInput = MediaActionInputBase<RadarrFormState>;
export type RadarrMediaAction = MediaAction;

export function useRadarrMediaAction(
	input: RadarrMediaActionInput,
): RadarrMediaAction {
	const statusQuery = buildMediaActionStatusQuery(input);
	const movieStatus = useMovieStatus(statusQuery.payload, statusQuery.options);
	const addMovie = useAddMovie();
	const { mapping, connectionRevision } = movieStatus.data ?? {};
	const tmdbId = parseTmdbIdOrNull(
		mapping?.kind === "mapped" ? mapping.providerId : undefined,
	);

	return useMediaAction({
		...input,
		provider: "radarr",
		statusQuery: movieStatus,
		addStatus:
			addMovie.variables?.tmdbId === tmdbId &&
			addMovie.variables.connectionRevision === connectionRevision
				? addMovie.status
				: "idle",
		hasProviderId: tmdbId !== null,
		providerRouteSlug: getProviderRouteSlug(
			"radarr",
			movieStatus.data?.movie ?? null,
		),
		runQuickAdd: () => {
			if (tmdbId !== null && connectionRevision && input.defaultForm) {
				addMovie.mutate({
					source: input.source,
					tmdbId,
					connectionRevision,
					form: input.defaultForm,
				});
			}
		},
	});
}
