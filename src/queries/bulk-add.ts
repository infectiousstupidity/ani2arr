import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { getAni2arrApi } from "@/rpc";
import type { BulkOperation, BulkResult, BulkSource } from "@/rpc/bulk";
import { usePublicOptions } from "./options";
import { bulkPreviewRoot } from "./invalidation";

export async function getBulkPreview(sources: BulkSource[]) {
	const preview = await getAni2arrApi().getBulkPreview(sources);
	const ids = new Set(preview.rows.map((row) => row.anilistId));
	if (
		preview.rows.length !== sources.length ||
		sources.some((source) => !ids.has(source.anilistId))
	) {
		throw new Error("Incomplete library preview");
	}
	return preview;
}

export function useBulkPreview(
	sources: BulkSource[],
	hiddenIds: string | undefined,
	enabled: boolean,
) {
	const review = useId();
	const options = usePublicOptions();
	const client = useQueryClient();
	const queryKey = [
		...bulkPreviewRoot,
		review,
		sources,
		hiddenIds,
		options.data?.providers,
	];
	const preview = useQuery({
		queryKey,
		meta: {
			bulkMappingIds: new Set([
				...sources.map((source) => source.anilistId),
				...(hiddenIds?.split(",").map(Number) ?? []),
			]),
		},
		queryFn: () => getBulkPreview(sources),
		enabled:
			enabled &&
			hiddenIds !== undefined &&
			sources.length > 0 &&
			!options.isPending,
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
