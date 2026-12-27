import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import type { ActiveMappingIdentity } from "@/mapping/list-mappings";
import type { MappingResult } from "@/mapping/types";
import type {
	ProviderQualityProfileId,
	ProviderTagId,
} from "@/providers/schemas";
import type { Provider } from "@/providers/types";
import {
	captureAutomaticWriteToken,
	setAutoResult,
	flushAutomaticStore,
} from "@/mapping/auto.store";
import { parseTvdbId } from "@/providers/schemas";
import { addBulkTarget } from "./bulk-add";
import type { BulkOperation, BulkSource } from "@/rpc/bulk";
import { createDefaultExtensionOptions } from "@/settings/schema";
import {
	bulkDefaults,
	getBulkDestination,
	getBulkPreview,
	resolveBulkRows,
} from "./bulk-preview";

const services = vi.hoisted(() => {
	const resources = () => ({
		getRootFolders: vi.fn(),
		getQualityProfiles: vi.fn(),
		getTags: vi.fn(),
	});
	return {
		anilistMetadataStore: { getMetadata: vi.fn() },
		captureResetGuard: vi.fn().mockReturnValue(() => true),
		sonarrClient: {
			...resources(),
			getAllSeries: vi.fn(),
			findSeriesByTvdbId: vi.fn(),
			lookupSeriesByTvdbId: vi.fn(),
			addSeries: vi.fn(),
		},
		sonarrLibrary: {
			captureCacheGuard: vi.fn().mockReturnValue(() => true),
			upsertSeriesSnapshot: vi.fn(),
		},
		radarrLibrary: {
			captureCacheGuard: vi.fn().mockReturnValue(() => true),
			upsertMovieSnapshot: vi.fn(),
		},
		scheduleLibraryRefresh: vi.fn(),
		radarrClient: {
			...resources(),
			getAllMovies: vi.fn(),
			findMovieByTmdbId: vi.fn(),
			lookupMovieByTmdbId: vi.fn(),
			addMovie: vi.fn(),
		},
	};
});
const hidden = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => vi.fn());
const mappings = vi.hoisted(() => vi.fn());
vi.mock("@/background/api-services", () => services);
vi.mock("@/settings/hidden-anime", () => ({ getHiddenAnime: hidden }));
vi.mock("@/settings/store", () => ({ getExtensionOptionsSnapshot: settings }));
vi.mock("@/mapping/list-mappings", () => ({ getMappingIdentities: mappings }));

const { sonarrClient, radarrClient } = services;

function source(id: number, format: BulkSource["format"] = "TV"): BulkSource {
	return { anilistId: parseAniListId(id), format, title: `Title ${id}` };
}

function identity(
	id: number,
	provider: Provider,
	result?: MappingResult,
): ActiveMappingIdentity {
	const anilistId = parseAniListId(id);
	return {
		anilistId,
		source: { source: "anilist", id: anilistId },
		provider,
		result: result ?? { kind: "mapped", providerId: 42, source: "upstream" },
	};
}

let options: ReturnType<typeof createDefaultExtensionOptions>;
beforeEach(() => {
	options = createDefaultExtensionOptions();
	for (const provider of Object.values(options.providers)) {
		provider.apiKey = "private-fixture-key";
		provider.url = "https://private.example";
		provider.defaults.rootFolderPath = "/media";
		provider.defaults.qualityProfileId = 1 as ProviderQualityProfileId;
		provider.defaults.tags = [7 as ProviderTagId];
	}
	options.providers.sonarr.defaults.addOptions = {
		monitor: "firstSeason",
		searchForMissingEpisodes: true,
		searchForCutoffUnmetEpisodes: true,
	};
	options.providers.radarr.defaults.addOptions = {
		monitor: "movieAndCollection",
		searchForMovie: true,
	};
	for (const client of [sonarrClient, radarrClient]) {
		client.getRootFolders.mockResolvedValue([{ id: 5, path: "/media" }]);
		client.getQualityProfiles.mockResolvedValue([{ id: 1, name: "HD" }]);
		client.getTags.mockResolvedValue([{ id: 7, label: "anime" }]);
	}
	sonarrClient.getAllSeries.mockResolvedValue([]);
	radarrClient.getAllMovies.mockResolvedValue([]);
	hidden.mockResolvedValue({});
	services.anilistMetadataStore.getMetadata.mockResolvedValue({ metadata: [] });
	settings.mockResolvedValue(options);
	mappings.mockResolvedValue([
		identity(1, "sonarr"),
		identity(2, "sonarr"),
		identity(3, "radarr"),
	]);
});

async function plan(provider: Provider = "sonarr"): Promise<BulkOperation> {
	const { revision } = await getBulkDestination(provider, options);
	return {
		provider,
		revision,
		externalId: 42,
		sources: [{ ...source(provider === "sonarr" ? 1 : 3), origin: "upstream" }],
		allowAutomatic: false,
		search: false,
	};
}
describe("bulk add from a reviewed preview", () => {
	beforeEach(() => {
		sonarrClient.findSeriesByTvdbId.mockResolvedValue(null);
		radarrClient.findMovieByTmdbId.mockResolvedValue(null);
		sonarrClient.lookupSeriesByTvdbId.mockResolvedValue({
			tvdbId: 42,
			title: "Series",
		});
		radarrClient.lookupMovieByTmdbId.mockResolvedValue({
			tmdbId: 42,
			title: "Movie",
		});
		sonarrClient.addSeries.mockResolvedValue({ id: 1, tvdbId: 42 });
		radarrClient.addMovie.mockResolvedValue({ id: 2, tmdbId: 42 });
	});
	it("sends narrowed defaults and keeps successful creation after a cache failure", async () => {
		services.sonarrLibrary.upsertSeriesSnapshot.mockRejectedValueOnce(
			new Error("quota"),
		);
		expect(await addBulkTarget(await plan())).toMatchObject({
			status: "added",
		});
		expect(sonarrClient.addSeries.mock.calls[0]?.[0]).toMatchObject({
			tvdbId: 42,
			tags: [7],
			addOptions: {
				searchForMissingEpisodes: false,
				searchForCutoffUnmetEpisodes: false,
				monitor: "firstSeason",
			},
		});
		expect(await addBulkTarget(await plan("radarr"))).toMatchObject({
			status: "added",
		});
		expect(radarrClient.addMovie.mock.calls[0]?.[0]).toMatchObject({
			tmdbId: 42,
			addOptions: { searchForMovie: false, monitor: "movieOnly" },
		});
	});
	it("skips concurrent insertions and refuses a mismatched lookup", async () => {
		const op = await plan();
		sonarrClient.findSeriesByTvdbId.mockResolvedValueOnce({
			id: 7,
			tvdbId: 42,
		});
		expect(await addBulkTarget(op)).toMatchObject({ status: "existing" });
		sonarrClient.lookupSeriesByTvdbId.mockResolvedValueOnce({ tvdbId: 43 });
		expect(await addBulkTarget(op)).toMatchObject({ status: "review" });
		expect(sonarrClient.addSeries).not.toHaveBeenCalled();
	});
	it("pauses on changed mapping provenance, hidden state or credentials at the same URL", async () => {
		const op = await plan();
		mappings.mockResolvedValueOnce([
			identity(1, "sonarr", { kind: "mapped", providerId: 42, source: "auto" }),
		]);
		expect(await addBulkTarget({ ...op, allowAutomatic: true })).toMatchObject({
			status: "review",
		});
		hidden
			.mockResolvedValueOnce({})
			.mockResolvedValueOnce({})
			.mockResolvedValueOnce({ 1: "Just hidden" });
		expect(await addBulkTarget(op)).toMatchObject({ status: "review" });
		options.providers.sonarr.apiKey = "replacement";
		expect(await addBulkTarget(op)).toMatchObject({ status: "review" });
		expect(sonarrClient.addSeries).not.toHaveBeenCalled();
	});
	it("stops before sending if a hidden title acquires a shared automatic target before storage flush", async () => {
		const sent = vi.fn();
		hidden.mockResolvedValue({ 9: "Hidden" });
		sonarrClient.addSeries.mockImplementationOnce(
			async (
				_payload: unknown,
				_credentials: unknown,
				beforeSend: () => void,
			) => {
				await setAutoResult(
					captureAutomaticWriteToken(),
					"sonarr",
					parseAniListId(9),
					{ kind: "mapped", providerId: parseTvdbId(42) },
				);
				beforeSend();
				sent();
			},
		);
		expect(await addBulkTarget(await plan())).toMatchObject({
			status: "review",
		});
		expect(sent).not.toHaveBeenCalled();
		await flushAutomaticStore();
	});
	it("guards a concurrent tab and never retries a lost reply", async () => {
		const op = await plan();
		sonarrClient.addSeries.mockRejectedValueOnce(new Error("lost reply"));
		const pending = addBulkTarget(op);
		expect(await addBulkTarget(op)).toMatchObject({ status: "review" });
		expect(await pending).toMatchObject({ status: "uncertain" });
		expect(sonarrClient.addSeries).toHaveBeenCalledTimes(1);
	});
});

describe("bulk preview", () => {
	it("preserves validated season years over bundled metadata", async () => {
		services.anilistMetadataStore.getMetadata.mockResolvedValue({
			metadata: [{ id: 1, format: "TV", seasonYear: 2020 }],
		});
		const rows = await resolveBulkRows([{ ...source(1), seasonYear: 2024 }]);
		expect(rows[0]?.seasonYear).toBe(2024);
	});

	it("uses bundled formats for unhovered cards before routing a match or suggesting a provider", async () => {
		services.anilistMetadataStore.getMetadata.mockResolvedValue({
			metadata: [
				{ id: 1, format: "MUSIC" },
				{ id: 4, format: "MOVIE" },
			],
		});
		expect(
			await resolveBulkRows([source(1, null), source(4, null)]),
		).toMatchObject([
			{ status: "blocked", reason: "Music is not supported." },
			{ status: "blocked", provider: "radarr" },
		]);
	});
	it("keeps shared contributors and same-number movie separate with one read per resource", async () => {
		services.anilistMetadataStore.getMetadata.mockResolvedValue({
			metadata: [
				{ id: 3, format: "MOVIE", seasonYear: 2023 },
				{
					id: 1,
					format: "MUSIC",
					seasonYear: 2022,
					titles: { english: "private" },
				},
			],
		});
		const preview = await getBulkPreview([
			source(1),
			source(1),
			source(2, null),
			source(3, null),
		]);
		expect(preview.rows).toMatchObject([
			{
				anilistId: 1,
				format: "TV",
				seasonYear: 2022,
				provider: "sonarr",
				externalId: 42,
				status: "ready",
			},
			{
				anilistId: 2,
				format: null,
				seasonYear: null,
				provider: "sonarr",
				externalId: 42,
				status: "ready",
			},
			{
				anilistId: 3,
				format: "MOVIE",
				seasonYear: 2023,
				provider: "radarr",
				externalId: 42,
				status: "ready",
			},
		]);
		expect(
			services.anilistMetadataStore.getMetadata,
		).toHaveBeenCalledExactlyOnceWith([1, 2, 3]);
		expect(mappings).toHaveBeenCalledExactlyOnceWith([1, 2, 3]);
		expect(settings).toHaveBeenCalledOnce();
		for (const client of [sonarrClient, radarrClient]) {
			expect(client.getRootFolders).toHaveBeenCalledOnce();
			expect(client.getQualityProfiles).toHaveBeenCalledOnce();
			expect(client.getTags).toHaveBeenCalledOnce();
		}
		expect(sonarrClient.getAllSeries).toHaveBeenCalledOnce();
		expect(radarrClient.getAllMovies).toHaveBeenCalledOnce();
		expect(preview.destinations).toMatchObject([
			{
				provider: "sonarr",
				summary: expect.stringMatching(/\/media.*HD.*First Season.*anime/),
			},
			{
				provider: "radarr",
				summary: expect.stringMatching(/Movie only.*no collection/),
			},
		]);
		expect(JSON.stringify(preview)).not.toContain("private");
	});

	it("does not match or read providers for blocked sources", async () => {
		mappings.mockResolvedValue([
			identity(1, "sonarr", { kind: "ignored" }),
			identity(2, "sonarr", {
				kind: "unmapped",
				hadResolveAttempt: true,
				rejectedProviderIds: [42],
			}),
			identity(3, "sonarr", { kind: "ambiguous", targets: [] }),
			identity(4, "sonarr"),
			identity(5, "sonarr"),
			identity(5, "radarr"),
		]);
		const { rows } = await getBulkPreview([
			source(1),
			source(2),
			source(3),
			source(4, "MUSIC"),
			source(5, null),
			source(6, null),
			source(7),
		]);
		expect(rows.every((row) => row.status === "blocked")).toBe(true);
		expect(rows.map((row) => row.reason)).toEqual(
			[
				/ignored/,
				/rejected/,
				/Conflicting/,
				/Music/,
				/Conflicting/,
				/Unknown/,
				/No known/,
			].map((pattern) => expect.stringMatching(pattern)),
		);
		expect(settings).not.toHaveBeenCalled();
	});

	it("rechecks hidden and mapping evidence without provider reads or exposing hidden titles", async () => {
		mappings.mockResolvedValue([
			identity(1, "sonarr"),
			identity(2, "sonarr"),
			identity(3, "radarr", { kind: "mapped", providerId: 42, source: "auto" }),
		]);
		hidden.mockResolvedValueOnce({
			2: "private installment",
			4: "private film",
		});
		const rows = await resolveBulkRows([source(1), source(3, "TV"), source(4)]);
		expect(rows).toMatchObject([
			{ status: "blocked", reason: expect.stringMatching(/hidden/) },
			{ status: "ready", provider: "radarr", origin: "auto" },
			{ status: "blocked", format: null, seasonYear: null },
		]);
		expect(
			services.anilistMetadataStore.getMetadata,
		).toHaveBeenCalledExactlyOnceWith([1, 3]);
		expect(JSON.stringify(rows)).not.toContain("private");
		expect(mappings).toHaveBeenCalledWith([1, 3, 4, 2]);
		expect(await resolveBulkRows([source(1)])).toMatchObject([
			{ status: "ready" },
		]);
		hidden.mockRejectedValueOnce(new Error("unavailable"));
		await expect(resolveBulkRows([source(1)])).rejects.toThrow("unavailable");
		await expect(
			resolveBulkRows([
				{ ...source(1), anilistId: 0 as BulkSource["anilistId"] },
			]),
		).rejects.toThrow("Invalid");
		expect(settings).not.toHaveBeenCalled();
		expect(sonarrClient.getAllSeries).not.toHaveBeenCalled();
		expect(radarrClient.getAllMovies).not.toHaveBeenCalled();
	});

	it("never reroutes a missing destination or treats unavailable membership as absent", async () => {
		options.providers.radarr.apiKey = "";
		sonarrClient.getAllSeries.mockRejectedValueOnce(
			new Error("private failure"),
		);
		const preview = await getBulkPreview([source(1), source(3, "MOVIE")]);
		expect(preview.rows).toMatchObject([
			{
				status: "blocked",
				reason: expect.stringMatching(/membership unknown/),
			},
			{
				status: "blocked",
				provider: "radarr",
				reason: expect.stringMatching(/Configure Radarr/),
			},
		]);
		expect(preview.destinations).toEqual([]);
		expect(radarrClient.getAllMovies).not.toHaveBeenCalled();
		expect(radarrClient.getTags).not.toHaveBeenCalled();
	});

	it("discards a provider result that outlived a reset", async () => {
		let current = true;
		services.captureResetGuard.mockReturnValueOnce(() => current);
		sonarrClient.getAllSeries.mockImplementationOnce(async () => {
			current = false;
			return [];
		});
		await expect(getBulkPreview([source(1)])).rejects.toThrow(/reset/);
	});

	it("skips existing entries regardless of monitoring and file state", async () => {
		sonarrClient.getAllSeries.mockResolvedValue([
			{ tvdbId: 42, monitored: false },
		]);
		radarrClient.getAllMovies.mockResolvedValue([
			{ tmdbId: 42, hasFile: false },
		]);
		const { rows } = await getBulkPreview([source(1), source(3, "MOVIE")]);
		expect(rows.map((row) => row.status)).toEqual(["existing", "existing"]);
	});
});

describe("bulk destinations", () => {
	it("narrows collection and search options without mutating defaults", () => {
		const saved = structuredClone(options);
		expect(bulkDefaults(options, false)).toMatchObject({
			sonarr: {
				addOptions: {
					monitor: "firstSeason",
					searchForMissingEpisodes: false,
					searchForCutoffUnmetEpisodes: false,
				},
			},
			radarr: { addOptions: { monitor: "movieOnly", searchForMovie: false } },
		});
		expect(bulkDefaults(options, true)).toMatchObject({
			sonarr: {
				addOptions: {
					searchForMissingEpisodes: true,
					searchForCutoffUnmetEpisodes: false,
				},
			},
			radarr: { addOptions: { monitor: "movieOnly", searchForMovie: true } },
		});
		expect(options).toEqual(saved);
		options.providers.sonarr.defaults.addOptions = { monitor: "none" };
		options.providers.radarr.defaults.addOptions = { monitor: "none" };
		expect(bulkDefaults(options, true)).toMatchObject({
			sonarr: {
				addOptions: { monitor: "none", searchForMissingEpisodes: false },
			},
			radarr: { addOptions: { monitor: "none", searchForMovie: false } },
		});
	});

	it("blocks invalid resources and never accepts tag creation", async () => {
		sonarrClient.getTags.mockResolvedValueOnce([]);
		const preview = await getBulkPreview([source(1)]);
		expect(preview.rows).toMatchObject([
			{ status: "blocked", reason: expect.stringMatching(/tags/) },
		]);
		expect(radarrClient.getAllMovies).not.toHaveBeenCalled();
		sonarrClient.getRootFolders.mockResolvedValueOnce([
			{ id: 5, path: "/media", accessible: false },
		]);
		await expect(getBulkDestination("sonarr", options)).rejects.toThrow(/root/);
		sonarrClient.getQualityProfiles.mockResolvedValueOnce([]);
		await expect(getBulkDestination("sonarr", options)).rejects.toThrow(
			/profile/,
		);
		options.providers.sonarr.defaults.freeformTags = ["new"];
		await expect(getBulkDestination("sonarr", options)).rejects.toThrow(/tags/);
		expect(bulkDefaults(options, false).sonarr.freeformTags).toEqual([]);
		options.providers.radarr.defaults.minimumAvailability = "deleted";
		await expect(getBulkDestination("radarr", options)).rejects.toThrow(
			/availability/,
		);
	});

	it("binds the revision to the same-URL key and defaults, not library activity", async () => {
		const revision = async () => {
			const destination = await getBulkDestination("sonarr", options);
			return destination.revision;
		};
		const initial = await revision();
		expect(await revision()).toBe(initial);
		options.providers.sonarr.apiKey = "rotated";
		const changed = await revision();
		expect(changed).not.toBe(initial);
		options.providers.sonarr.defaults.seasonFolder = false;
		expect(await revision()).not.toBe(changed);
		expect(sonarrClient.getAllSeries).not.toHaveBeenCalled();
	});
});
