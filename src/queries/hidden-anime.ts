import { useEffect, useEffectEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AniListId } from "@/anilist/types";
import { getAni2arrApi } from "@/rpc";
import { getHiddenAnime, watchHiddenAnime } from "@/settings/hidden-anime";
import { queryKeys } from "./query-keys";

const queryKey = [...queryKeys.all, "options", "hiddenAnime"] as const;

export function useHiddenAnime() {
	const client = useQueryClient();
	useEffect(
		() =>
			watchHiddenAnime(() => {
				// Invalidation alone can reuse a stale first read.
				void client.cancelQueries({ queryKey });
				void client.invalidateQueries({ queryKey });
			}),
		[client],
	);

	return useQuery({
		queryKey,
		queryFn: getHiddenAnime,
		gcTime: 0,
		staleTime: 0,
		networkMode: "always",
		retry: false,
	});
}

// A hide and restore can both arrive before the next query snapshot.
export function useOnHide(onHide: (id: AniListId) => void): void {
	const notify = useEffectEvent(onHide);
	useEffect(
		() =>
			watchHiddenAnime((newlyHidden) => {
				if (!newlyHidden) return;
				for (const id of newlyHidden) notify(id);
			}),
		[],
	);
}

export function useSetAnimeHidden() {
	return useMutation({
		mutationFn: (input: { anilistId: AniListId; title: string | null }) =>
			getAni2arrApi().setAnimeHidden(input),
		networkMode: "always",
		retry: false,
	});
}
