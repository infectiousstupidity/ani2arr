/** Syncs query caches with storage-backed revision invalidation events. */
// src/queries/use-a2a-broadcasts.ts

import { useEffect } from "react";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { browser } from "wxt/browser";
import { getOrCreateSeerrRequestOrigin } from "@/queries/query-client";
import {
	invalidateAfterMappingsRevision,
	invalidateAfterProviderLibraryChange,
	invalidateAfterSeerrRequest,
	resetAfterExtensionReset,
	resetAfterProviderConnectionChange,
} from "@/queries/invalidation";
import {
	EXTENSION_RESET_COMPLETED_CHANGE_KEY,
	MAPPINGS_REVISION_CHANGE_KEY,
	PROVIDER_CONNECTION_REVISION_CHANGE_KEY,
	RADARR_LIBRARY_REVISION_CHANGE_KEY,
	readMappingsRevision,
	readProviderConnectionRevision,
	readSeerrRequestRevisionScope,
	SEERR_REQUEST_REVISION_CHANGE_KEY,
	SONARR_LIBRARY_REVISION_CHANGE_KEY,
} from "@/rpc/revision-signals";

// Firefox can include unchanged values; removing a key is not a revision.
function hasNewRevision(
	change: { oldValue?: unknown; newValue?: unknown } | undefined,
): boolean {
	return (
		typeof change?.newValue === "string" && change.newValue !== change.oldValue
	);
}

export function watchA2aBroadcasts(queryClient: QueryClient): () => void {
	const onStorageChanged: Parameters<
		typeof browser.storage.onChanged.addListener
	>[0] = (changes, areaName) => {
		if (areaName !== "local") return;

		if (hasNewRevision(changes[EXTENSION_RESET_COMPLETED_CHANGE_KEY])) {
			void resetAfterExtensionReset(queryClient);
			return;
		}

		if (hasNewRevision(changes[SONARR_LIBRARY_REVISION_CHANGE_KEY])) {
			invalidateAfterProviderLibraryChange(queryClient, "sonarr");
		}

		if (hasNewRevision(changes[RADARR_LIBRARY_REVISION_CHANGE_KEY])) {
			invalidateAfterProviderLibraryChange(queryClient, "radarr");
		}

		const { oldValue, newValue } = changes[MAPPINGS_REVISION_CHANGE_KEY] ?? {};
		const mappings = readMappingsRevision(newValue);
		if (mappings && mappings.id !== readMappingsRevision(oldValue)?.id) {
			invalidateAfterMappingsRevision(queryClient, mappings.anilistIds);
		}

		const connectionChange = changes[PROVIDER_CONNECTION_REVISION_CHANGE_KEY];
		const connection = readProviderConnectionRevision(
			connectionChange?.newValue,
		);
		if (
			connection &&
			connection.id !==
				readProviderConnectionRevision(connectionChange?.oldValue)?.id
		) {
			resetAfterProviderConnectionChange(queryClient, connection.provider);
		}

		const seerrChange = changes[SEERR_REQUEST_REVISION_CHANGE_KEY];
		const seerrRequest = readSeerrRequestRevisionScope(seerrChange?.newValue);
		// The initiating client refreshes on RPC success, even if storage fails.
		if (
			seerrRequest &&
			seerrRequest.id !==
				readSeerrRequestRevisionScope(seerrChange?.oldValue)?.id &&
			seerrRequest.origin !== getOrCreateSeerrRequestOrigin(queryClient)
		) {
			invalidateAfterSeerrRequest(queryClient, seerrRequest);
		}
	};

	browser.storage.onChanged.addListener(onStorageChanged);
	return () => browser.storage.onChanged.removeListener(onStorageChanged);
}

export function useA2aBroadcasts(): void {
	const queryClient = useQueryClient();
	useEffect(() => watchA2aBroadcasts(queryClient), [queryClient]);
}
