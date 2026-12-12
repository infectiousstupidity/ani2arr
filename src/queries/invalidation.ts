/** Direct React Query invalidation helpers for mapping and provider cache events. */
// src/queries/invalidation.ts

import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { AniListId } from "@/anilist/types";
import {
	sourceIdentityKey,
	type SourceIdentity,
} from "@/mapping/source-identity";
import type { TmdbId } from "@/providers/schemas";
import type { SeerrMediaType } from "@/providers/seerr/types";
import { PROVIDERS, type Provider } from "@/providers/types";
import { queryKeys } from "@/queries/query-keys";

export const seerrPreviewRoot = [...queryKeys.seerrRoot(), "bulk"] as const;
export const bulkPreviewRoot = [...queryKeys.mappingRoot(), "bulk"] as const;

function invalidateSupersededReads(
	queryClient: QueryClient,
	queryKey: QueryKey,
): Promise<void> {
	// Invalidation alone can reuse a pending first fetch. Cancel synchronously
	// before starting the refetch, including for queries without observers.
	void queryClient.cancelQueries({ queryKey });
	return queryClient.invalidateQueries({ queryKey });
}

export function invalidateAfterMappingsRevision(
	queryClient: QueryClient,
	anilistIds: readonly AniListId[] | null = null,
): void {
	if (anilistIds !== null) {
		invalidateAfterScopedMappingsRevision(queryClient, anilistIds);
		return;
	}
	invalidateSupersededReads(queryClient, queryKeys.mappingRoot());
	invalidateSupersededReads(queryClient, queryKeys.seerrTargetsRoot());
	invalidateSupersededReads(queryClient, seerrPreviewRoot);
	invalidateSupersededReads(
		queryClient,
		queryKeys.seerrLinkedAniListEntriesRoot(),
	);
	for (const provider of PROVIDERS) {
		invalidateSupersededReads(
			queryClient,
			queryKeys.providerMediaStatusRoot(provider),
		);
		invalidateSupersededReads(
			queryClient,
			queryKeys.providerLookupRoot(provider),
		);
	}
}

/**
 * Automatic results changed only these AniList entries. Refetch queries for
 * them, plus anything keyed by another source (MAL cards) since this context
 * cannot tell which AniList entry those belong to.
 */
function invalidateAfterScopedMappingsRevision(
	queryClient: QueryClient,
	anilistIds: readonly AniListId[],
): void {
	// A hidden installment outside the selection can change a shared target.
	for (const queryKey of [bulkPreviewRoot, seerrPreviewRoot])
		void queryClient.resetQueries({
			queryKey,
			predicate: ({ meta }) => {
				const ids = meta?.bulkMappingIds;
				return ids instanceof Set && anilistIds.some((id) => ids.has(id));
			},
		});
	const changedKeys = new Set(
		anilistIds.map((id) => sourceIdentityKey({ source: "anilist", id })),
	);
	const isAffectedSourceKey = (value: unknown): boolean =>
		typeof value === "string" &&
		(changedKeys.has(value) || !value.startsWith("anilist:"));
	const sourceKeyAt =
		(index: number) =>
		({ queryKey }: { queryKey: QueryKey }): boolean =>
			isAffectedSourceKey(queryKey[index]);

	for (const id of anilistIds) {
		queryClient.invalidateQueries({ queryKey: queryKeys.mappingIdentity(id) });
	}
	queryClient.invalidateQueries({ queryKey: queryKeys.mappings() });
	// Inspections can include other titles linked to the same Arr target.
	invalidateSupersededReads(queryClient, queryKeys.mappingInspectionRoot());
	queryClient.invalidateQueries({
		queryKey: queryKeys.seerrTargetsRoot(),
		predicate: ({ queryKey }) => {
			const request = queryKey[4] as { source?: SourceIdentity } | undefined;
			return (
				request?.source !== undefined &&
				isAffectedSourceKey(sourceIdentityKey(request.source))
			);
		},
	});
	invalidateSupersededReads(
		queryClient,
		queryKeys.seerrLinkedAniListEntriesRoot(),
	);
	for (const provider of PROVIDERS) {
		queryClient.invalidateQueries({
			queryKey: queryKeys.providerMediaStatusRoot(provider),
			predicate: sourceKeyAt(4),
		});
		queryClient.invalidateQueries({
			queryKey: queryKeys.providerLookupRoot(provider),
		});
	}
}

export function invalidateAfterProviderLibraryChange(
	queryClient: QueryClient,
	provider: Provider,
): void {
	queryClient.invalidateQueries({
		queryKey: queryKeys.providerMediaStatusRoot(provider),
	});
	queryClient.invalidateQueries({
		queryKey: queryKeys.providerLookupRoot(provider),
	});
	queryClient.invalidateQueries({ queryKey: queryKeys.mappings() });
}

export function invalidateAfterSeerrRequest(
	queryClient: QueryClient,
	input: { mediaType: SeerrMediaType; tmdbId: TmdbId },
): Promise<unknown> {
	// Any request can change the account quota, including unrelated titles.
	void queryClient.resetQueries({ queryKey: seerrPreviewRoot });
	return Promise.all([
		invalidateSupersededReads(
			queryClient,
			queryKeys.seerrMediaStatusItem(input.mediaType, input.tmdbId),
		),
		invalidateSupersededReads(queryClient, queryKeys.seerrMediaDetails(input)),
	]);
}

export function invalidateAfterProviderMediaChange(
	queryClient: QueryClient,
	input: { provider: Provider; source: SourceIdentity },
): void {
	queryClient.invalidateQueries({
		queryKey: queryKeys.providerMediaStatusItem(input.provider, input.source),
	});
	queryClient.invalidateQueries({
		queryKey: queryKeys.mappingInspectionItem(input.provider, input.source),
	});
}

export function resetAfterProviderConnectionChange(
	queryClient: QueryClient,
	provider: Provider | "seerr",
): void {
	// Reset both discards previous data (including inactive queries) and refetches
	// active observers. Invalidation alone retains old data and may reuse pending work.
	if (provider === "seerr") {
		void queryClient.resetQueries({ queryKey: queryKeys.seerrRoot() });
		return;
	}
	void queryClient.resetQueries({ queryKey: bulkPreviewRoot });
	void queryClient.resetQueries({ queryKey: queryKeys.providerRoot(provider) });
	void queryClient.resetQueries({
		queryKey: [...queryKeys.mappingInspectionRoot(), provider],
	});
	void queryClient.resetQueries({ queryKey: queryKeys.mappings() });
}

export function resetAfterExtensionReset(
	queryClient: QueryClient,
): Promise<void> {
	// resetQueries cancels pending fetches, discards cached results and refetches
	// only active observers, including when the cancelled fetch was their first.
	return queryClient.resetQueries({ queryKey: queryKeys.all });
}
