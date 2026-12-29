import {
	captureResetGuard,
	mappingService,
	radarrLibrary,
	scheduleLibraryRefresh,
	sonarrLibrary,
} from "@/background/api-services";
import { requireProviderConfig } from "@/background/provider-config";
import type { SourceIdentity } from "@/mapping/source-identity";
import { getUniqueAniListIdForSource } from "@/mapping/upstream.store";
import type { Provider, ProviderCredentials } from "@/providers/types";
import { bumpProviderLibraryRevision } from "@/rpc/revision-signals";
import { ErrorCode } from "@/shared/errors/error.types";
import {
	createError,
	logError,
	normalizeError,
} from "@/shared/errors/error-utils";

// Like bulk review, bind a choice to its destination across worker restarts.
export async function connectionRevision(credentials: ProviderCredentials) {
	const bytes = new TextEncoder().encode(
		JSON.stringify([credentials.url, credentials.apiKey]),
	);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return btoa(String.fromCodePoint(...new Uint8Array(digest)));
}

export async function prepareArrWrite(
	provider: Provider,
	input: { source: SourceIdentity; connectionRevision: string },
	providerId: number,
) {
	const resetCurrent = captureResetGuard();
	const library = provider === "sonarr" ? sonarrLibrary : radarrLibrary;
	const connectionCurrent = library.captureCacheGuard();
	const { credentials, options } = await requireProviderConfig(provider);
	const isCurrent = () => resetCurrent() && connectionCurrent(credentials);
	const revision = await connectionRevision(credentials);
	const beforeSend = async () => {
		const mapping = await mappingService.getMapping(
			provider,
			input.source,
			await getUniqueAniListIdForSource(input.source),
		);
		if (
			!isCurrent() ||
			input.connectionRevision !== revision ||
			mapping.kind !== "mapped" ||
			mapping.providerId !== providerId
		) {
			throw createError(
				ErrorCode.VALIDATION_ERROR,
				"Stale provider action.",
				"The connection or match changed. Check this title again.",
			);
		}
	};
	await beforeSend();
	return { credentials, options, beforeSend, isCurrent };
}

export async function maintainArrMutationCache(
	provider: Provider,
	upsert: () => Promise<boolean>,
): Promise<void> {
	try {
		if (await upsert()) await bumpProviderLibraryRevision(provider);
	} catch (error) {
		const normalized = normalizeError(error);
		// Storage errors can contain credentials in their messages or details.
		logError(
			createError(
				Object.values(ErrorCode).includes(normalized.code)
					? normalized.code
					: ErrorCode.UNKNOWN_ERROR,
				"Local library cache maintenance failed after a successful mutation.",
				"Local library cache maintenance failed.",
			),
			`Arr mutation:${provider}`,
		);
	} finally {
		scheduleLibraryRefresh(provider);
	}
}
