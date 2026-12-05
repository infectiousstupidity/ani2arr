/** Syncs query caches with storage-backed revision invalidation events. */
// src/queries/use-a2a-broadcasts.ts

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { browser } from "wxt/browser";
import { getOrCreateSeerrRequestOrigin } from "@/queries/query-client";
import {
	invalidateAfterMappingsRevision,
	invalidateAfterProviderLibraryChange,
	invalidateAfterSeerrRequest,
	resetAfterProviderConnectionChange,
} from "@/queries/invalidation";
import {
	MAPPINGS_REVISION_CHANGE_KEY,
	PROVIDER_CONNECTION_REVISION_CHANGE_KEY,
	RADARR_LIBRARY_REVISION_CHANGE_KEY,
	readMappingsRevisionScope,
	readProviderConnectionRevision,
	readSeerrRequestRevisionScope,
	SEERR_REQUEST_REVISION_CHANGE_KEY,
	SONARR_LIBRARY_REVISION_CHANGE_KEY,
} from "@/rpc/revision-signals";

export function useA2aBroadcasts(): void {
	const queryClient = useQueryClient();

	useEffect(() => {
		const onStorageChanged: Parameters<
			typeof browser.storage.onChanged.addListener
		>[0] = (changes, areaName) => {
			if (areaName !== "local") return;

			if (changes[SONARR_LIBRARY_REVISION_CHANGE_KEY]) {
				invalidateAfterProviderLibraryChange(queryClient, "sonarr");
			}

			if (changes[RADARR_LIBRARY_REVISION_CHANGE_KEY]) {
				invalidateAfterProviderLibraryChange(queryClient, "radarr");
			}

			const mappingsChange = changes[MAPPINGS_REVISION_CHANGE_KEY];
			if (mappingsChange) {
				invalidateAfterMappingsRevision(
					queryClient,
					readMappingsRevisionScope(mappingsChange.newValue),
				);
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
			// Firefox can report unchanged values.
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
	}, [queryClient]);
}
