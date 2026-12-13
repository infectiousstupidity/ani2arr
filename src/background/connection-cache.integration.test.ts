import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	createDeferred,
	createMemoryCache,
} from "@/providers/provider-test-helpers";
import type {
	ProviderQualityProfileId,
	RadarrMovieId,
	SonarrSeriesId,
} from "@/providers/schemas";
import { parseTmdbId, parseTvdbId } from "@/providers/schemas";
import type { SonarrSeries } from "@/providers/sonarr/types";
import { saveProviderConnectionSnapshot } from "@/settings/store";
import {
	radarrClient,
	radarrLibrary,
	sonarrClient,
	sonarrLibrary,
} from "./api-services";
import { commitProviderConnection } from "./connection-workflows";
import { refreshMappingPipeline } from "./mapping-refresh";
import { requireProviderCredentials } from "./provider-config";

vi.mock("@/shared/cache/ttl-cache", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/shared/cache/ttl-cache")>()),
	createTtlCache: () => createMemoryCache(),
}));
vi.mock("./mapping-refresh", () => ({ refreshMappingPipeline: vi.fn() }));
vi.mock("@/shared/errors/error-utils", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/shared/errors/error-utils")>()),
	logError: vi.fn(),
}));

const SONARR = { url: "https://sonarr.example.test", apiKey: "fake-old" };
const ROTATED_SONARR = { ...SONARR, apiKey: "fake-new" };
const RADARR = { url: "https://radarr.example.test", apiKey: "fake-radarr" };
const SERIES: SonarrSeries = {
	id: 1 as SonarrSeriesId,
	tvdbId: parseTvdbId(123),
	title: "Former account series",
	titleSlug: "former-account-series",
	qualityProfileId: 1 as ProviderQualityProfileId,
	rootFolderPath: "/series",
	path: "/series/former-account-series",
	monitored: true,
	monitorNewItems: "all",
	seriesType: "anime",
	seasonFolder: true,
	tags: [],
};
const MOVIE = {
	id: 2 as RadarrMovieId,
	tmdbId: parseTmdbId(456),
	title: "Unrelated provider movie",
	qualityProfileId: 1 as ProviderQualityProfileId,
	rootFolderPath: "/movies",
	path: "/movies/unrelated-provider-movie",
	monitored: true,
	tags: [],
};
const OFFLINE = new Error("Provider is offline");

async function readSeriesStatus() {
	return sonarrLibrary.getSeriesLibraryStatusByTvdbId({
		tvdbId: SERIES.tvdbId,
		credentials: await requireProviderCredentials("sonarr"),
	});
}

describe("Arr connection cache integration", () => {
	beforeEach(async () => {
		vi.mocked(refreshMappingPipeline).mockReset().mockResolvedValue(false);
		await sonarrLibrary.clearSeriesSnapshotCache(SONARR);
		await radarrLibrary.clearMovieSnapshotCache(RADARR);
		await saveProviderConnectionSnapshot("sonarr", SONARR);
	});

	it("does not fall back to the old account after a same-URL key change", async () => {
		await saveProviderConnectionSnapshot("radarr", RADARR);
		const fetchSeries = vi
			.spyOn(sonarrClient, "getAllSeries")
			.mockResolvedValueOnce([SERIES])
			.mockRejectedValue(OFFLINE);
		const fetchMovies = vi
			.spyOn(radarrClient, "getAllMovies")
			.mockResolvedValueOnce([MOVIE])
			.mockRejectedValue(OFFLINE);
		await sonarrLibrary.refreshSeriesSnapshots(SONARR);
		const movies = await radarrLibrary.refreshMovieSnapshots(RADARR);
		const beforeSave = await readSeriesStatus();
		expect(beforeSave.isInLibrary).toBe(true);

		await commitProviderConnection("sonarr", ROTATED_SONARR);

		await expect(
			radarrLibrary.getMovieSnapshots(
				await requireProviderCredentials("radarr"),
			),
		).resolves.toEqual(movies);
		expect(fetchMovies).toHaveBeenCalledOnce();
		expect(fetchSeries).toHaveBeenCalledTimes(2);
		const status = await readSeriesStatus();
		expect(status.isInLibrary).toBeNull();
		expect(status.series).toBeUndefined();
	});

	it("does not let a pending refresh repopulate the cache after a key change", async () => {
		const oldStarted = createDeferred<void>();
		const newStarted = createDeferred<void>();
		const oldResponse = createDeferred<SonarrSeries[]>();
		const newResponse = Promise.withResolvers<SonarrSeries[]>();
		vi.spyOn(sonarrClient, "getAllSeries").mockImplementation(
			async ({ apiKey }) => {
				if (apiKey === ROTATED_SONARR.apiKey) {
					newStarted.resolve();
					return newResponse.promise;
				}
				oldStarted.resolve();
				return oldResponse.promise;
			},
		);
		const pending = sonarrLibrary.refreshSeriesSnapshots(SONARR);
		const superseded = expect(pending).rejects.toThrow(
			"Library snapshot operation was superseded.",
		);
		await oldStarted.promise;

		const save = commitProviderConnection("sonarr", ROTATED_SONARR);
		await newStarted.promise;
		oldResponse.resolve([SERIES]);
		await superseded;
		newResponse.reject(OFFLINE);
		await save;

		const status = await readSeriesStatus();
		expect(status.isInLibrary).toBeNull();
		expect(status.series).toBeUndefined();
	});

	it("keeps the cache on identical saves and preserves same-connection fallback", async () => {
		const fetchSeries = vi
			.spyOn(sonarrClient, "getAllSeries")
			.mockResolvedValueOnce([SERIES])
			.mockRejectedValue(OFFLINE);
		const cached = await sonarrLibrary.refreshSeriesSnapshots(SONARR);

		await commitProviderConnection("sonarr", { ...SONARR });

		expect(fetchSeries).toHaveBeenCalledOnce();
		const credentials = await requireProviderCredentials("sonarr");
		await expect(
			sonarrLibrary.refreshSeriesSnapshots(credentials),
		).resolves.toEqual(cached);
		const status = await readSeriesStatus();
		expect(status.isInLibrary).toBe(true);
	});
});
