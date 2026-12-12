import {
	useQuery,
	useQueryClient,
	type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { getAni2arrApi } from "@/rpc";
import type { BulkOperation, BulkResult, BulkSource } from "@/rpc/bulk";
import { usePublicOptions } from "./options";
import type { SeerrOperation, SeerrResult } from "@/rpc/seerr-preview";
import { parseTmdbId } from "@/providers/schemas";
import { getOrCreateSeerrRequestOrigin } from "./query-client";
import {
	bulkPreviewRoot,
	seerrPreviewRoot,
	invalidateAfterSeerrRequest,
} from "./invalidation";

function checkPreview<T extends { rows: Pick<BulkSource, "anilistId">[] }>(
	sources: BulkSource[],
	preview: T,
): T {
	const ids = new Set(preview.rows.map((row) => row.anilistId));
	if (
		preview.rows.length !== sources.length ||
		sources.some((source) => !ids.has(source.anilistId))
	) {
		throw new Error("Incomplete selection preview");
	}
	return preview;
}

export async function getBulkPreview(sources: BulkSource[]) {
	return checkPreview(sources, await getAni2arrApi().getBulkPreview(sources));
}

export function useSeerrPreview(
	sources: BulkSource[],
	hiddenIds: string | undefined,
) {
	const options = usePublicOptions();
	const client = useQueryClient();
	const pending = useRef<Promise<unknown> | null>(null);
	// Session cookies may have changed outside the extension. Discard even pending reads.
	useEffect(() => {
		function recheck() {
			void client.resetQueries({ queryKey: seerrPreviewRoot });
		}
		window.addEventListener("focus", recheck);
		globalThis.addEventListener("online", recheck);
		return () => {
			window.removeEventListener("focus", recheck);
			globalThis.removeEventListener("online", recheck);
		};
	}, [client]);
	return useReviewQuery(
		sources,
		hiddenIds,
		[...seerrPreviewRoot, options.data?.seerr],
		!options.isPending,
		async (context) => {
			// An issued RPC cannot be cancelled. Only the latest refresh should follow it.
			if (pending.current) {
				const { signal } = context;
				await pending.current.catch(() => {});
				signal.throwIfAborted();
			}
			const rpc = getAni2arrApi().getSeerrPreview(sources);
			pending.current = rpc;
			try {
				return checkPreview(sources, await rpc);
			} finally {
				pending.current = null;
			}
		},
	);
}
export function useBulkPreview(
	sources: BulkSource[],
	hiddenIds: string | undefined,
	enabled: boolean,
) {
	const options = usePublicOptions();
	return useReviewQuery(
		sources,
		hiddenIds,
		[...bulkPreviewRoot, options.data?.providers],
		enabled && !options.isPending,
		() => getBulkPreview(sources),
	);
}
function useReviewQuery<T>(
	sources: BulkSource[],
	hiddenIds: string | undefined,
	key: readonly unknown[],
	enabled: boolean,
	queryFn: (context: { signal: AbortSignal }) => Promise<T>,
) {
	const review = useId();
	const client = useQueryClient();
	const queryKey = [...key, review, sources, hiddenIds];
	const preview = useQuery({
		queryKey,
		meta: {
			bulkMappingIds: new Set([
				...sources.map((source) => source.anilistId),
				...(hiddenIds?.split(",").map(Number) ?? []),
			]),
		},
		queryFn,
		enabled: enabled && hiddenIds !== undefined && sources.length > 0,
		staleTime: Infinity,
		gcTime: 0,
		retry: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
		networkMode: "always",
	});
	// A revision can reset the cache before React disables the old button.
	function isCurrent() {
		const state = client.getQueryState(queryKey);
		return (
			state?.status === "success" &&
			!state.isInvalidated &&
			state.fetchStatus === "idle" &&
			state.data === preview.data
		);
	}
	return {
		data: preview.data,
		isError: preview.isError,
		isFetching: preview.isFetching,
		refetch: preview.refetch,
		isCurrent,
	};
}

export async function submitSeerrTarget(
	client: QueryClient,
	operation: SeerrOperation,
): Promise<SeerrResult> {
	try {
		const result = await getAni2arrApi().submitSeerrTarget(
			operation,
			getOrCreateSeerrRequestOrigin(client),
		);
		if (
			[
				"covered",
				"failed",
				"review",
				"uncertain",
				"pending",
				"approved",
			].includes(result.status)
		)
			return result;
	} catch {
		// A lost message can follow a successful POST. Never replay it.
	} finally {
		void invalidateAfterSeerrRequest(client, {
			mediaType: operation.mediaType,
			tmdbId: parseTmdbId(operation.tmdbId),
		});
	}
	return {
		status: "uncertain",
		message: "No reliable reply. Verify in Seerr before requesting again.",
		stop: true,
	};
}

// Dispatch immediately in the tab's loop. Never enqueue a paused or retryable mutation.
export async function addBulkTarget(
	operation: BulkOperation,
): Promise<BulkResult> {
	try {
		const result = await getAni2arrApi().addBulkTarget(operation);
		if (
			["added", "existing", "failed", "review", "uncertain"].includes(
				result.status,
			)
		)
			return result;
	} catch {
		// A missing response does not tell us whether the provider received the add.
	}
	return {
		status: "uncertain",
		message: "No reliable reply. Verify in the library before trying again.",
	};
}
