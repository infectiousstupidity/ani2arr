/** Read-only bulk planning and the evidence rechecked before a direct add. */

import * as v from "valibot";
import { isAniListId, type AniListId } from "@/anilist/types";
import {
	anilistMetadataStore,
	captureResetGuard,
	radarrClient,
	sonarrClient,
} from "@/background/api-services";
import {
	getMappingIdentities,
	type ActiveMappingIdentity,
} from "@/mapping/list-mappings";
import { getProviderLabel } from "@/providers/provider-labels";
import {
	RadarrDefaultsSchema,
	type RadarrFormState,
} from "@/providers/radarr/form-state";
import { parseTmdbIdOrNull, parseTvdbIdOrNull } from "@/providers/schemas";
import { SONARR_MONITOR_OPTIONS_WITH_DESCRIPTIONS } from "@/providers/sonarr/form-options";
import {
	SonarrDefaultsSchema,
	type SonarrFormState,
} from "@/providers/sonarr/form-state";
import { PROVIDERS, type Provider } from "@/providers/types";
import type {
	BulkDestination,
	BulkPreview,
	BulkRow,
	BulkSource,
} from "@/rpc/bulk";
import { resolveAnimeTargetRoute } from "@/rpc/target-provider";
import { getHiddenAnime } from "@/settings/hidden-anime";
import { getProviderCredentials } from "@/settings/provider-config";
import { getExtensionOptionsSnapshot } from "@/settings/store";
import type { ExtensionOptions } from "@/settings/types";
import { parseAnimeFormat } from "@/shared/types/anime-format";

function resolveRow(
	{ anilistId, format }: BulkSource,
	mappedIdentities: ActiveMappingIdentity[],
	hiddenTargets: Set<string>,
): BulkRow {
	const blocked = { anilistId, status: "blocked" } as const;
	if (format === "MUSIC")
		return { ...blocked, reason: "Music is not supported." };
	if (
		format === null &&
		mappedIdentities.filter(({ result }) => result.kind === "mapped").length > 1
	) {
		return { ...blocked, reason: "Conflicting series and movie mappings." };
	}
	const route = resolveAnimeTargetRoute({
		anilistId,
		format,
		mappedIdentities,
	});
	if (!route) return { ...blocked, reason: "Unknown series or movie route." };
	const { provider } = route;
	const result = mappedIdentities.find(
		(identity) => identity.provider === provider,
	)?.result;
	if (result?.kind === "ignored")
		return { ...blocked, provider, reason: "Mapping ignored." };
	if (result?.kind === "ambiguous")
		return { ...blocked, provider, reason: "Conflicting mappings." };
	if (!result || result.kind === "unmapped") {
		return {
			...blocked,
			provider,
			reason: result?.rejectedProviderIds?.length
				? "Match rejected."
				: "No known match.",
		};
	}
	const externalId =
		provider === "sonarr"
			? parseTvdbIdOrNull(result.providerId)
			: parseTmdbIdOrNull(result.providerId);
	if (!externalId)
		return { ...blocked, provider, reason: "Invalid mapped ID." };
	const target = {
		anilistId,
		provider,
		externalId,
		origin: result.source,
	};
	return hiddenTargets.has(`${provider}:${externalId}`)
		? {
				...target,
				status: "blocked",
				reason: "Shares a target with a hidden title.",
			}
		: { ...target, status: "ready" };
}

export async function resolveBulkRows(
	sources: BulkSource[],
): Promise<BulkRow[]> {
	if (!Array.isArray(sources)) throw new Error("Invalid bulk selection.");
	const unique = new Map<AniListId, BulkSource>();
	for (const source of sources) {
		if (
			!isAniListId(source?.anilistId) ||
			!Number.isSafeInteger(source.anilistId) ||
			typeof source.title !== "string" ||
			parseAnimeFormat(source.format) !== source.format
		) {
			throw new Error("Invalid bulk source.");
		}
		const previous = unique.get(source.anilistId);
		if (previous && previous.format !== source.format)
			throw new Error("Conflicting formats for the same title.");
		unique.set(source.anilistId, source);
	}
	if (unique.size === 0) return [];
	const hidden = await getHiddenAnime();
	// Inspect only already-stored evidence, including known shared installments.
	const ids = new Set(unique.keys());
	for (const id of Object.keys(hidden).map(Number))
		if (isAniListId(id)) ids.add(id);
	// Cards often omit the format until hovered. Consult the shipped bundle,
	// never a remote title search, before choosing a route.
	const missing = [...unique.values()]
		.filter((s) => s.format === null && !Object.hasOwn(hidden, s.anilistId))
		.map((s) => s.anilistId);
	const [identities, metadata] = await Promise.all([
		getMappingIdentities([...ids]),
		missing.length > 0 ? anilistMetadataStore.getMetadata(missing) : null,
	]);
	const formats = new Map(
		metadata?.metadata.map((entry) => [entry.id, entry.format]),
	);
	const hiddenTargets = new Set<string>();
	for (const { anilistId, provider, result } of identities) {
		if (Object.hasOwn(hidden, anilistId) && result.kind === "mapped") {
			hiddenTargets.add(`${provider}:${result.providerId}`);
		}
	}
	const byId = Map.groupBy(identities, (identity) => identity.anilistId);
	return [...unique.values()].map((source) =>
		Object.hasOwn(hidden, source.anilistId)
			? {
					anilistId: source.anilistId,
					status: "blocked",
					reason: "Hidden title.",
				}
			: resolveRow(
					{
						...source,
						format: source.format ?? formats.get(source.anilistId) ?? null,
					},
					byId.get(source.anilistId) ?? [],
					hiddenTargets,
				),
	);
}

export function bulkDefaults(
	options: ExtensionOptions,
	search: boolean,
): { sonarr: SonarrFormState; radarr: RadarrFormState } {
	const sonarr = options.providers.sonarr.defaults;
	const radarr = options.providers.radarr.defaults;
	const monitor = radarr.addOptions?.monitor;
	return {
		sonarr: {
			...sonarr,
			freeformTags: [],
			addOptions: {
				monitor: sonarr.addOptions?.monitor,
				searchForMissingEpisodes:
					search && sonarr.addOptions?.monitor !== "none",
				searchForCutoffUnmetEpisodes: false,
			},
		},
		radarr: {
			...radarr,
			freeformTags: [],
			addOptions: {
				monitor: monitor === "movieAndCollection" ? "movieOnly" : monitor,
				searchForMovie: search && monitor !== "none",
			},
		},
	};
}

class InvalidDefaults extends Error {}

function monitoringSummary(
	provider: Provider,
	options: ExtensionOptions,
): string {
	const forms = bulkDefaults(options, false);
	if (provider === "sonarr") {
		const { seriesType, seasonFolder, addOptions } = forms.sonarr;
		const monitor = SONARR_MONITOR_OPTIONS_WITH_DESCRIPTIONS.find(
			(item) => item.value === addOptions?.monitor,
		);
		if (
			!v.is(SonarrDefaultsSchema, forms.sonarr) ||
			!monitor ||
			!seriesType ||
			seasonFolder === undefined
		)
			throw new InvalidDefaults("Check Sonarr series and monitoring defaults.");
		return `Series (${seriesType}, season folders ${seasonFolder ? "on" : "off"}) · Monitor: ${monitor.label}`;
	}
	const { minimumAvailability, addOptions } = forms.radarr;
	if (
		!v.is(RadarrDefaultsSchema, forms.radarr) ||
		!minimumAvailability ||
		minimumAvailability === "deleted" ||
		!addOptions?.monitor
	)
		throw new InvalidDefaults(
			"Check Radarr availability and monitoring defaults.",
		);
	return `Availability: ${minimumAvailability} · Monitor: ${addOptions.monitor === "none" ? "None" : "Movie only (no collection)"}`;
}

export async function getBulkDestination(
	provider: Provider,
	options: ExtensionOptions,
): Promise<BulkDestination> {
	const credentials = getProviderCredentials(options, provider);
	if (!credentials)
		throw new InvalidDefaults(
			`Configure ${getProviderLabel(provider)} in settings.`,
		);
	const { defaults } = options.providers[provider];
	const monitoring = monitoringSummary(provider, options);
	if (defaults.freeformTags.length > 0)
		throw new InvalidDefaults("Choose only existing tags in settings.");
	const client = provider === "sonarr" ? sonarrClient : radarrClient;
	const [roots, profiles, tags] = await Promise.all([
		client.getRootFolders(credentials),
		client.getQualityProfiles(credentials),
		client.getTags(credentials),
	]);
	const root = roots.find(
		(folder) => folder.path === defaults.rootFolderPath?.trim(),
	);
	if (!root?.path || root.accessible === false)
		throw new InvalidDefaults("Choose an accessible root folder in settings.");
	const profile = profiles.find(
		(item) => item.id === defaults.qualityProfileId,
	);
	if (!profile?.name.trim())
		throw new InvalidDefaults(
			"Choose an existing quality profile in settings.",
		);
	const labels = [...new Set(defaults.tags)].map((id) => {
		const tag = tags.find((item) => item.id === id);
		if (!tag?.label.trim())
			throw new InvalidDefaults("Choose only existing tags in settings.");
		return `${tag.label} (#${id})`;
	});
	const summary = `Root: ${root.path} · Profile: ${profile.name} (#${profile.id}) · ${monitoring} · Tags: ${labels.join(", ") || "None"}`;
	// A stable fingerprint across worker restarts and library mutations, not a credential DTO.
	const bytes = new TextEncoder().encode(
		JSON.stringify([provider, credentials, defaults, root.id, summary]),
	);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return {
		provider,
		summary,
		revision: btoa(String.fromCodePoint(...new Uint8Array(digest))),
	};
}

async function previewProvider(provider: Provider, options: ExtensionOptions) {
	const credentials = getProviderCredentials(options, provider);
	if (!credentials)
		return {
			provider,
			reason: `Configure ${getProviderLabel(provider)} in settings.`,
		};
	// Cached snapshot reads can silently fall back to stale data on failure.
	const [destination, library] = await Promise.allSettled([
		getBulkDestination(provider, options),
		provider === "sonarr"
			? sonarrClient
					.getAllSeries(credentials)
					.then((series) => new Set<number>(series.map((item) => item.tvdbId)))
			: radarrClient
					.getAllMovies(credentials)
					.then((movies) => new Set<number>(movies.map((item) => item.tmdbId))),
	]);
	if (library.status === "rejected")
		return {
			provider,
			reason: "Library membership unknown. Refresh to retry.",
		};
	if (destination.status === "rejected") {
		return {
			provider,
			existing: library.value,
			reason:
				destination.reason instanceof InvalidDefaults
					? destination.reason.message
					: "Could not load destination settings. Refresh to retry.",
		};
	}
	return { provider, existing: library.value, destination: destination.value };
}

export async function getBulkPreview(
	sources: BulkSource[],
): Promise<BulkPreview> {
	const isCurrent = captureResetGuard();
	const rows = await resolveBulkRows(sources);
	if (!isCurrent()) throw new Error("Settings reset during review.");
	const providers = PROVIDERS.filter((provider) =>
		rows.some((row) => row.provider === provider && row.status === "ready"),
	);
	if (providers.length === 0) return { rows, destinations: [] };
	const options = await getExtensionOptionsSnapshot();
	if (!isCurrent()) throw new Error("Settings reset during review.");
	const previews = await Promise.all(
		providers.map((provider) => previewProvider(provider, options)),
	);
	if (!isCurrent()) throw new Error("Settings reset during review.");
	return {
		rows: rows.map((row) => {
			if (row.status !== "ready" || !row.externalId) return row;
			const preview = previews.find((item) => item.provider === row.provider);
			if (preview?.existing?.has(row.externalId))
				return { ...row, status: "existing" };
			if (!preview?.destination)
				return {
					...row,
					status: "blocked",
					reason: preview?.reason ?? "Destination unavailable.",
				};
			return row;
		}),
		destinations: previews.flatMap((item) => item.destination ?? []),
	};
}
