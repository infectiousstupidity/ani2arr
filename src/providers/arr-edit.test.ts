/** Focused full-payload and provider-specific Arr edit tests. */

import { describe, expect, it, vi } from "vitest";
import { RadarrClient } from "./radarr/client";
import { updateRadarrMovie } from "./radarr/edit";
import type { RadarrMovie } from "./radarr/types";
import type {
	ProviderQualityProfileId,
	ProviderTagId,
	RadarrMovieId,
	SonarrSeriesId,
} from "./schemas";
import { parseTmdbId, parseTvdbId } from "./schemas";
import type { SonarrClient } from "./sonarr/client";
import { updateSonarrSeries } from "./sonarr/edit";
import type { SonarrSeries } from "./sonarr/types";

const credentials = {
	url: "https://arr.example.test",
	apiKey: "secret",
};

const qualityProfileId = 56 as ProviderQualityProfileId;
const updatedQualityProfileId = 99 as ProviderQualityProfileId;
const tagId = 7 as ProviderTagId;
const tvdbId = parseTvdbId(34);
const tmdbId = parseTmdbId(34);

function createSeries(overrides: Partial<SonarrSeries> = {}): SonarrSeries {
	return {
		id: 12 as SonarrSeriesId,
		title: "Example Series",
		tvdbId,
		titleSlug: "example-series",
		qualityProfileId,
		rootFolderPath: "/series",
		path: "/series/Example Series [tvdb-34]",
		monitored: true,
		monitorNewItems: "all",
		seriesType: "standard",
		seasonFolder: true,
		tags: [],
		...overrides,
	};
}

function createMovie(overrides: Partial<RadarrMovie> = {}): RadarrMovie {
	return {
		id: 12 as RadarrMovieId,
		title: "Example Movie",
		tmdbId,
		qualityProfileId,
		rootFolderPath: "/movies",
		path: "/movies/Example Movie [tmdb-34]",
		monitored: true,
		tags: [],
		...overrides,
	};
}

describe("Arr edit workflows", () => {
	it("updates the full Sonarr payload and applies the monitoring action", async () => {
		const beforeSend = vi.fn();
		const existingSeries = createSeries({
			path: "/series/anime1",
			tags: [1 as ProviderTagId],
			statistics: { episodeCount: 12 },
		});
		const refreshedSeries = {
			...existingSeries,
			title: "Refreshed Series",
		};
		const client = {
			getSeriesById: vi
				.fn()
				.mockResolvedValueOnce(existingSeries)
				.mockResolvedValueOnce(refreshedSeries),
			getSeriesFolderName: vi.fn(async () => ({
				folder: "Example Series [tvdb-34]",
			})),
			getTags: vi.fn(async () => [{ id: tagId, label: "Keep" }]),
			createTag: vi.fn(),
			updateSeries: vi.fn(async () => existingSeries),
			setSeriesMonitorMode: vi.fn(async () => {}),
		};

		await expect(
			updateSonarrSeries(
				{
					tvdbId,
					title: "Example Series",
					beforeSend,
					baseline: { ...existingSeries, freeformTags: [] },
					form: {
						rootFolderPath: "/series-4k",
						qualityProfileId: updatedQualityProfileId,
						monitored: false,
						monitorNewItems: "none",
						seriesType: "anime",
						seasonFolder: false,
						tags: [tagId],
						freeformTags: [],
					},
					monitoringAction: "all",
					credentials,
				},
				{ client: client as unknown as SonarrClient },
			),
		).resolves.toBe(refreshedSeries);

		expect(client.updateSeries).toHaveBeenCalledWith(
			existingSeries.id,
			expect.objectContaining({
				qualityProfileId: updatedQualityProfileId,
				rootFolderPath: "/series-4k",
				path: "/series-4k/Example Series [tvdb-34]",
				monitored: false,
				monitorNewItems: "none",
				seriesType: "anime",
				seasonFolder: false,
				tags: [tagId],
				statistics: { episodeCount: 12 },
			}),
			credentials,
			{ moveFiles: true, beforeSend },
		);
		expect(client.setSeriesMonitorMode).toHaveBeenCalledWith(
			existingSeries.id,
			"all",
			credentials,
			{ beforeSend },
		);
	});

	it.each([
		{ id: 13 as RadarrMovieId },
		{ path: "/movies/Renamed" },
		{ qualityProfileId: 77 as ProviderQualityProfileId },
		{ tags: [tagId] },
	])("rejects conflicting edits before creating tags (%o)", async (change) => {
		const baseline = { ...createMovie(), freeformTags: [] };
		const form = {
			rootFolderPath: "/movies-4k",
			qualityProfileId: updatedQualityProfileId,
			freeformTags: ["new"],
		};
		const client = { getMovieById: async () => createMovie(change) };
		await expect(
			updateRadarrMovie(
				{ tmdbId, baseline, form, credentials },
				{ client: client as unknown as RadarrClient },
			),
		).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
	});

	it.each([undefined, "/tv ", "/old"])(
		"does not move Sonarr media under a root with a trailing space (%s)",
		async (selectedRoot) => {
			const series = createSeries({
				rootFolderPath: "/tv ",
				path: "/tv /Example Series",
				tags: [tagId],
			});
			const baseline =
				selectedRoot === "/old"
					? createSeries({
							rootFolderPath: "/old",
							path: "/old/Example Series",
						})
					: series;
			const client = {
				getSeriesById: vi.fn(async () => series),
				getSeriesFolderName: vi.fn(async () => ({ folder: "Example Series" })),
				updateSeries: vi.fn(async () => series),
			};

			await updateSonarrSeries(
				{
					tvdbId,
					title: series.title,
					baseline: { ...baseline, freeformTags: [] },
					form: {
						...(selectedRoot === undefined
							? {}
							: { rootFolderPath: selectedRoot }),
						monitored: false,
						tags: baseline.tags,
						freeformTags: [],
					},
					credentials,
				},
				{ client: client as unknown as SonarrClient },
			);

			expect(client.updateSeries).toHaveBeenCalledWith(
				series.id,
				{ ...series, monitored: false },
				credentials,
				{ moveFiles: false },
			);
		},
	);

	it.each([
		{
			step: "monitoringAction",
			userMessage:
				"The series was updated, but Sonarr could not apply the monitoring action.",
		},
		{
			step: "readback",
			userMessage:
				"The series and monitoring changes were saved, but Sonarr could not reload the series.",
		},
	])(
		"distinguishes Sonarr $step failure after saving the edit",
		async ({ step, userMessage }) => {
			const existingSeries = createSeries();
			const updatedSeries = {
				...existingSeries,
				qualityProfileId: updatedQualityProfileId,
			};
			const client = {
				getSeriesById: vi
					.fn()
					.mockResolvedValueOnce(existingSeries)
					.mockRejectedValue(new Error("Readback failed")),
				updateSeries: vi.fn(async () => updatedSeries),
				setSeriesMonitorMode: vi.fn(async () => {
					if (step === "monitoringAction")
						throw new Error("Season pass failed");
				}),
			};

			await expect(
				updateSonarrSeries(
					{
						tvdbId,
						title: existingSeries.title,
						baseline: { ...existingSeries, freeformTags: [] },
						form: {
							qualityProfileId: updatedQualityProfileId,
							freeformTags: [],
						},
						monitoringAction: "all",
						credentials,
					},
					{ client: client as unknown as SonarrClient },
				),
			).rejects.toMatchObject({
				userMessage: expect.stringContaining(userMessage),
				details: { partialSuccess: true, step, seriesId: existingSeries.id },
			});

			expect(client.updateSeries).toHaveBeenCalledExactlyOnceWith(
				existingSeries.id,
				updatedSeries,
				credentials,
				{ moveFiles: false },
			);
			expect(client.setSeriesMonitorMode).toHaveBeenCalledExactlyOnceWith(
				existingSeries.id,
				"all",
				credentials,
				{},
			);
			expect(client.getSeriesById).toHaveBeenCalledTimes(
				step === "readback" ? 2 : 1,
			);
		},
	);

	it.each([
		{ root: undefined, path: "/movies /Anime/Example Movie/", move: false },
		{ root: "/Movies", path: "/Movies/Anime/Example Movie", move: true },
	])(
		"sends the correct Radarr PUT path with moveFiles=$move",
		async ({ root, path, move }) => {
			const currentPath = "/movies /Anime/Example Movie/";
			const fullMovie = createMovie({
				rootFolderPath: "/movies ",
				path: currentPath,
				folderName: currentPath,
				tags: [tagId],
			});
			const fetchMock = vi
				.fn<typeof fetch>()
				.mockResolvedValueOnce(Response.json(fullMovie))
				.mockResolvedValueOnce(Response.json({ ...fullMovie, path }));
			vi.stubGlobal("fetch", fetchMock);

			await updateRadarrMovie(
				{
					tmdbId,
					baseline: { ...fullMovie, freeformTags: [] },
					form: {
						...(root === undefined ? {} : { rootFolderPath: root, tags: [] }),
						monitored: false,
						freeformTags: [],
					},
					credentials,
				},
				{ client: new RadarrClient({ hasUrlPermission: async () => true }) },
			);

			const [url, request] = fetchMock.mock.calls[1] ?? [];
			expect(url).toBe(
				`${credentials.url}/api/v3/movie/${fullMovie.id}?moveFiles=${move}`,
			);
			expect(request?.method).toBe("PUT");
			expect(JSON.parse(String(request?.body))).toEqual({
				...fullMovie,
				rootFolderPath: root ?? fullMovie.rootFolderPath,
				tags: root === undefined ? [tagId] : [],
				path,
				monitored: false,
			});
		},
	);
});
