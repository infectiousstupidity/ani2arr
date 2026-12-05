/** Cross-context revision signals for domain query invalidation. */

import { browser } from "wxt/browser";
import { isAniListId, type AniListId } from "@/anilist/types";
import { parseTmdbIdOrNull, type TmdbId } from "@/providers/schemas";
import type { SeerrMediaType } from "@/providers/seerr/types";
import type { Provider } from "@/providers/types";

const REVISION_SIGNAL_KEYS = {
	mappings: "mappingsRevision",
	sonarrLibrary: "sonarrLibraryRevision",
	radarrLibrary: "radarrLibraryRevision",
	seerrRequest: "seerrRequestRevision",
	providerConnection: "providerConnectionRevision",
} as const;

export const MAPPINGS_REVISION_CHANGE_KEY = REVISION_SIGNAL_KEYS.mappings;
export const SONARR_LIBRARY_REVISION_CHANGE_KEY =
	REVISION_SIGNAL_KEYS.sonarrLibrary;
export const RADARR_LIBRARY_REVISION_CHANGE_KEY =
	REVISION_SIGNAL_KEYS.radarrLibrary;

export const SEERR_REQUEST_REVISION_CHANGE_KEY =
	REVISION_SIGNAL_KEYS.seerrRequest;

export const PROVIDER_CONNECTION_REVISION_CHANGE_KEY =
	REVISION_SIGNAL_KEYS.providerConnection;

export const EXTENSION_RESET_COMPLETED_CHANGE_KEY = "extensionResetCompleted";

export const publishExtensionResetCompleted = (): Promise<string> =>
	writeRevisionSignal(EXTENSION_RESET_COMPLETED_CHANGE_KEY);

export function providerConnectionRevisionItem(provider: Provider | "seerr") {
	return {
		key: `local:${PROVIDER_CONNECTION_REVISION_CHANGE_KEY}` as const,
		value: { provider, id: crypto.randomUUID() },
	};
}

export function readProviderConnectionRevision(
	value: unknown,
): { provider: Provider | "seerr"; id: string } | null {
	if (value === null || typeof value !== "object") return null;
	const { id, provider } = value as Record<string, unknown>;
	if (
		(provider !== "sonarr" && provider !== "radarr" && provider !== "seerr") ||
		typeof id !== "string"
	)
		return null;
	return { provider, id };
}

type SeerrRequestRevisionScope = {
	mediaType: SeerrMediaType;
	tmdbId: TmdbId;
	origin?: string;
};

const writeRevisionSignal = async (storageKey: string): Promise<string> => {
	const next = crypto.randomUUID();
	await browser.storage.local.set({ [storageKey]: next });
	return next;
};

/**
 * Without IDs, every mapping-derived query is stale. With IDs (automatic results),
 * only those AniList entries changed, so tabs can refetch just their cards.
 */
export const bumpMappingsRevision = async (
	anilistIds?: readonly AniListId[],
): Promise<string> => {
	if (anilistIds === undefined) {
		return writeRevisionSignal(REVISION_SIGNAL_KEYS.mappings);
	}
	const id = crypto.randomUUID();
	await browser.storage.local.set({
		[REVISION_SIGNAL_KEYS.mappings]: { id, anilistIds: [...anilistIds] },
	});
	return id;
};

export function readMappingsRevision(
	value: unknown,
): { id: string; anilistIds: AniListId[] | null } | null {
	if (typeof value === "string") return { id: value, anilistIds: null };
	if (value === null || typeof value !== "object") return null;
	const { id, anilistIds } = value as Record<string, unknown>;
	if (typeof id !== "string") return null;
	return {
		id,
		anilistIds:
			Array.isArray(anilistIds) && anilistIds.every(isAniListId)
				? anilistIds
				: null,
	};
}

export const bumpProviderLibraryRevision = (
	provider: Provider,
): Promise<string> =>
	writeRevisionSignal(
		provider === "sonarr"
			? REVISION_SIGNAL_KEYS.sonarrLibrary
			: REVISION_SIGNAL_KEYS.radarrLibrary,
	);

export async function bumpSeerrRequestRevision(
	scope: SeerrRequestRevisionScope,
): Promise<void> {
	await browser.storage.local.set({
		[SEERR_REQUEST_REVISION_CHANGE_KEY]: { ...scope, id: crypto.randomUUID() },
	});
}

export function readSeerrRequestRevisionScope(
	value: unknown,
): (SeerrRequestRevisionScope & { id: string }) | null {
	if (value === null || typeof value !== "object") return null;
	const { id, mediaType, tmdbId, origin } = value as Record<string, unknown>;
	if (
		typeof id !== "string" ||
		(mediaType !== "tv" && mediaType !== "movie") ||
		(origin !== undefined && typeof origin !== "string")
	)
		return null;
	const parsedTmdbId = parseTmdbIdOrNull(tmdbId);
	if (parsedTmdbId === null) return null;
	return {
		id,
		mediaType,
		tmdbId: parsedTmdbId,
		...(origin === undefined ? {} : { origin }),
	};
}

export async function resetAllRevisions(): Promise<void> {
	await browser.storage.local.remove(Object.values(REVISION_SIGNAL_KEYS));
}
