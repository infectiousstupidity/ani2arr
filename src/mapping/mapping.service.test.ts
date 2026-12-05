/** Shared mapping composition behavior. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "wxt/browser";
import { AniListMediaService } from "@/anilist/media.service";
import { parseAniListId } from "@/anilist/types";
import { parseMyAnimeListId } from "@/myanimelist/types";
import { parseTmdbId, parseTvdbId } from "@/providers/schemas";
import {
	captureAutomaticWriteToken,
	clearAutoResults,
	getAutomaticLayerRecord,
	setAutoResult,
	setSeerrAutoResult,
} from "./auto.store";
import {
	clearManualFacts,
	clearManualMapping,
	clearManualSeerrTarget,
	rejectAutoCandidate,
	setManualMapping,
	setManualSeerrTarget,
} from "./manual.store";
import { MappingService } from "./mapping.service";
import { createAutomaticResolver } from "./resolve/resolve";
import { clearUpstreamMappings } from "./upstream.store";

const aid = parseAniListId;
const mal = parseMyAnimeListId;
const tmdb = parseTmdbId;
const tvdb = parseTvdbId;

const createDeferred = <T>() => {
	let resolve!: (value: T | PromiseLike<T>) => void;
	const promise = new Promise<T>((complete) => {
		resolve = complete;
	});
	return { promise, resolve };
};

async function seedUpstream(records: Record<string, unknown>): Promise<void> {
	await browser.storage.local.set({
		"mapping:upstream": {
			version: 1,
			records,
			fetchedAt: Date.now(),
		},
	});
}

function setupAutomaticMapping() {
	const anilistId = aid(1);
	const source = { source: "mal", id: mal(5114) } as const;
	const anilistMedia = new AniListMediaService();
	const fetchMedia = vi
		.spyOn(anilistMedia, "fetchMediaWithRelations")
		.mockResolvedValue({
			id: anilistId,
			format: null,
			title: { english: "AniList Title" },
			synonyms: [],
		});
	const loadMyAnimeListMetadata = vi
		.fn<
			Parameters<typeof createAutomaticResolver>[0]["loadMyAnimeListMetadata"]
		>()
		.mockResolvedValue(null);
	const searchProviderCandidates = vi
		.fn<
			Parameters<typeof createAutomaticResolver>[0]["searchProviderCandidates"]
		>()
		.mockResolvedValue([]);
	const service = new MappingService(
		createAutomaticResolver({
			anilistMedia,
			loadMyAnimeListMetadata,
			searchProviderCandidates,
		}),
	);
	return {
		service,
		source,
		anilistId,
		fetchMedia,
		loadMyAnimeListMetadata,
		searchProviderCandidates,
	};
}

describe("MappingService", () => {
	beforeEach(async () => {
		await Promise.all([
			clearManualFacts(),
			clearAutoResults(),
			clearUpstreamMappings(),
		]);
	});

	it("applies manual, upstream, then automatic precedence", async () => {
		const source = { source: "anilist", id: aid(1) } as const;
		await seedUpstream({
			"anilist:1": { facts: { tmdbMovie: tmdb(10) } },
		});
		await setAutoResult(captureAutomaticWriteToken(), "radarr", source, {
			kind: "mapped",
			providerId: tmdb(30),
		});
		await setManualMapping("radarr", source, { providerId: tmdb(20) });
		const service = new MappingService(vi.fn());

		await expect(
			service.getMapping("radarr", source, source.id),
		).resolves.toEqual({
			kind: "mapped",
			source: "manual",
			providerId: tmdb(20),
		});

		await clearManualMapping("radarr", source);
		await expect(
			service.getMapping("radarr", source, source.id),
		).resolves.toEqual({
			kind: "mapped",
			source: "upstream",
			providerId: tmdb(10),
		});
	});

	it("preserves the Seerr movie when a rejected Radarr retry misses", async () => {
		const source = { source: "anilist", id: aid(1) } as const;
		await setSeerrAutoResult(captureAutomaticWriteToken(), source, "movie", {
			kind: "mapped",
			target: { mediaType: "movie", tmdbId: tmdb(10) },
		});
		await rejectAutoCandidate("radarr", source, tmdb(10));
		const service = new MappingService(
			async ({ writeToken, provider, identity }) =>
				setAutoResult(writeToken, provider, identity, { kind: "unmapped" }),
		);
		await expect(
			service.resolveMapping("radarr", source, source.id, { forceRetry: true }),
		).resolves.toMatchObject({ kind: "unmapped" });
		await expect(
			service.getSeerrTarget(source, "movie", source.id),
		).resolves.toMatchObject({ tmdbId: tmdb(10) });
		await expect(
			service.getMapping("radarr", source, source.id),
		).resolves.toMatchObject({ kind: "unmapped" });
	});

	it("stores and reuses an automatic result for an unlinked MAL source", async () => {
		const source = { source: "mal", id: mal(5114) } as const;
		const resolver = vi.fn(async ({ writeToken, provider, identity }) =>
			setAutoResult(writeToken, provider, identity, {
				kind: "mapped",
				providerId: tvdb(78_874),
				matchedTitle: "Fullmetal Alchemist",
			}),
		);
		const service = new MappingService(resolver);

		await expect(
			service.resolveMapping("sonarr", source, null, { title: "FMA" }),
		).resolves.toEqual({
			kind: "mapped",
			source: "auto",
			providerId: tvdb(78_874),
			matchedTitle: "Fullmetal Alchemist",
		});
		await expect(
			service.getMapping("sonarr", source, null),
		).resolves.toMatchObject({
			kind: "mapped",
			providerId: tvdb(78_874),
		});
		expect(resolver).toHaveBeenCalledOnce();
	});

	it.each(["unlinked", "linked"])(
		"retries a MAL lookup (%s) on the next ordinary request after Jikan recovers",
		async (link) => {
			const {
				service,
				source,
				anilistId,
				fetchMedia,
				loadMyAnimeListMetadata,
				searchProviderCandidates,
			} = setupAutomaticMapping();
			const linkedId = link === "linked" ? anilistId : null;
			loadMyAnimeListMetadata
				.mockRejectedValueOnce(new Error("Jikan returned 503"))
				.mockResolvedValue({ titles: { english: "Jikan Title" } });
			searchProviderCandidates.mockImplementation(async (_provider, title) =>
				title === "Jikan Title" ? [{ providerId: 100, title }] : [],
			);

			const firstLookup = await service.resolveMapping(
				"sonarr",
				source,
				linkedId,
				{ title: "Page Title" },
			);
			if (linkedId !== null) {
				expect(fetchMedia).toHaveBeenCalledWith(linkedId);
				expect(searchProviderCandidates).toHaveBeenCalledWith(
					"sonarr",
					"AniList Title",
				);
			}

			await expect(
				service.resolveMapping("sonarr", source, linkedId, {
					title: "Page Title",
				}),
			).resolves.toMatchObject({
				kind: "mapped",
				source: "auto",
				providerId: 100,
			});
			expect(firstLookup).toEqual({
				kind: "unmapped",
				hadResolveAttempt: false,
			});
			expect(loadMyAnimeListMetadata).toHaveBeenCalledTimes(2);
		},
	);

	it("caches a completed miss after MAL enrichment and linked AniList fallback", async () => {
		const {
			service,
			source,
			anilistId,
			loadMyAnimeListMetadata,
			searchProviderCandidates,
		} = setupAutomaticMapping();
		loadMyAnimeListMetadata.mockResolvedValue({
			titles: { english: "Jikan Title" },
		});
		const miss = { kind: "unmapped", hadResolveAttempt: true };
		await expect(
			service.resolveMapping("sonarr", source, anilistId),
		).resolves.toEqual(miss);
		expect(searchProviderCandidates.mock.calls).toEqual([
			["sonarr", "Jikan Title"],
			["sonarr", "AniList Title"],
		]);

		await expect(
			service.resolveMapping("sonarr", source, anilistId),
		).resolves.toEqual(miss);
		expect(loadMyAnimeListMetadata).toHaveBeenCalledOnce();
		expect(searchProviderCandidates).toHaveBeenCalledTimes(2);
	});

	it("stores a linked AniList fallback match even when MAL enrichment fails", async () => {
		const {
			service,
			source,
			anilistId,
			loadMyAnimeListMetadata,
			searchProviderCandidates,
		} = setupAutomaticMapping();
		loadMyAnimeListMetadata.mockRejectedValue(new Error("Jikan returned 503"));
		searchProviderCandidates.mockResolvedValue([
			{ providerId: 200, title: "AniList Title" },
		]);
		const match = {
			kind: "mapped",
			source: "auto",
			providerId: 200,
			matchedTitle: "AniList Title",
		};

		await expect(
			service.resolveMapping("sonarr", source, anilistId),
		).resolves.toEqual(match);
		await expect(
			service.getMapping("sonarr", source, anilistId),
		).resolves.toEqual(match);
		expect(loadMyAnimeListMetadata).toHaveBeenCalledWith(source.id);
	});

	it.each(["sonarr", "radarr"] as const)(
		"repairs split %s records on a linked MAL lookup",
		async (provider) => {
			const { service, source, anilistId, searchProviderCandidates } =
				setupAutomaticMapping();
			const otherProvider = provider === "sonarr" ? "radarr" : "sonarr";
			const otherLane =
				provider === "sonarr" ? "radarrTmdbMovie" : "sonarrTvdb";
			const token = captureAutomaticWriteToken();
			await setAutoResult(token, provider, anilistId, {
				kind: "mapped",
				providerId: 10,
			});
			await setAutoResult(token, provider, source, {
				kind: "mapped",
				providerId: 20,
			});
			await setAutoResult(token, otherProvider, source, {
				kind: "mapped",
				providerId: 30,
			});
			await setAutoResult(token, otherProvider, source, { kind: "unmapped" });
			const canonical = { source: "anilist", id: anilistId } as const;
			await setSeerrAutoResult(token, canonical, "movie", { kind: "unmapped" });
			const tvTarget = {
				mediaType: "tv" as const,
				tmdbId: tmdb(40),
				seasons: [2],
			};
			await setSeerrAutoResult(token, canonical, "tv", {
				kind: "mapped",
				target: tvTarget,
			});
			const before = await getAutomaticLayerRecord(source, anilistId);
			expect(before?.attempts).toEqual({
				[otherLane]: { expiresAt: expect.any(Number) },
				seerrTmdbMovie: { expiresAt: expect.any(Number) },
			});
			await expect(
				service.getMapping(provider, source, anilistId),
			).resolves.toEqual({ kind: "unmapped", hadResolveAttempt: false });
			searchProviderCandidates.mockResolvedValue([
				{ providerId: 50, title: "New Match" },
			]);
			const match = {
				kind: "mapped",
				source: "auto",
				providerId: 50,
				matchedTitle: "New Match",
			};

			await expect(
				service.resolveMapping(provider, source, anilistId, {
					title: "New Match",
				}),
			).resolves.toEqual(match);
			await expect(
				service.getMapping(provider, source, anilistId),
			).resolves.toEqual(match);
			await expect(getAutomaticLayerRecord(source)).resolves.toBeNull();
			await expect(getAutomaticLayerRecord(anilistId)).resolves.toMatchObject({
				attempts: before?.attempts,
			});
			await expect(
				service.getMapping(otherProvider, source, anilistId),
			).resolves.toMatchObject({
				kind: "mapped",
				source: "auto",
				providerId: 30,
			});
			await expect(
				service.getSeerrTarget(source, "tv", anilistId),
			).resolves.toMatchObject(tvTarget);
		},
	);

	it.each(["sonarr", "radarr"] as const)(
		"protects a %s slot accepted on the MAL alias during a linked search",
		async (provider) => {
			const { service, source, anilistId, searchProviderCandidates } =
				setupAutomaticMapping();
			const search = createDeferred<void>();
			searchProviderCandidates.mockImplementation(async () => {
				await search.promise;
				return [{ providerId: 10, title: "Late Match" }];
			});
			const pending = service.resolveMapping(provider, source, anilistId, {
				title: "Late Match",
			});
			await vi.waitFor(() =>
				expect(searchProviderCandidates).toHaveBeenCalledOnce(),
			);
			await setAutoResult(captureAutomaticWriteToken(), provider, source, {
				kind: "mapped",
				providerId: 20,
				matchedTitle: "Accepted Match",
			});
			search.resolve();

			await expect(pending).resolves.toEqual({
				kind: "mapped",
				source: "auto",
				providerId: 20,
				matchedTitle: "Accepted Match",
			});
		},
	);

	it("returns a manual mapping saved during automatic resolution", async () => {
		const source = { source: "anilist", id: aid(2) } as const;
		const search = createDeferred<void>();
		const resolver = vi.fn(async ({ writeToken, provider, identity }) => {
			await search.promise;
			return setAutoResult(writeToken, provider, identity, {
				kind: "mapped",
				providerId: tvdb(100),
			});
		});
		const pending = new MappingService(resolver).resolveMapping(
			"sonarr",
			source,
			source.id,
		);
		await vi.waitFor(() => expect(resolver).toHaveBeenCalledOnce());
		await setManualMapping("sonarr", source, { providerId: tvdb(200) });
		search.resolve();
		await expect(pending).resolves.toEqual({
			kind: "mapped",
			source: "manual",
			providerId: tvdb(200),
		});
	});

	it("captures the automatic write token before mapping-state reads", async () => {
		const source = { source: "anilist", id: aid(2) } as const;
		let releaseStateRead!: () => void;
		const stateRead = new Promise<void>((resolve) => {
			releaseStateRead = resolve;
		});
		const originalGet = browser.storage.local.get.bind(browser.storage.local);
		vi.spyOn(browser.storage.local, "get").mockImplementationOnce(
			async (...args) => {
				await stateRead;
				return originalGet(...args);
			},
		);
		const resolver = vi.fn(async ({ writeToken, provider, identity }) =>
			setAutoResult(writeToken, provider, identity, {
				kind: "mapped",
				providerId: tvdb(78_874),
			}),
		);
		const service = new MappingService(resolver);
		const pending = service.resolveMapping("sonarr", source, source.id);

		// The clear bumps the write token synchronously while the state read is held.
		const cleared = clearAutoResults();
		releaseStateRead();
		await cleared;

		await expect(pending).resolves.toEqual({
			kind: "unmapped",
			hadResolveAttempt: false,
		});
		expect(resolver).toHaveReturnedWith(expect.any(Promise));
	});

	it("rejects an Arr provider result completed after a full clear", async () => {
		const source = { source: "anilist", id: aid(3) } as const;
		const providerResult = createDeferred<void>();
		const resolver = vi.fn(async ({ writeToken, provider, identity }) => {
			await providerResult.promise;
			return setAutoResult(writeToken, provider, identity, {
				kind: "mapped",
				providerId: tvdb(78_874),
			});
		});
		const service = new MappingService(resolver);
		const pending = service.resolveMapping("sonarr", source, source.id);

		await vi.waitFor(() => expect(resolver).toHaveBeenCalledOnce());
		await clearAutoResults();
		providerResult.resolve();

		await expect(pending).resolves.toEqual({
			kind: "unmapped",
			hadResolveAttempt: false,
		});
	});

	it("never resolves behind an upstream conflict", async () => {
		const source = { source: "anilist", id: aid(2) } as const;
		await seedUpstream({
			"anilist:2": {
				facts: {},
				conflicts: { tmdbMovie: [tmdb(10), tmdb(20)] },
			},
		});
		const resolver = vi.fn();
		const service = new MappingService(resolver);

		await expect(
			service.resolveMapping("radarr", source, source.id, { forceRetry: true }),
		).resolves.toEqual({
			kind: "ambiguous",
			targets: [
				{ provider: "radarr", providerId: tmdb(10) },
				{ provider: "radarr", providerId: tmdb(20) },
			],
		});
		expect(resolver).not.toHaveBeenCalled();
	});

	it("keeps manual Seerr TV independent from Sonarr", async () => {
		const source = { source: "anilist", id: aid(3) } as const;
		await setManualSeerrTarget(source, {
			mediaType: "tv",
			tmdbId: tmdb(500),
			seasons: [2],
		});
		const service = new MappingService(vi.fn());

		await expect(
			service.getSeerrTarget(source, "tv", source.id),
		).resolves.toMatchObject({
			mediaType: "tv",
			tmdbId: tmdb(500),
			source: "manual",
		});
		await expect(
			service.getMapping("sonarr", source, source.id),
		).resolves.toMatchObject({ kind: "unmapped" });
	});

	it("clearing Seerr TV retains an independent Sonarr fact", async () => {
		const source = { source: "anilist", id: aid(4) } as const;
		await setManualMapping("sonarr", source, { providerId: tvdb(900) });
		await setManualSeerrTarget(source, {
			mediaType: "tv",
			tmdbId: tmdb(800),
		});
		await clearManualSeerrTarget(source, "tv");
		const service = new MappingService(vi.fn());

		await expect(
			service.getSeerrTarget(source, "tv", source.id),
		).resolves.toBeNull();
		await expect(
			service.getMapping("sonarr", source, source.id),
		).resolves.toMatchObject({
			kind: "mapped",
			providerId: tvdb(900),
		});
	});

	it("covers Seerr list-all and reverse-read surfaces", async () => {
		await setManualSeerrTarget(aid(10), {
			mediaType: "movie",
			tmdbId: tmdb(100),
		});
		await setManualSeerrTarget(aid(20), {
			mediaType: "movie",
			tmdbId: tmdb(200),
		});
		await seedUpstream({
			"anilist:30": { facts: { tmdbMovie: tmdb(100) } },
		});
		const service = new MappingService(vi.fn());

		await expect(service.listAllSeerrTargets("movie")).resolves.toEqual(
			expect.arrayContaining([
				expect.objectContaining({ anilistId: aid(20), tmdbId: tmdb(200) }),
				expect.objectContaining({ anilistId: aid(30), tmdbId: tmdb(100) }),
			]),
		);
		await expect(
			service.getLinkedAniListIds("radarr", tmdb(100)),
		).resolves.toEqual([aid(10), aid(30)]);
	});

	it("finds linked AniList IDs from the same effective records", async () => {
		await setManualMapping("radarr", aid(10), { providerId: tmdb(100) });
		await setManualMapping("radarr", aid(20), { providerId: tmdb(100) });
		const service = new MappingService(vi.fn());

		await expect(
			service.getLinkedAniListIds("radarr", tmdb(100)),
		).resolves.toEqual([aid(10), aid(20)]);
	});
});
