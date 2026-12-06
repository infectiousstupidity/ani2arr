/** Persists shared manual external-ID facts and Arr-only decisions. */

import { browser } from "wxt/browser";
import { storage } from "wxt/utils/storage";
import type { AniListId } from "@/anilist/types";
import type { SourceIdentity } from "@/mapping/source-identity";
import {
	normalizeSourceIdentity,
	parseSourceIdentityKey,
	sourceIdentityKey,
	storageIdentity,
} from "@/mapping/source-identity";
import {
	parseTmdbIdOrNull,
	parseTvdbIdOrNull,
	type TmdbId,
	type TvdbId,
} from "@/providers/schemas";
import type { Provider } from "@/providers/types";
import { createStorageReadCache } from "@/shared/storage-read-cache";
import {
	createMappingRecord,
	type MappingStore,
	type ManualMappingRecord,
	type ManualProviderDecision,
} from "./mapping-record";
import { normalizeSeasonNumbers } from "./season-numbers";
import { normalizeSeerrTarget, type SeerrTarget } from "./types";
import {
	decodeLegacyManualStore,
	hasLegacyManualData,
	MANUAL_LEGACY_LOCAL_KEYS,
	MANUAL_LEGACY_SYNC_KEYS,
	removeLegacyManualKeys,
} from "./manual-migration";

export type ManualMapping = {
	providerId: number;
};

export type ManualRecord = {
	anilistId: AniListId;
	record: ManualMappingRecord;
};

const MANUAL_KEY = "mapping:manual";

const manualMappings = storage.defineItem<MappingStore<ManualMappingRecord>>(
	"local:mapping:manual",
	{ fallback: { version: 1, records: {} } },
);

type ManualStoreState = {
	store: MappingStore<ManualMappingRecord>;
	hasLegacyData: boolean;
};

// Decoded once per context; treat as read-only and clone before mutating.
const manualStateCache = createStorageReadCache<ManualStoreState>({
	keys: {
		local: [MANUAL_KEY, ...MANUAL_LEGACY_LOCAL_KEYS],
		sync: [...MANUAL_LEGACY_SYNC_KEYS],
	},
	load: loadManualStoreState,
});

let writes: Promise<void> = Promise.resolve();

export async function getManualLayerRecord(
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): Promise<ManualMappingRecord | null> {
	const source = normalizeSourceIdentity(identity);
	const { store } = await readManualStoreState();
	const canonical =
		store.records[sourceIdentityKey(storageIdentity(source, anilistId))];
	const alias = store.records[sourceIdentityKey(source)];
	if (canonical && alias && canonical !== alias) {
		return mergeManualRecords(canonical, alias);
	}
	const record = canonical ?? alias;
	return record ? structuredClone(record) : null;
}

export async function listAniListManualLayers(): Promise<ManualRecord[]> {
	const { store } = await readManualStoreState();
	return Object.entries(store.records).flatMap(([rawKey, record]) => {
		const identity = parseSourceIdentityKey(rawKey);
		return identity?.source === "anilist"
			? [{ anilistId: identity.id, record: structuredClone(record) }]
			: [];
	});
}

export async function readManualRecords(): Promise<
	(key: string) => ManualMappingRecord | undefined
> {
	const { store } = await readManualStoreState();
	return (key) =>
		Object.hasOwn(store.records, key) ? store.records[key] : undefined;
}

export async function setManualMapping(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	mapping: ManualMapping,
	anilistId?: AniListId,
): Promise<void> {
	const providerId =
		provider === "sonarr"
			? parseTvdbIdOrNull(mapping.providerId)
			: parseTmdbIdOrNull(mapping.providerId);
	if (providerId === null) throw new Error("Invalid manual mapping target.");

	await updateManualStore((store) => {
		const record = getMutableRecord(store, identity, anilistId);
		if (provider === "sonarr") {
			record.facts.tvdbShow = providerId as TvdbId;
			delete record.conflicts?.tvdbShow;
			delete record.scopes?.tvdbShow;
		} else {
			record.facts.tmdbMovie = providerId as TmdbId;
			delete record.conflicts?.tmdbMovie;
		}
		const previous = record.decisions?.[provider];
		const rejected = rejectedIds(previous, provider).filter(
			(id) => id !== providerId,
		);
		setDecision(record, provider, decisionWithRejected(provider, rejected));
	});
}

export async function clearManualMapping(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): Promise<void> {
	await updateManualStore((store) => {
		const record = getExistingMutableRecord(store, identity, anilistId);
		if (!record) return;
		if (provider === "sonarr") {
			delete record.facts.tvdbShow;
			delete record.conflicts?.tvdbShow;
			delete record.scopes?.tvdbShow;
		} else {
			delete record.facts.tmdbMovie;
			delete record.conflicts?.tmdbMovie;
		}
		removeEmptyRecord(store, identity, anilistId);
	});
}

export async function setIgnored(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): Promise<void> {
	await updateManualStore((store) => {
		const record = getMutableRecord(store, identity, anilistId);
		const rejectedProviderIds = rejectedIds(
			record.decisions?.[provider],
			provider,
		);
		setDecision(record, provider, {
			ignored: true,
			...decisionWithRejected(provider, rejectedProviderIds),
		});
	});
}

export async function clearIgnored(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): Promise<void> {
	await updateManualStore((store) => {
		const record = getExistingMutableRecord(store, identity, anilistId);
		if (!record?.decisions?.[provider]?.ignored) return;
		const rejectedProviderIds = rejectedIds(
			record.decisions[provider],
			provider,
		);
		setDecision(
			record,
			provider,
			rejectedProviderIds.length > 0
				? decisionWithRejected(provider, rejectedProviderIds)
				: undefined,
		);
		removeEmptyRecord(store, identity, anilistId);
	});
}

export async function rejectAutoCandidate(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	providerId: number,
	anilistId?: AniListId,
): Promise<void> {
	const parsedProviderId =
		provider === "sonarr"
			? parseTvdbIdOrNull(providerId)
			: parseTmdbIdOrNull(providerId);
	if (parsedProviderId === null)
		throw new Error("Invalid rejected candidate ID.");

	await updateManualStore((store) => {
		const record = getMutableRecord(store, identity, anilistId);
		const previous = record.decisions?.[provider];
		const rejectedProviderIds = rejectedIds(previous, provider);
		if (rejectedProviderIds.includes(parsedProviderId)) return;
		setDecision(record, provider, {
			...(previous?.ignored ? { ignored: true as const } : {}),
			...decisionWithRejected(provider, [
				...rejectedProviderIds,
				parsedProviderId,
			]),
		});
	});
}

export async function clearRejectedAutoCandidate(
	provider: Provider,
	identity: SourceIdentity | AniListId,
	providerId: number,
	anilistId?: AniListId,
): Promise<void> {
	const parsedProviderId =
		provider === "sonarr"
			? parseTvdbIdOrNull(providerId)
			: parseTmdbIdOrNull(providerId);
	if (parsedProviderId === null)
		throw new Error("Invalid rejected candidate ID.");

	await updateManualStore((store) => {
		const record = getExistingMutableRecord(store, identity, anilistId);
		const previous = record?.decisions?.[provider];
		const previousRejected = rejectedIds(previous, provider);
		if (!record || !previousRejected.includes(parsedProviderId)) return;
		const rejectedProviderIds = previousRejected.filter(
			(id) => id !== parsedProviderId,
		);
		setDecision(record, provider, {
			...(previous?.ignored ? { ignored: true as const } : {}),
			...decisionWithRejected(provider, rejectedProviderIds),
		});
		removeEmptyRecord(store, identity, anilistId);
	});
}

export async function setManualSeerrTarget(
	identity: SourceIdentity | AniListId,
	target: SeerrTarget,
	anilistId?: AniListId,
): Promise<void> {
	const normalized = normalizeSeerrTarget(target);
	if (!normalized) throw new Error("Invalid Seerr target.");

	await updateManualStore((store) => {
		const record = getMutableRecord(store, identity, anilistId);
		if (normalized.mediaType === "movie") {
			record.facts.tmdbMovie = normalized.tmdbId;
			delete record.conflicts?.tmdbMovie;
			return;
		}

		record.facts.tmdbShow = normalized.tmdbId;
		delete record.conflicts?.tmdbShow;
		setTmdbShowScope(record, normalized);
	});
}

export async function clearManualSeerrTarget(
	identity: SourceIdentity | AniListId,
	mediaType: "movie" | "tv",
	anilistId?: AniListId,
): Promise<void> {
	await updateManualStore((store) => {
		const record = getExistingMutableRecord(store, identity, anilistId);
		if (!record) return;
		if (mediaType === "movie") {
			delete record.facts.tmdbMovie;
			delete record.conflicts?.tmdbMovie;
		} else {
			delete record.facts.tmdbShow;
			delete record.conflicts?.tmdbShow;
			delete record.scopes?.tmdbShow;
		}
		removeEmptyRecord(store, identity, anilistId);
	});
}

export async function migrateManualStore(): Promise<void> {
	await updateManualStore(() => {});
}

/** True when some record is keyed by a non-AniList source and may need consolidation. */
export async function hasManualAliasRecords(): Promise<boolean> {
	const { store } = await readManualStoreState();
	return Object.keys(store.records).some((key) => !key.startsWith("anilist:"));
}

export async function consolidateManualAliases(
	aliasesByAniListId: ReadonlyMap<AniListId, SourceIdentity[]>,
): Promise<void> {
	await updateManualStore((store) => {
		for (const [anilistId, aliases] of aliasesByAniListId) {
			const canonicalKey = sourceIdentityKey({
				source: "anilist",
				id: anilistId,
			});
			let canonical = store.records[canonicalKey];
			for (const alias of aliases.toSorted((left, right) =>
				sourceIdentityKey(left).localeCompare(sourceIdentityKey(right)),
			)) {
				const aliasKey = sourceIdentityKey(alias);
				const aliasRecord = store.records[aliasKey];
				if (!aliasRecord) continue;
				canonical = mergeManualRecords(canonical, aliasRecord);
				delete store.records[aliasKey];
			}
			if (canonical) store.records[canonicalKey] = canonical;
		}
	});
}

export async function clearManualFacts(): Promise<void> {
	const next = writes
		.catch(() => {})
		.then(async () => {
			const store: MappingStore<ManualMappingRecord> = {
				version: 1,
				records: {},
			};
			await manualMappings.setValue(store);
			await removeLegacyManualKeys();
			manualStateCache.prime({ store, hasLegacyData: false });
		});
	writes = next.then(
		() => {},
		() => {},
	);
	await next;
}

async function updateManualStore(
	update: (store: MappingStore<ManualMappingRecord>) => void,
): Promise<void> {
	const next = writes
		.catch(() => {})
		.then(async () => {
			const state = await readManualStoreState();
			const store = structuredClone(state.store);
			const before = JSON.stringify(store);
			update(store);
			if (!state.hasLegacyData && JSON.stringify(store) === before) return;
			try {
				await manualMappings.setValue(store);
				await removeLegacyManualKeys();
			} catch (error) {
				manualStateCache.clear();
				throw error;
			}
			// Match what a fresh read decodes (normalized records).
			manualStateCache.prime({
				store: cloneMappingStore(store),
				hasLegacyData: false,
			});
		});
	writes = next.then(
		() => {},
		() => {},
	);
	await next;
}

function readManualStoreState(): Promise<ManualStoreState> {
	return manualStateCache.read();
}

async function loadManualStoreState(): Promise<ManualStoreState> {
	const [local, sync] = await readManualStorage();
	const current = local[MANUAL_KEY];
	const isCurrent = isMappingStore(current);
	return {
		store: isCurrent
			? cloneMappingStore(current)
			: decodeLegacyManualStore(current, local, sync),
		hasLegacyData: !isCurrent || hasLegacyManualData(local, sync),
	};
}

function readManualStorage() {
	return Promise.all([
		browser.storage.local.get([MANUAL_KEY, ...MANUAL_LEGACY_LOCAL_KEYS]),
		browser.storage.sync.get([...MANUAL_LEGACY_SYNC_KEYS]),
	]);
}

function mergeManualRecords(
	canonical: ManualMappingRecord | undefined,
	alias: ManualMappingRecord,
): ManualMappingRecord {
	if (!canonical) return structuredClone(alias);
	const merged = structuredClone(canonical);
	for (const slot of ["tmdbMovie", "tmdbShow", "tvdbShow"] as const) {
		if (
			merged.facts[slot] === undefined &&
			merged.conflicts?.[slot] === undefined
		) {
			copySlot(merged, alias, slot);
		} else if (
			slot !== "tmdbMovie" &&
			merged.scopes?.[slot] === undefined &&
			merged.facts[slot] === alias.facts[slot] &&
			alias.scopes?.[slot] !== undefined
		) {
			merged.scopes ??= {};
			Object.assign(merged.scopes, {
				[slot]: structuredClone(alias.scopes[slot]),
			});
		}
	}
	for (const provider of ["sonarr", "radarr"] as const) {
		if (merged.decisions?.[provider] === undefined) {
			setDecision(
				merged,
				provider,
				structuredClone(alias.decisions?.[provider]),
			);
		}
	}
	return merged;
}

function copySlot(
	target: ManualMappingRecord,
	source: ManualMappingRecord,
	slot: "tmdbMovie" | "tmdbShow" | "tvdbShow",
): void {
	const fact = source.facts[slot];
	if (fact !== undefined) Object.assign(target.facts, { [slot]: fact });
	const conflict = source.conflicts?.[slot];
	if (conflict !== undefined) {
		target.conflicts ??= {};
		Object.assign(target.conflicts, { [slot]: structuredClone(conflict) });
	}
	if (slot !== "tmdbMovie") {
		const scope = source.scopes?.[slot];
		if (scope) {
			target.scopes ??= {};
			Object.assign(target.scopes, { [slot]: structuredClone(scope) });
		}
	}
}

function setTmdbShowScope(
	record: ManualMappingRecord,
	target: Extract<SeerrTarget, { mediaType: "tv" }>,
): void {
	const seasons = normalizeSeasonNumbers(target.seasons ?? []);
	if (seasons.length > 0) {
		record.scopes ??= {};
		record.scopes.tmdbShow = { id: target.tmdbId, seasons };
	} else {
		delete record.scopes?.tmdbShow;
	}
}

function setDecision(
	record: ManualMappingRecord,
	provider: Provider,
	decision: ManualProviderDecision | undefined,
): void {
	if (
		decision &&
		(decision.ignored ||
			decision.rejectedTvdbShow?.length ||
			decision.rejectedTmdbMovie?.length)
	) {
		record.decisions ??= {};
		record.decisions[provider] = decision;
		return;
	}
	delete record.decisions?.[provider];
	if (record.decisions && Object.keys(record.decisions).length === 0) {
		delete record.decisions;
	}
}

function rejectedIds(
	decision: ManualProviderDecision | undefined,
	provider: Provider,
): number[] {
	return provider === "sonarr"
		? (decision?.rejectedTvdbShow ?? [])
		: (decision?.rejectedTmdbMovie ?? []);
}

function decisionWithRejected(
	provider: Provider,
	ids: readonly number[],
): ManualProviderDecision {
	if (ids.length === 0) return {};
	return provider === "sonarr"
		? { rejectedTvdbShow: ids as TvdbId[] }
		: { rejectedTmdbMovie: ids as TmdbId[] };
}

function getMutableRecord(
	store: MappingStore<ManualMappingRecord>,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): ManualMappingRecord {
	const key = recordKey(identity, anilistId);
	consolidateIdentityAlias(store, identity, anilistId);
	return (store.records[key] ??= emptyRecord());
}

function getExistingMutableRecord(
	store: MappingStore<ManualMappingRecord>,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): ManualMappingRecord | undefined {
	consolidateIdentityAlias(store, identity, anilistId);
	return store.records[recordKey(identity, anilistId)];
}

function consolidateIdentityAlias(
	store: MappingStore<ManualMappingRecord>,
	identity: SourceIdentity | AniListId,
	anilistId: AniListId | undefined,
): void {
	if (anilistId === undefined) return;
	const sourceKey = sourceIdentityKey(normalizeSourceIdentity(identity));
	const canonicalKey = recordKey(identity, anilistId);
	if (sourceKey === canonicalKey) return;
	const alias = store.records[sourceKey];
	if (!alias) return;
	store.records[canonicalKey] = mergeManualRecords(
		store.records[canonicalKey],
		alias,
	);
	delete store.records[sourceKey];
}

function removeEmptyRecord(
	store: MappingStore<ManualMappingRecord>,
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): void {
	const key = recordKey(identity, anilistId);
	const record = store.records[key];
	if (record && isEmptyRecord(record)) delete store.records[key];
}

function recordKey(
	identity: SourceIdentity | AniListId,
	anilistId?: AniListId,
): string {
	return sourceIdentityKey(
		storageIdentity(normalizeSourceIdentity(identity), anilistId),
	);
}

function emptyRecord(): ManualMappingRecord {
	return { facts: {} };
}

function isEmptyRecord(record: ManualMappingRecord): boolean {
	return (
		Object.keys(record.facts).length === 0 &&
		!Object.values(record.conflicts ?? {}).some(Boolean) &&
		!Object.values(record.scopes ?? {}).some(Boolean) &&
		!Object.values(record.decisions ?? {}).some(Boolean)
	);
}

function isMappingStore(
	value: unknown,
): value is MappingStore<ManualMappingRecord> {
	return isObject(value) && value.version === 1 && isObject(value.records);
}

function cloneMappingStore(
	store: MappingStore<ManualMappingRecord>,
): MappingStore<ManualMappingRecord> {
	const records: Record<string, ManualMappingRecord> = {};
	for (const [key, record] of Object.entries(store.records)) {
		if (parseSourceIdentityKey(key) === null || !isObject(record)) continue;
		records[key] = normalizeManualRecord(record as ManualMappingRecord);
	}
	return { version: 1, records };
}

function normalizeManualRecord(
	record: ManualMappingRecord,
): ManualMappingRecord {
	const layer = decodeCurrentMappingRecord(record);
	const decisions = isObject(record.decisions)
		? {
				...decodeDecision("sonarr", record.decisions.sonarr),
				...decodeDecision("radarr", record.decisions.radarr),
			}
		: {};
	return {
		...layer,
		...(Object.keys(decisions).length > 0 ? { decisions } : {}),
	};
}

function decodeCurrentMappingRecord(record: Record<string, unknown>) {
	const facts = isObject(record.facts) ? record.facts : {};
	const conflicts = isObject(record.conflicts) ? record.conflicts : {};
	const scopes = isObject(record.scopes) ? record.scopes : {};
	const tmdbMovie = [
		facts.tmdbMovie,
		...(Array.isArray(conflicts.tmdbMovie) ? conflicts.tmdbMovie : []),
	].flatMap((value) => {
		const id = parseTmdbIdOrNull(value);
		return id === null ? [] : [id];
	});
	const tmdbShow = decodeShowCandidates(
		facts.tmdbShow,
		conflicts.tmdbShow,
		scopes.tmdbShow,
		parseTmdbIdOrNull,
	);
	const tvdbShow = decodeShowCandidates(
		facts.tvdbShow,
		conflicts.tvdbShow,
		scopes.tvdbShow,
		parseTvdbIdOrNull,
	);
	return createMappingRecord({ tmdbMovie, tmdbShow, tvdbShow });
}

function decodeShowCandidates<TId extends number>(
	fact: unknown,
	conflict: unknown,
	scope: unknown,
	parseId: (value: unknown) => TId | null,
): Array<{ id: TId; seasons?: number[] }> {
	const raw = [fact, ...(Array.isArray(conflict) ? conflict : [])];
	return raw.flatMap((value) => {
		const candidate: Record<string, unknown> = isObject(value)
			? value
			: { id: value };
		const id = parseId(candidate.id);
		if (id === null) return [];
		const matchedScope: Record<string, unknown> =
			isObject(scope) && parseId(scope.id) === id ? scope : candidate;
		const seasons = validSeasons(matchedScope.seasons);
		return [{ id, ...(seasons?.length ? { seasons } : {}) }];
	});
}

function decodeDecision(
	provider: Provider,
	value: unknown,
): Partial<Record<Provider, ManualProviderDecision>> {
	if (!isObject(value)) return {};
	const rawRejected =
		provider === "sonarr" ? value.rejectedTvdbShow : value.rejectedTmdbMovie;
	const rejected = Array.isArray(rawRejected)
		? rawRejected.flatMap((rawId) => {
				const id =
					provider === "sonarr"
						? parseTvdbIdOrNull(rawId)
						: parseTmdbIdOrNull(rawId);
				return id === null ? [] : [id];
			})
		: [];
	const decision: ManualProviderDecision = {
		...(value.ignored === true ? { ignored: true } : {}),
		...decisionWithRejected(provider, rejected),
	};
	return Object.keys(decision).length > 0 ? { [provider]: decision } : {};
}

function validSeasons(value: unknown): number[] | undefined {
	return Array.isArray(value)
		? value.flatMap((season) => {
				const valid = validSeason(season);
				return valid === undefined ? [] : [valid];
			})
		: undefined;
}

function validSeason(value: unknown): number | undefined {
	return Number.isSafeInteger(value) && (value as number) >= 0
		? (value as number)
		: undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
