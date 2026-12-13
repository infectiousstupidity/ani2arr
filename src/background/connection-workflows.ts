/** Commits provider connections and applies their background-owned effects. */

import type { SeerrConnection } from "@/providers/seerr/types";
import type { Provider, ProviderCredentials } from "@/providers/types";
import { providerConnectionRevisionItem } from "@/rpc/revision-signals";
import {
	cleanupUnusedProviderHostPermission,
	removeSeerrCsrfCookiePermission,
} from "@/settings/provider-permissions";
import {
	getExtensionOptionsSnapshot,
	saveProviderConnectionSnapshot,
	saveSeerrConnectionSnapshot,
} from "@/settings/store";
import { logger } from "@/shared/utils/logger";
import {
	captureResetGuard,
	radarrLibrary,
	refreshProviderLibrary,
	seerrClient,
	sonarrLibrary,
} from "./api-services";
import { refreshMappingPipeline } from "./mapping-refresh";

async function attempt(effect: () => Promise<unknown>, scope: string) {
	try {
		await effect();
	} catch {
		// Storage errors can include input records in their details.
		logger.warn(`Connection workflow failed: ${scope}`);
	}
}

async function commitConnectionChange<T extends { url: string }>({
	provider,
	previous,
	next,
	persist,
	clear,
	isCurrent,
}: {
	provider: Provider | "seerr";
	previous: T;
	next: T;
	persist: (
		signal: ReturnType<typeof providerConnectionRevisionItem>,
	) => Promise<void>;
	clear: (connection: T | null) => Promise<void> | void;
	isCurrent: () => boolean;
}): Promise<void> {
	try {
		// Clear durable snapshots and reject old credentials before exposing new settings.
		await clear(next.url ? next : null);
		if (!isCurrent())
			throw new Error("Connection save interrupted by extension reset.");
		await persist(providerConnectionRevisionItem(provider));
	} catch {
		if (isCurrent()) {
			await attempt(
				async () => clear(previous.url ? previous : null),
				`${provider}:recoverSave`,
			);
		}
		throw new Error("Could not save provider connection.");
	}
	if (!isCurrent()) return;
	if (previous.url !== next.url) {
		await attempt(async () => {
			await cleanupUnusedProviderHostPermission(
				previous.url || undefined,
				await getExtensionOptionsSnapshot(),
			);
		}, `${provider}:cleanupHostPermission`);
	}
}

export async function commitProviderConnection(
	provider: Provider,
	credentials: ProviderCredentials | null,
): Promise<void> {
	const isCurrent = captureResetGuard();
	let warmLibrary = false;
	let refreshMappings = false;
	await saveProviderConnectionSnapshot(
		provider,
		credentials,
		async (previous, next, persist) => {
			await commitConnectionChange({
				provider,
				previous,
				next,
				persist,
				isCurrent,
				clear: (connection) =>
					provider === "sonarr"
						? sonarrLibrary.clearSeriesSnapshotCache(connection)
						: radarrLibrary.clearMovieSnapshotCache(connection),
			});
			warmLibrary = Boolean(next.url);
			refreshMappings = warmLibrary && previous.url !== next.url;
		},
		isCurrent,
	);
	if (refreshMappings && isCurrent()) {
		await attempt(refreshMappingPipeline, `${provider}:refreshMappings`);
	}
	if (warmLibrary && isCurrent()) {
		await attempt(async () => {
			const options = await getExtensionOptionsSnapshot();
			if (isCurrent()) await refreshProviderLibrary(provider, options);
		}, `${provider}:refreshLibrary`);
	}
}

export async function commitSeerrConnection(
	connection: SeerrConnection | null,
): Promise<void> {
	const isCurrent = captureResetGuard();
	let refreshMappings = false;
	await saveSeerrConnectionSnapshot(
		connection,
		async (previous, next, persist) => {
			await commitConnectionChange({
				provider: "seerr",
				previous,
				next,
				persist,
				isCurrent,
				clear: (configured) => seerrClient.clearMediaCache(configured),
			});
			if (isCurrent() && (!next.url || next.auth.mode !== "session")) {
				await attempt(async () => {
					if (!(await removeSeerrCsrfCookiePermission())) {
						throw new Error("Could not remove optional cookie permission.");
					}
				}, "seerr:removeCookiePermission");
			}
			refreshMappings = Boolean(next.url && previous.url !== next.url);
		},
		isCurrent,
	);
	if (refreshMappings && isCurrent()) {
		await attempt(refreshMappingPipeline, "seerr:refreshMappings");
	}
}
