/** React Query hooks for AniList media and metadata RPC reads. */
// src/queries/anilist.ts

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import type { AniListId, AniListMedia, AniListSeason } from "@/anilist/types";
import { getAni2arrApi } from "@/rpc";
import { ErrorCode, type ExtensionError } from "@/shared/errors/error.types";
import type { GetAniListMetadataOutput } from "@/rpc/types";
import { queryKeys, normalizeMetadataIds } from "./query-keys";

export const useAniListMedia = (
	anilistId: AniListId | undefined,
	opts?: { enabled?: boolean },
) => {
	return useQuery<AniListMedia | null, ExtensionError>({
		queryKey: anilistId
			? queryKeys.aniListMedia(anilistId)
			: queryKeys.aniListMediaPlaceholder(),
		queryFn: async () => {
			if (!anilistId) return null;
			const api = getAni2arrApi();
			const media = await api.fetchAniListMedia(anilistId);
			return media ?? null;
		},
		enabled: (opts?.enabled ?? true) && Boolean(anilistId),
		staleTime: 14 * 24 * 60 * 60 * 1000,
		// The background already retries AniList. Allow one lost RPC reply.
		retry: (failures, error) =>
			failures === 0 && error.code === ErrorCode.UNKNOWN_ERROR,
		refetchOnWindowFocus: false,
		refetchOnMount: true,
	});
};

export const useAniListMetadataBatch = (
	ids: readonly AniListId[],
	options?: { enabled?: boolean },
) => {
	const normalizedIds = normalizeMetadataIds(ids);
	return useQuery<GetAniListMetadataOutput, ExtensionError>({
		queryKey: queryKeys.aniListMetadata(normalizedIds),
		queryFn: async () => {
			const api = getAni2arrApi();
			return api.getAniListMetadata({
				ids: normalizedIds,
			});
		},
		enabled: (options?.enabled ?? true) && normalizedIds.length > 0,
		// Keep metadata for already-rendered cards while a grown ID list loads.
		placeholderData: keepPreviousData,
		networkMode: "always",
		staleTime: 12 * 60 * 60 * 1000,
		gcTime: 24 * 60 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
};

// Only a user action fetches a season. Nothing is cached or retried.
export function useAniListSeason() {
	return useMutation({
		mutationFn: (input: { season: AniListSeason; year: number }) =>
			getAni2arrApi().fetchAniListSeason(input.season, input.year),
		networkMode: "always",
		gcTime: 0,
		retry: false,
	});
}
