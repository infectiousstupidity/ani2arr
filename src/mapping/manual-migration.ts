/** LEGACY: Decodes released v1/v2 and pre-cutover Seerr formats; remove when legacy storage formats are no longer supported. */

import { browser } from "wxt/browser";
import { parseAniListIdOrNull } from "@/anilist/types";
import { normalizeLegacySeerrTarget, normalizeSeerrTarget } from "./types";
import { parseSourceIdentityKey, sourceIdentityKey } from "./source-identity";
import {
	parseTmdbIdOrNull,
	parseTvdbIdOrNull,
	type TmdbId,
	type TvdbId,
} from "@/providers/schemas";
import type { Provider } from "@/providers/types";
import type {
	ManualMappingRecord,
	ManualProviderDecision,
	MappingStore,
} from "./mapping-record";

const LEGACY_SEERR_KEY = `mapping:${"seerr"}-targets`;
const V1_LOCAL_OVERRIDE_KEY = "mappingOverridesCache";
const V1_LOCAL_IGNORE_KEY = "ignoredMappingsCache";
const V1_SYNC_OVERRIDE_KEY = "mappingOverrides";
const V1_SYNC_IGNORE_KEY = "ignoredMappings";

export const MANUAL_LEGACY_LOCAL_KEYS = [
	LEGACY_SEERR_KEY,
	V1_LOCAL_OVERRIDE_KEY,
	V1_LOCAL_IGNORE_KEY,
] as const;
export const MANUAL_LEGACY_SYNC_KEYS = [
	V1_SYNC_OVERRIDE_KEY,
	V1_SYNC_IGNORE_KEY,
] as const;

type V1Override = { tvdbId: unknown; updatedAt: unknown };
type V1Ignore = { updatedAt: unknown };

export function decodeLegacyManualStore(
	current: unknown,
	local: Record<string, unknown>,
	sync: Record<string, unknown>,
): MappingStore<ManualMappingRecord> {
	const records: Record<string, ManualMappingRecord> = {};
	decodeProviderBuckets(current, records);
	decodeLegacySeerrTargets(local[LEGACY_SEERR_KEY], records);
	decodeV1Manual(local, sync, records);
	return { version: 1, records };
}

export function hasLegacyManualData(
	local: Record<string, unknown>,
	sync: Record<string, unknown>,
): boolean {
	return (
		MANUAL_LEGACY_LOCAL_KEYS.some((key) => local[key] !== undefined) ||
		MANUAL_LEGACY_SYNC_KEYS.some((key) => sync[key] !== undefined)
	);
}

export async function removeLegacyManualKeys(): Promise<void> {
	await Promise.all([
		browser.storage.local.remove([...MANUAL_LEGACY_LOCAL_KEYS]),
		browser.storage.sync.remove([...MANUAL_LEGACY_SYNC_KEYS]),
	]);
}

function decodeProviderBuckets(
	value: unknown,
	records: Record<string, ManualMappingRecord>,
): void {
	if (!isObject(value)) return;
	for (const provider of ["sonarr", "radarr"] as const) {
		const bucket = value[provider];
		if (!isObject(bucket)) continue;
		for (const [rawKey, rawFacts] of Object.entries(bucket)) {
			const key = legacySourceKey(rawKey);
			if (!key || !isObject(rawFacts)) continue;
			const record = (records[key] ??= { facts: {} });
			const rejectedProviderIds = Array.isArray(rawFacts.rejectedProviderIds)
				? rawFacts.rejectedProviderIds.filter(
						(id): id is number => Number.isSafeInteger(id) && id > 0,
					)
				: [];
			const ignored = rawFacts.ignored === true;
			if (ignored || rejectedProviderIds.length > 0) {
				record.decisions ??= {};
				record.decisions[provider] = legacyDecision(
					provider,
					ignored,
					rejectedProviderIds,
				);
			}
			if (!isObject(rawFacts.mapping)) continue;
			if (provider === "sonarr") {
				const id = parseTvdbIdOrNull(rawFacts.mapping.providerId);
				if (id === null) continue;
				record.facts.tvdbShow = id;
				const season = validSeason(rawFacts.mapping.season);
				if (season !== undefined) {
					record.scopes ??= {};
					record.scopes.tvdbShow = { id, seasons: [season] };
				}
			} else {
				const id = parseTmdbIdOrNull(rawFacts.mapping.providerId);
				if (id !== null) record.facts.tmdbMovie = id;
			}
		}
	}
}

function decodeLegacySeerrTargets(
	value: unknown,
	records: Record<string, ManualMappingRecord>,
): void {
	if (!isObject(value)) return;
	for (const [rawKey, rawTarget] of Object.entries(value)) {
		const key = legacySourceKey(rawKey);
		if (!key || !isObject(rawTarget)) continue;
		const normalized =
			rawTarget.tmdbSeasons === undefined || rawTarget.tmdbSeasons === null
				? normalizeSeerrTarget(rawTarget)
				: normalizeLegacySeerrTarget(rawTarget);
		if (!normalized) continue;
		const record = (records[key] ??= { facts: {} });
		if (normalized.mediaType === "movie") {
			record.facts.tmdbMovie ??= normalized.tmdbId;
		} else {
			record.facts.tmdbShow = normalized.tmdbId;
			if (normalized.seasons?.length) {
				record.scopes ??= {};
				record.scopes.tmdbShow = {
					id: normalized.tmdbId,
					seasons: normalized.seasons,
				};
			} else {
				delete record.scopes?.tmdbShow;
			}
		}
	}
}

function decodeV1Manual(
	local: Record<string, unknown>,
	sync: Record<string, unknown>,
	records: Record<string, ManualMappingRecord>,
): void {
	const overrides = newestV1Entries<V1Override>([
		local[V1_LOCAL_OVERRIDE_KEY],
		sync[V1_SYNC_OVERRIDE_KEY],
	]);
	const ignores = newestV1Entries<V1Ignore>([
		local[V1_LOCAL_IGNORE_KEY],
		sync[V1_SYNC_IGNORE_KEY],
	]);
	for (const rawId of new Set([...overrides.keys(), ...ignores.keys()])) {
		const anilistId = parseAniListIdOrNull(Number(rawId));
		if (anilistId === null || String(anilistId) !== rawId) continue;
		const key = sourceIdentityKey({ source: "anilist", id: anilistId });
		const record = (records[key] ??= { facts: {} });
		const decision = record.decisions?.sonarr;
		if (decision?.ignored || record.facts.tvdbShow !== undefined) continue;
		if (ignores.has(rawId)) {
			record.decisions ??= {};
			record.decisions.sonarr = legacyDecision(
				"sonarr",
				true,
				decision?.rejectedTvdbShow ?? [],
			);
			continue;
		}
		const tvdbId = parseTvdbIdOrNull(overrides.get(rawId)?.tvdbId);
		if (tvdbId !== null) record.facts.tvdbShow = tvdbId;
	}
}

function newestV1Entries<T extends { updatedAt: unknown }>(
	values: readonly unknown[],
): Map<string, T> {
	const entries = new Map<string, T>();
	for (const value of values) {
		if (!isObject(value)) continue;
		for (const [key, entry] of Object.entries(value)) {
			if (!isObject(entry)) continue;
			const candidate = entry as T;
			const updatedAt = validTimestamp(candidate.updatedAt);
			if (updatedAt === null) continue;
			const previous = entries.get(key);
			if (
				!previous ||
				updatedAt >
					(validTimestamp(previous.updatedAt) ?? Number.NEGATIVE_INFINITY)
			) {
				entries.set(key, candidate);
			}
		}
	}
	return entries;
}

function legacyDecision(
	provider: Provider,
	ignored: boolean,
	rejectedProviderIds: readonly number[],
): ManualProviderDecision {
	const decision: ManualProviderDecision = ignored ? { ignored: true } : {};
	if (rejectedProviderIds.length > 0) {
		if (provider === "sonarr") {
			decision.rejectedTvdbShow = rejectedProviderIds as TvdbId[];
		} else {
			decision.rejectedTmdbMovie = rejectedProviderIds as TmdbId[];
		}
	}
	return decision;
}

function legacySourceKey(rawKey: string): string | null {
	const source = parseSourceIdentityKey(rawKey);
	if (source) return sourceIdentityKey(source);
	const anilistId = parseAniListIdOrNull(Number(rawKey));
	return anilistId !== null && rawKey === String(anilistId)
		? sourceIdentityKey({ source: "anilist", id: anilistId })
		: null;
}

function validSeason(value: unknown): number | undefined {
	return Number.isSafeInteger(value) && (value as number) >= 0
		? (value as number)
		: undefined;
}

function validTimestamp(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
