/** Sonarr provider-domain library snapshot cache and TVDB lookup helpers. */
// src/providers/sonarr/library.ts

import {
	getProviderConnectionScope,
	sameProviderCredentials,
} from "@/providers/settings/provider-connection.validation";
import { KeyedTaskQueue } from "@/shared/cache/keyed-task-queue";
import {
	createTtlCache,
	type CacheHit,
	type CacheWriteOptions,
	type TtlCache,
} from "@/shared/cache/ttl-cache";
import { logError, normalizeError } from "@/shared/errors/error-utils";
import type { TvdbId } from "../schemas";
import type { ProviderCredentials } from "../types";
import type { SonarrClient } from "./client";
import type {
	SonarrLookupSeries,
	SonarrSeries,
	SonarrSeriesSnapshot,
} from "./types";

const CACHE_KEY = "series";
const CACHE_TTL = {
	normal: { staleMs: 60 * 60 * 1000, hardMs: 24 * 60 * 60 * 1000 },
	error: { staleMs: 5 * 60 * 1000, hardMs: 10 * 60 * 1000 },
};

const defaultCache = createTtlCache<SonarrSeriesSnapshot[]>(
	"sonarr:series-snapshots",
);

export type LibraryUnknownReason = "library-check-failed";

export interface SonarrSeriesLibraryStatus {
	provider: "sonarr";
	providerId: TvdbId;
	isInLibrary: boolean | null;
	series?: SonarrSeriesSnapshot | SonarrSeries | SonarrLookupSeries;
	libraryUnknownReason?: LibraryUnknownReason;
}

type SeriesCheck = {
	scope: string;
	id: TvdbId;
	newer?: SonarrSeriesSnapshot | null;
};

export class SonarrLibrary {
	private readonly pendingChecks = new Set<SeriesCheck>();
	private readonly memoryCache = new Map<
		string,
		CacheHit<SonarrSeriesSnapshot[]>
	>();
	private readonly cacheQueue = new KeyedTaskQueue();
	private readonly refreshes = new Map<
		string,
		{
			promise: Promise<SonarrSeriesSnapshot[]>;
			priorChecks: Set<SeriesCheck>;
			mutations: Map<TvdbId, SonarrSeriesSnapshot | null>;
		}
	>();
	private cacheGeneration = 0;
	// Undefined means no credential transition has been installed yet.
	private activeCredentials: ProviderCredentials | null | undefined;
	private clearPromise: Promise<void> | null = null;

	public constructor(
		private readonly client: SonarrClient,
		private readonly cache: TtlCache<SonarrSeriesSnapshot[]> = defaultCache,
		private readonly onSnapshotsChanged?: () => Promise<void> | void,
	) {}

	public async getSeriesSnapshots(
		credentials: ProviderCredentials,
	): Promise<SonarrSeriesSnapshot[]> {
		const generation = this.cacheGeneration;
		this.assertCurrent(generation, credentials);
		if (this.clearPromise) await this.clearPromise;
		this.assertCurrent(generation, credentials);

		const scope = getProviderConnectionScope(credentials);
		const memory = this.getUnexpiredMemory(scope);
		const cached =
			memory ??
			(await this.cacheQueue.run(scope, async () => {
				this.assertCurrent(generation, credentials);
				const current = this.getUnexpiredMemory(scope);
				if (current) return current;

				this.memoryCache.delete(scope);
				const stored = await this.cache.read(`${CACHE_KEY}:${scope}`);
				this.assertCurrent(generation, credentials);
				if (stored) {
					this.memoryCache.set(scope, stored);
				}
				return stored;
			}));
		this.assertCurrent(generation, credentials);
		if (!cached) {
			const snapshots = await this.refreshSeriesSnapshots(credentials);
			this.assertCurrent(generation, credentials);
			return snapshots;
		}

		if (Date.now() >= cached.staleAt) {
			// Stale cache is good enough for status; refresh quietly for the next read.
			void this.refreshSeriesSnapshots(credentials).catch(() => {});
		}
		return cached.value;
	}

	public async refreshSeriesSnapshots(
		credentials: ProviderCredentials,
	): Promise<SonarrSeriesSnapshot[]> {
		const generation = this.cacheGeneration;
		this.assertCurrent(generation, credentials);
		if (this.clearPromise) await this.clearPromise;
		this.assertCurrent(generation, credentials);

		const scope = getProviderConnectionScope(credentials);
		const existingRefresh = this.refreshes.get(scope);
		if (existingRefresh) {
			try {
				return await existingRefresh.promise;
			} finally {
				this.assertCurrent(generation, credentials);
			}
		}

		const cacheKey = `${CACHE_KEY}:${scope}`;
		let changed = false;
		const refresh = {
			priorChecks: new Set(
				[...this.pendingChecks].filter((check) => check.scope === scope),
			),
			mutations: new Map<TvdbId, SonarrSeriesSnapshot | null>(),
			promise: Promise.resolve().then(async () => {
				this.assertCurrent(generation, credentials);
				const result = await this.client
					.getAllSeries(credentials)
					.then((series) => ({
						snapshots: series.map((item) => toSonarrSeriesSnapshot(item)),
					}))
					.catch((error: unknown) => ({ error }));

				this.assertCurrent(generation, credentials);
				return this.cacheQueue.run(scope, async () => {
					this.assertCurrent(generation, credentials);
					const cached =
						this.getUnexpiredMemory(scope) ?? (await this.cache.read(cacheKey));
					this.assertCurrent(generation, credentials);

					try {
						if ("error" in result) throw result.error;
						let { snapshots } = result;
						if (refresh.mutations.size > 0) {
							const byId = new Map(
								snapshots.map((item) => [item.tvdbId, item]),
							);
							for (const [id, snapshot] of refresh.mutations) {
								if (snapshot) byId.set(id, snapshot);
								else byId.delete(id);
							}
							snapshots = [...byId.values()];
						}
						const written = await this.writeSnapshots(
							scope,
							snapshots,
							CACHE_TTL.normal,
							generation,
						);
						this.assertCurrent(generation, credentials);
						for (const check of refresh.priorChecks) {
							check.newer =
								snapshots.find((item) => item.tvdbId === check.id) ?? null;
						}
						changed =
							written &&
							JSON.stringify(cached?.value ?? []) !== JSON.stringify(snapshots);
						return snapshots;
					} catch (error) {
						this.assertCurrent(generation, credentials);
						const normalized = normalizeError(error);
						logError(normalized, "SonarrLibrary:refreshSeriesSnapshots");
						if (!cached) throw normalized;
						const ttl = {
							...CACHE_TTL.error,
							meta: { lastErrorCode: normalized.code },
						};
						await this.writeSnapshots(
							scope,
							cached.value,
							ttl,
							generation,
						).catch((storageError: unknown) => {
							logError(
								normalizeError(storageError),
								"SonarrLibrary:persistErrorTtl",
							);
						});
						this.assertCurrent(generation, credentials);
						return cached.value;
					}
				});
			}),
		};
		this.refreshes.set(scope, refresh);

		let snapshots: SonarrSeriesSnapshot[];
		try {
			snapshots = await refresh.promise;
		} finally {
			if (this.refreshes.get(scope) === refresh) this.refreshes.delete(scope);
			this.assertCurrent(generation, credentials);
		}

		// Notify after releasing the queue and coalesced refresh, so callbacks can re-enter.
		if (changed) {
			try {
				await this.onSnapshotsChanged?.();
			} catch (error) {
				logError(normalizeError(error), "SonarrLibrary:snapshotChanged");
			}
		}
		this.assertCurrent(generation, credentials);
		return snapshots;
	}

	public async getSeriesLibraryStatusByTvdbId(input: {
		tvdbId: TvdbId;
		credentials: ProviderCredentials;
		forceVerify?: boolean;
		onCacheChanged?: () => Promise<void> | void;
	}): Promise<SonarrSeriesLibraryStatus> {
		const { credentials, tvdbId, onCacheChanged } = input;
		const generation = this.cacheGeneration;
		const unknown: SonarrSeriesLibraryStatus = {
			provider: "sonarr",
			providerId: tvdbId,
			isInLibrary: null,
			libraryUnknownReason: "library-check-failed",
		};
		if (!this.isCurrent(generation, credentials)) return unknown;
		if (input.forceVerify !== true) {
			try {
				const snapshots = await this.getSeriesSnapshots(credentials);
				if (!this.isCurrent(generation, credentials)) return unknown;
				const series = snapshots.find((item) => item.tvdbId === tvdbId);
				return {
					provider: "sonarr",
					providerId: tvdbId,
					isInLibrary: series !== undefined,
					...(series ? { series } : {}),
				};
			} catch {
				return unknown;
			}
		}

		const check: SeriesCheck = {
			scope: getProviderConnectionScope(credentials),
			id: tvdbId,
		};
		this.pendingChecks.add(check);
		try {
			let liveSeries: SonarrSeries | null;
			try {
				liveSeries = await this.client.findSeriesByTvdbId(tvdbId, credentials);
			} catch (error) {
				logError(normalizeError(error), `SonarrLibrary:check:${tvdbId}`);
				return unknown;
			}

			if (!this.pendingChecks.has(check)) return unknown;
			let lookupSeries: SonarrLookupSeries | null = null;
			if (!liveSeries) {
				try {
					lookupSeries = await this.client.lookupSeriesByTvdbId(
						tvdbId,
						credentials,
					);
				} catch (error) {
					logError(normalizeError(error), `SonarrLibrary:lookup:${tvdbId}`);
				}
			}

			if (!this.pendingChecks.has(check)) return unknown;
			const snapshot = liveSeries ? toSonarrSeriesSnapshot(liveSeries) : null;
			try {
				const changed = await this.mutateSnapshots(
					credentials,
					tvdbId,
					snapshot,
					check,
				);
				if (changed) {
					await onCacheChanged?.();
				}
			} catch (error) {
				logError(normalizeError(error), `SonarrLibrary:cache:${tvdbId}`);
			}

			if (
				!this.pendingChecks.has(check) ||
				(check.newer !== undefined &&
					JSON.stringify(check.newer) !== JSON.stringify(snapshot))
			)
				return unknown;
			const series = liveSeries ?? lookupSeries;
			return {
				provider: "sonarr",
				providerId: tvdbId,
				isInLibrary: liveSeries !== null,
				...(series ? { series } : {}),
			};
		} finally {
			this.pendingChecks.delete(check);
		}
	}

	public upsertSeriesSnapshot(
		snapshot: SonarrSeriesSnapshot,
		credentials: ProviderCredentials,
	): Promise<boolean> {
		return this.mutateSnapshots(credentials, snapshot.tvdbId, snapshot);
	}

	public removeSeriesSnapshot(
		tvdbId: TvdbId,
		credentials: ProviderCredentials,
	): Promise<boolean> {
		return this.mutateSnapshots(credentials, tvdbId, null);
	}

	public captureCacheGuard(): (credentials?: ProviderCredentials) => boolean {
		const generation = this.cacheGeneration;
		return (credentials) =>
			credentials === undefined
				? generation === this.cacheGeneration
				: this.isCurrent(generation, credentials);
	}

	public async clearSeriesSnapshotCache(
		nextCredentials?: ProviderCredentials | null,
	): Promise<void> {
		if (nextCredentials !== undefined) {
			this.activeCredentials = nextCredentials && { ...nextCredentials };
		}
		if (nextCredentials !== undefined || !this.clearPromise) {
			this.cacheGeneration += 1;
		}
		this.pendingChecks.clear();
		if (this.clearPromise) return this.clearPromise;
		this.memoryCache.clear();
		this.refreshes.clear();

		// Finish outstanding storage operations before removing persisted snapshots.
		const clearPromise = this.cacheQueue
			.drain()
			.then(() => this.cache.clear())
			.finally(() => {
				this.clearPromise = null;
			});
		this.clearPromise = clearPromise;
		return clearPromise;
	}

	private async mutateSnapshots(
		credentials: ProviderCredentials,
		id: TvdbId,
		snapshot: SonarrSeriesSnapshot | null,
		check?: SeriesCheck,
	): Promise<boolean> {
		const generation = this.cacheGeneration;
		if (!this.isCurrent(generation, credentials)) return false;
		const scope = getProviderConnectionScope(credentials);
		// Concurrent reads can still use a matching result. An explicit write
		// invalidates every older check for this title.
		if (check?.newer !== undefined) return false;
		for (const pending of this.pendingChecks) {
			if (pending === check) break;
			if (pending.scope !== scope || pending.id !== id) continue;
			if (check) pending.newer = snapshot;
			else this.pendingChecks.delete(pending);
		}

		if (this.clearPromise) await this.clearPromise;
		if (!this.isCurrent(generation, credentials)) return false;

		const cacheKey = `${CACHE_KEY}:${scope}`;
		const changed = await this.cacheQueue.run(scope, async () => {
			if (!this.isCurrent(generation, credentials)) return false;
			if (
				check &&
				(!this.pendingChecks.has(check) || check.newer !== undefined)
			)
				return false;
			// Correct pending downloads even without a cached library.
			const refresh = this.refreshes.get(scope);
			if (refresh && (!check || !refresh.priorChecks.has(check)))
				refresh.mutations.set(id, snapshot);

			const cached =
				this.getUnexpiredMemory(scope) ?? (await this.cache.read(cacheKey));
			if (!cached || !this.isCurrent(generation, credentials)) return false;
			const current = cached.value;
			const index = current.findIndex((item) => item.tvdbId === id);
			let next: SonarrSeriesSnapshot[] | undefined;
			if (snapshot) {
				if (index === -1) next = [...current, snapshot];
				else if (JSON.stringify(current[index]) !== JSON.stringify(snapshot)) {
					next = current.with(index, snapshot);
				}
			} else if (index !== -1) {
				next = current.filter((item) => item.tvdbId !== id);
			}

			if (!next) return false;
			// Keep a confirmed correction even if persistence fails. A single
			// title cannot extend the lifetime of the entire library.
			this.memoryCache.set(scope, { ...cached, value: next });
			const now = Date.now();
			await this.cache.write(cacheKey, next, {
				staleMs: Math.max(0, cached.staleAt - now),
				hardMs: Math.max(0, cached.expiresAt - now),
				...(cached.meta ? { meta: cached.meta } : {}),
			});
			if (!this.isCurrent(generation, credentials)) return false;
			return true;
		});
		return changed && this.isCurrent(generation, credentials);
	}

	private isCurrent(
		generation: number,
		credentials: ProviderCredentials,
	): boolean {
		return (
			generation === this.cacheGeneration &&
			(this.activeCredentials === undefined ||
				sameProviderCredentials(this.activeCredentials, credentials))
		);
	}

	private assertCurrent(
		generation: number,
		credentials: ProviderCredentials,
	): void {
		if (!this.isCurrent(generation, credentials)) {
			throw new Error("Library snapshot operation was superseded.");
		}
	}

	private getUnexpiredMemory(
		scope: string,
	): CacheHit<SonarrSeriesSnapshot[]> | undefined {
		const memory = this.memoryCache.get(scope);
		return memory && Date.now() < memory.expiresAt ? memory : undefined;
	}

	private async writeSnapshots(
		scope: string,
		value: SonarrSeriesSnapshot[],
		options: CacheWriteOptions,
		generation: number,
	): Promise<boolean> {
		if (generation !== this.cacheGeneration) return false;
		await this.cache.write(`${CACHE_KEY}:${scope}`, value, options);
		if (generation !== this.cacheGeneration) return false;

		const now = Date.now();
		this.memoryCache.set(scope, {
			value,
			stale: false,
			staleAt: now + options.staleMs,
			expiresAt: now + (options.hardMs ?? options.staleMs * 4),
			...(options.meta ? { meta: options.meta } : {}),
		});
		return true;
	}
}

export function toSonarrSeriesSnapshot(
	series: SonarrSeries,
): SonarrSeriesSnapshot {
	const alternateTitles = series.alternateTitles
		?.map((entry) => entry.title?.trim())
		.filter((title): title is string => !!title);

	const snapshot: SonarrSeriesSnapshot = {
		id: series.id,
		tvdbId: series.tvdbId,
		title: series.title,
		titleSlug: series.titleSlug,
	};

	if (alternateTitles !== undefined) snapshot.alternateTitles = alternateTitles;
	if (series.status !== undefined) snapshot.status = series.status;

	if (series.statistics) {
		snapshot.statistics = {};
		if (series.statistics.episodeCount !== undefined) {
			snapshot.statistics.episodeCount = series.statistics.episodeCount;
		}
		if (series.statistics.episodeFileCount !== undefined) {
			snapshot.statistics.episodeFileCount = series.statistics.episodeFileCount;
		}
		if (series.statistics.totalEpisodeCount !== undefined) {
			snapshot.statistics.totalEpisodeCount =
				series.statistics.totalEpisodeCount;
		}
	}

	return snapshot;
}
