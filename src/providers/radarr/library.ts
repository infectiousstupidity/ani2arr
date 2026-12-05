/** Radarr provider-domain library snapshot cache and TMDB lookup helpers. */
// src/providers/radarr/library.ts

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
import type { TmdbId } from "../schemas";
import type { ProviderCredentials } from "../types";
import type { RadarrClient } from "./client";
import type {
	RadarrLookupMovie,
	RadarrMovie,
	RadarrMovieSnapshot,
} from "./types";

const CACHE_KEY = "movies";
const CACHE_TTL = {
	normal: { staleMs: 60 * 60 * 1000, hardMs: 24 * 60 * 60 * 1000 },
	error: { staleMs: 5 * 60 * 1000, hardMs: 10 * 60 * 1000 },
};

const defaultCache = createTtlCache<RadarrMovieSnapshot[]>(
	"radarr:movie-snapshots",
);

export type LibraryUnknownReason = "library-check-failed";

export interface RadarrMovieLibraryStatus {
	provider: "radarr";
	providerId: TmdbId;
	isInLibrary: boolean | null;
	movie?: RadarrMovieSnapshot | RadarrMovie | RadarrLookupMovie;
	libraryUnknownReason?: LibraryUnknownReason;
}

export class RadarrLibrary {
	private readonly memoryCache = new Map<
		string,
		CacheHit<RadarrMovieSnapshot[]>
	>();
	private readonly cacheQueue = new KeyedTaskQueue();
	private readonly refreshes = new Map<
		string,
		{
			promise: Promise<RadarrMovieSnapshot[]>;
			mutations: Map<TmdbId, RadarrMovieSnapshot | null>;
		}
	>();
	private cacheGeneration = 0;
	// Undefined means no credential transition has been installed yet.
	private activeCredentials: ProviderCredentials | null | undefined;
	private clearPromise: Promise<void> | null = null;

	public constructor(
		private readonly client: RadarrClient,
		private readonly cache: TtlCache<RadarrMovieSnapshot[]> = defaultCache,
		private readonly onSnapshotsChanged?: () => Promise<void> | void,
	) {}

	public async getMovieSnapshots(
		credentials: ProviderCredentials,
	): Promise<RadarrMovieSnapshot[]> {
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
			const snapshots = await this.refreshMovieSnapshots(credentials);
			this.assertCurrent(generation, credentials);
			return snapshots;
		}

		if (Date.now() >= cached.staleAt) {
			// Stale cache is good enough for status; refresh quietly for the next read.
			void this.refreshMovieSnapshots(credentials).catch(() => {});
		}
		return cached.value;
	}

	public async refreshMovieSnapshots(
		credentials: ProviderCredentials,
	): Promise<RadarrMovieSnapshot[]> {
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
			mutations: new Map<TmdbId, RadarrMovieSnapshot | null>(),
			promise: Promise.resolve().then(async () => {
				this.assertCurrent(generation, credentials);
				const result = await this.client
					.getAllMovies(credentials)
					.then((movies) => ({
						snapshots: movies
							.filter(
								(movie) =>
									typeof movie.tmdbId === "number" &&
									Number.isFinite(movie.tmdbId),
							)
							.map((movie) => toRadarrMovieSnapshot(movie)),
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
								snapshots.map((item) => [item.tmdbId, item]),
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
						changed =
							written &&
							JSON.stringify(cached?.value ?? []) !== JSON.stringify(snapshots);
						return snapshots;
					} catch (error) {
						this.assertCurrent(generation, credentials);
						const normalized = normalizeError(error);
						logError(normalized, "RadarrLibrary:refreshMovieSnapshots");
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
								"RadarrLibrary:persistErrorTtl",
							);
						});
						this.assertCurrent(generation, credentials);
						return cached.value;
					}
				});
			}),
		};
		this.refreshes.set(scope, refresh);

		let snapshots: RadarrMovieSnapshot[];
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
				logError(normalizeError(error), "RadarrLibrary:snapshotChanged");
			}
		}
		this.assertCurrent(generation, credentials);
		return snapshots;
	}

	public async getMovieLibraryStatusByTmdbId(input: {
		tmdbId: TmdbId;
		credentials: ProviderCredentials;
		forceVerify?: boolean;
		onCacheChanged?: () => Promise<void> | void;
	}): Promise<RadarrMovieLibraryStatus> {
		const { credentials, tmdbId, onCacheChanged } = input;
		const generation = this.cacheGeneration;
		const unknown: RadarrMovieLibraryStatus = {
			provider: "radarr",
			providerId: tmdbId,
			isInLibrary: null,
			libraryUnknownReason: "library-check-failed",
		};
		if (!this.isCurrent(generation, credentials)) return unknown;
		if (input.forceVerify !== true) {
			try {
				const snapshots = await this.getMovieSnapshots(credentials);
				if (!this.isCurrent(generation, credentials)) return unknown;
				const movie = snapshots.find((item) => item.tmdbId === tmdbId);
				return {
					provider: "radarr",
					providerId: tmdbId,
					isInLibrary: movie !== undefined,
					...(movie ? { movie } : {}),
				};
			} catch {
				return unknown;
			}
		}

		let liveMovie: RadarrMovie | null;
		try {
			liveMovie = await this.client.findMovieByTmdbId(tmdbId, credentials);
		} catch (error) {
			logError(normalizeError(error), `RadarrLibrary:check:${tmdbId}`);
			return unknown;
		}

		if (!this.isCurrent(generation, credentials)) return unknown;
		let lookupMovie: RadarrLookupMovie | null = null;
		if (!liveMovie) {
			try {
				lookupMovie = await this.client.lookupMovieByTmdbId(
					tmdbId,
					credentials,
				);
			} catch (error) {
				logError(normalizeError(error), `RadarrLibrary:lookup:${tmdbId}`);
			}
		}

		if (!this.isCurrent(generation, credentials)) return unknown;
		try {
			const changed = liveMovie
				? await this.upsertMovieSnapshot(
						toRadarrMovieSnapshot(liveMovie),
						credentials,
					)
				: await this.removeMovieSnapshot(tmdbId, credentials);
			if (changed && this.isCurrent(generation, credentials)) {
				await onCacheChanged?.();
			}
		} catch (error) {
			logError(normalizeError(error), `RadarrLibrary:cache:${tmdbId}`);
		}

		if (!this.isCurrent(generation, credentials)) return unknown;
		const movie = liveMovie ?? lookupMovie;
		return {
			provider: "radarr",
			providerId: tmdbId,
			isInLibrary: liveMovie !== null,
			...(movie ? { movie } : {}),
		};
	}

	public upsertMovieSnapshot(
		snapshot: RadarrMovieSnapshot,
		credentials: ProviderCredentials,
	): Promise<boolean> {
		return this.mutateSnapshots(credentials, snapshot.tmdbId, snapshot);
	}

	public removeMovieSnapshot(
		tmdbId: TmdbId,
		credentials: ProviderCredentials,
	): Promise<boolean> {
		return this.mutateSnapshots(credentials, tmdbId, null);
	}

	public captureCacheGuard(): () => boolean {
		const generation = this.cacheGeneration;
		return () => generation === this.cacheGeneration;
	}

	public async clearMovieSnapshotCache(
		nextCredentials?: ProviderCredentials | null,
	): Promise<void> {
		if (nextCredentials !== undefined) {
			this.activeCredentials = nextCredentials && { ...nextCredentials };
		}
		if (nextCredentials !== undefined || !this.clearPromise) {
			this.cacheGeneration += 1;
		}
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
		id: TmdbId,
		snapshot: RadarrMovieSnapshot | null,
	): Promise<boolean> {
		const generation = this.cacheGeneration;
		if (!this.isCurrent(generation, credentials)) return false;
		if (this.clearPromise) await this.clearPromise;
		if (!this.isCurrent(generation, credentials)) return false;

		const scope = getProviderConnectionScope(credentials);
		const cacheKey = `${CACHE_KEY}:${scope}`;
		const changed = await this.cacheQueue.run(scope, async () => {
			if (!this.isCurrent(generation, credentials)) return false;
			const cached =
				this.getUnexpiredMemory(scope) ?? (await this.cache.read(cacheKey));
			if (!cached || !this.isCurrent(generation, credentials)) return false;
			const current = cached.value;
			const index = current.findIndex((item) => item.tmdbId === id);
			let next: RadarrMovieSnapshot[] | undefined;
			if (snapshot) {
				if (index === -1) next = [...current, snapshot];
				else if (JSON.stringify(current[index]) !== JSON.stringify(snapshot)) {
					next = current.with(index, snapshot);
				}
			} else if (index !== -1) {
				next = current.filter((item) => item.tmdbId !== id);
			}

			if (next) {
				const written = await this.writeSnapshots(
					scope,
					next,
					CACHE_TTL.normal,
					generation,
				);
				if (!written || !this.isCurrent(generation, credentials)) return false;
			}
			// Even a no-op against the cache may contradict the in-flight response.
			this.refreshes.get(scope)?.mutations.set(id, snapshot);
			return next !== undefined;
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
	): CacheHit<RadarrMovieSnapshot[]> | undefined {
		const memory = this.memoryCache.get(scope);
		return memory && Date.now() < memory.expiresAt ? memory : undefined;
	}

	private async writeSnapshots(
		scope: string,
		value: RadarrMovieSnapshot[],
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

export function toRadarrMovieSnapshot(movie: RadarrMovie): RadarrMovieSnapshot {
	const alternateTitles = Array.isArray(movie.alternateTitles)
		? movie.alternateTitles
				.map((entry) => entry?.title?.trim())
				.filter((value): value is string => !!value)
		: undefined;

	const snapshot: RadarrMovieSnapshot = {
		id: movie.id,
		tmdbId: movie.tmdbId,
		title: movie.title,
	};

	if (movie.titleSlug !== undefined) snapshot.titleSlug = movie.titleSlug;
	if (movie.sortTitle !== undefined) snapshot.sortTitle = movie.sortTitle;
	if (movie.originalTitle !== undefined)
		snapshot.originalTitle = movie.originalTitle;
	if (movie.folderName !== undefined) snapshot.folderName = movie.folderName;
	if (movie.imdbId !== undefined) snapshot.imdbId = movie.imdbId;
	if (movie.year !== undefined) snapshot.year = movie.year;
	if (alternateTitles !== undefined) snapshot.alternateTitles = alternateTitles;
	if (movie.monitored !== undefined) snapshot.monitored = movie.monitored;
	if (movie.minimumAvailability !== undefined)
		snapshot.minimumAvailability = movie.minimumAvailability;
	if (movie.hasFile !== undefined) snapshot.hasFile = movie.hasFile;
	if (movie.sizeOnDisk !== undefined) snapshot.sizeOnDisk = movie.sizeOnDisk;
	if (movie.status !== undefined) snapshot.status = movie.status;

	return snapshot;
}
