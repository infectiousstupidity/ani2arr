/** A single reviewed create. Never assume a lost POST response means nothing changed. */
import {
	captureResetGuard,
	radarrClient,
	sonarrClient,
	radarrLibrary,
	sonarrLibrary,
} from "@/background/api-services";
import { browser } from "wxt/browser";
import { getHiddenAnime } from "@/settings/hidden-anime";
import { captureAutomaticMappingGuard } from "@/mapping/auto.store";
import { resolveRadarrAddPayload } from "@/providers/radarr/add";
import { toRadarrMovieSnapshot } from "@/providers/radarr/library";
import { resolveSonarrAddPayload } from "@/providers/sonarr/add";
import { toSonarrSeriesSnapshot } from "@/providers/sonarr/library";
import { parseTmdbId, parseTvdbId } from "@/providers/schemas";
import type { ProviderCredentials } from "@/providers/types";
import type { BulkOperation, BulkResult } from "@/rpc/bulk";
import { getProviderCredentials } from "@/settings/provider-config";
import { getExtensionOptionsSnapshot } from "@/settings/store";
import { normalizeError } from "@/shared/errors/error-utils";
import { maintainArrMutationCache } from "./arr-mutation-cache";
import {
	bulkDefaults,
	getBulkDestination,
	resolveBulkRows,
} from "./bulk-preview";

const inFlight = new Set<string>();
const review: BulkResult = {
	status: "review",
	message: "The match or destination changed. Review this selection again.",
	stop: true,
};
const uncertain: BulkResult = {
	status: "uncertain",
	message:
		"Could not confirm the addition. Check the library before trying again.",
	stop: true,
};

async function stillMatches(operation: BulkOperation) {
	const rows = await resolveBulkRows(operation.sources);
	return (
		rows.length === operation.sources.length &&
		rows.every(
			(row, index) =>
				row.origin === operation.sources[index]?.origin &&
				row.status === "ready" &&
				row.externalId === operation.externalId &&
				row.provider === operation.provider &&
				(row.origin !== "auto" || operation.allowAutomatic),
		)
	);
}

async function isExisting(
	{ provider, externalId }: BulkOperation,
	credentials: ProviderCredentials,
) {
	const item =
		provider === "sonarr"
			? await sonarrClient.findSeriesByTvdbId(
					parseTvdbId(externalId),
					credentials,
				)
			: await radarrClient.findMovieByTmdbId(
					parseTmdbId(externalId),
					credentials,
				);
	return item !== null;
}

async function rejectedAdd(
	error: unknown,
	operation: BulkOperation,
	credentials: ProviderCredentials,
): Promise<BulkResult> {
	const status = normalizeError(error).details?.status;
	if (typeof status === "number" && [400, 409, 422].includes(status)) {
		try {
			if (await isExisting(operation, credentials))
				return { status: "existing" };
		} catch {
			return uncertain;
		}
		return {
			status: "failed",
			message:
				"The provider rejected this addition. Check the match and settings.",
		};
	}
	if (typeof status === "number" && [401, 403, 429].includes(status))
		return {
			status: "failed",
			message:
				status === 429
					? "Rate limit reached. Wait before reviewing again."
					: "Check your provider connection and permissions.",
			stop: true,
		};
	return uncertain;
}

async function execute(
	operation: BulkOperation,
	unchanged: () => boolean,
): Promise<BulkResult> {
	const { provider, externalId, revision, search } = operation;
	const resetCurrent = captureResetGuard();
	const connectionCurrent = (
		provider === "sonarr" ? sonarrLibrary : radarrLibrary
	).captureCacheGuard();
	const mappingsCurrent = captureAutomaticMappingGuard();
	const current = () =>
		resetCurrent() && connectionCurrent() && mappingsCurrent() && unchanged();
	const options = await getExtensionOptionsSnapshot();
	const credentials = getProviderCredentials(options, provider);
	if (!credentials || !current() || !(await stillMatches(operation)))
		return review;
	const destination = await getBulkDestination(provider, options);
	if (destination.revision !== revision || !current()) return review;
	if (await isExisting(operation, credentials))
		return current() ? { status: "existing" } : review;
	const forms = bulkDefaults(options, search);
	const payload =
		provider === "sonarr"
			? await resolveSonarrAddPayload({
					client: sonarrClient,
					credentials,
					tvdbId: parseTvdbId(externalId),
					form: forms.sonarr,
					defaults: forms.sonarr,
					title: operation.sources[0]?.title ?? "",
				})
			: await resolveRadarrAddPayload({
					client: radarrClient,
					credentials,
					tmdbId: parseTmdbId(externalId),
					form: forms.radarr,
					defaults: forms.radarr,
				});
	if (
		("tvdbId" in payload ? payload.tvdbId : payload.tmdbId) !== externalId ||
		!(await stillMatches(operation))
	)
		return review;
	const latest = await getExtensionOptionsSnapshot();
	const hidden = await getHiddenAnime();
	if (
		operation.sources.some(({ anilistId }) => Object.hasOwn(hidden, anilistId))
	)
		return review;
	if (
		!current() ||
		JSON.stringify(latest.providers[provider]) !==
			JSON.stringify(options.providers[provider])
	)
		return review;
	return submit(operation, payload, credentials, current);
}

async function submit(
	operation: BulkOperation,
	payload: Awaited<
		ReturnType<typeof resolveSonarrAddPayload | typeof resolveRadarrAddPayload>
	>,
	credentials: ProviderCredentials,
	current: () => boolean,
): Promise<BulkResult> {
	const { externalId } = operation;
	let cancelled = false;
	function beforeSend() {
		if (!current()) {
			cancelled = true;
			throw new Error("Bulk review changed.");
		}
	}
	try {
		if ("tvdbId" in payload) {
			const created = await sonarrClient.addSeries(
				payload,
				credentials,
				beforeSend,
			);
			if (created.tvdbId !== externalId || !created.id) return uncertain;
			if (current())
				await maintainArrMutationCache("sonarr", () =>
					sonarrLibrary.upsertSeriesSnapshot(
						toSonarrSeriesSnapshot(created),
						credentials,
					),
				);
		} else {
			const created = await radarrClient.addMovie(
				payload,
				credentials,
				beforeSend,
			);
			if (created.tmdbId !== externalId || !created.id) return uncertain;
			if (current())
				await maintainArrMutationCache("radarr", () =>
					radarrLibrary.upsertMovieSnapshot(
						toRadarrMovieSnapshot(created),
						credentials,
					),
				);
		}
		return { status: "added", stop: !current() };
	} catch (error) {
		if (cancelled) return review;
		if (!current()) return uncertain;
		const result = await rejectedAdd(error, operation, credentials);
		return current() ? result : uncertain;
	}
}

export async function addBulkTarget(
	operation: BulkOperation,
): Promise<BulkResult> {
	if (
		!operation ||
		(operation.provider !== "sonarr" && operation.provider !== "radarr") ||
		!Number.isSafeInteger(operation.externalId) ||
		operation.externalId <= 0 ||
		typeof operation.search !== "boolean" ||
		typeof operation.allowAutomatic !== "boolean" ||
		!Array.isArray(operation.sources) ||
		operation.sources.length === 0 ||
		typeof operation.revision !== "string" ||
		!operation.revision
	)
		return review;
	const key = operation.provider + ":" + operation.externalId;
	if (inFlight.has(key))
		return {
			status: "review",
			message:
				"Another tab is checking this target. Review again after it finishes.",
			stop: true,
		};
	// A mapping, hide or connection write can race the final reads and host permission check.
	let changed = false;
	const onChange: Parameters<
		typeof browser.storage.onChanged.addListener
	>[0] = (changes, area) => {
		if (
			area === "local" &&
			Object.keys(changes).some(
				(name) =>
					name.startsWith("mapping:") ||
					[
						"mappingsRevision",
						"publicOptions",
						"privateConnections",
						"hiddenAnime",
						"providerConnectionRevision",
					].includes(name),
			)
		)
			changed = true;
	};
	browser.storage.onChanged.addListener(onChange);
	inFlight.add(key);
	try {
		return await execute(operation, () => !changed);
	} catch {
		return {
			status: "review",
			message:
				"Could not verify this target. Refresh and review before adding.",
			stop: true,
		};
	} finally {
		browser.storage.onChanged.removeListener(onChange);
		inFlight.delete(key);
	}
}
