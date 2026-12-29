/** Focused contract tests for shared Arr RPC orchestration. */
// src/rpc/handlers/arr.handlers.test.ts

import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import {
	type ProviderQualityProfileId,
	parseTmdbId,
	parseTvdbId,
	type RadarrMovieId,
	type SonarrSeriesId,
} from "@/providers/schemas";
import type { ProviderCredentials } from "@/providers/types";
import { ErrorCode } from "@/shared/errors/error.types";
import { connectionRevision } from "./arr-mutation";
import { radarrHandlers } from "./radarr.handlers";
import { sonarrHandlers } from "./sonarr.handlers";

const apiServicesMock = vi.hoisted(() => ({
	captureResetGuard: vi.fn(),
	mappingService: {
		getMapping: vi.fn(),
		resolveMapping: vi.fn(),
		getLinkedAniListIdsByProviderIds: vi.fn(),
	},
	radarrClient: { lookupMovies: vi.fn() },
	radarrLibrary: {
		captureCacheGuard: vi.fn(),
		getMovieSnapshots: vi.fn(),
		getMovieLibraryStatusByTmdbId: vi.fn(),
		upsertMovieSnapshot: vi.fn(),
	},
	scheduleLibraryRefresh: vi.fn(),
	sonarrClient: { lookupSeries: vi.fn() },
	sonarrLibrary: {
		captureCacheGuard: vi.fn(),
		getSeriesSnapshots: vi.fn(),
		getSeriesLibraryStatusByTvdbId: vi.fn(),
		upsertSeriesSnapshot: vi.fn(),
	},
}));

const providerConfigMock = vi.hoisted(() => ({
	getProviderConfig: vi.fn(),
	requireProviderConfig: vi.fn(),
	requireProviderCredentials: vi.fn(),
}));

const addRadarrMovieMock = vi.hoisted(() => vi.fn());
const addSonarrSeriesMock = vi.hoisted(() => vi.fn());
const updateRadarrMovieMock = vi.hoisted(() => vi.fn());
const updateSonarrSeriesMock = vi.hoisted(() => vi.fn());
const bumpProviderLibraryRevisionMock = vi.hoisted(() => vi.fn());

vi.mock("@/background/api-services", () => apiServicesMock);
vi.mock("@/background/provider-config", () => providerConfigMock);

vi.mock("@/providers/radarr/add", () => ({
	addRadarrMovie: addRadarrMovieMock,
}));

vi.mock("@/providers/radarr/edit", () => ({
	updateRadarrMovie: updateRadarrMovieMock,
}));

vi.mock("@/providers/sonarr/add", () => ({
	addSonarrSeries: addSonarrSeriesMock,
}));

vi.mock("@/providers/sonarr/edit", () => ({
	updateSonarrSeries: updateSonarrSeriesMock,
}));

vi.mock("@/rpc/revision-signals", () => ({
	bumpProviderLibraryRevision: bumpProviderLibraryRevisionMock,
}));

const aid = parseAniListId;
const tmdb = parseTmdbId;
const tvdb = parseTvdbId;

const credentials: ProviderCredentials = {
	url: "https://arr.example",
	apiKey: "secret",
};

let revision: string;
const qualityProfileId = 1 as ProviderQualityProfileId;

const sonarrForm = {
	rootFolderPath: "/anime",
	qualityProfileId,
	seriesType: "anime" as const,
	seasonFolder: true,
	tags: [],
	freeformTags: [],
};

const sonarrAddForm = {
	...sonarrForm,
	addOptions: {
		monitor: "all" as const,
		searchForMissingEpisodes: true,
		searchForCutoffUnmetEpisodes: false,
	},
};

const radarrForm = {
	rootFolderPath: "/movies",
	qualityProfileId,
	minimumAvailability: "released" as const,
	tags: [],
	freeformTags: [],
};

const radarrAddForm = {
	...radarrForm,
	addOptions: {
		monitor: "movieOnly" as const,
		searchForMovie: false,
	},
};

const createdSeries = {
	id: 5 as SonarrSeriesId,
	title: "Added Series",
	titleSlug: "added-series",
	tvdbId: tvdb(200),
};

const createdMovie = {
	id: 5 as RadarrMovieId,
	title: "Added Movie",
	titleSlug: "added-movie",
	tmdbId: tmdb(300),
};

const providerOptions = {
	providers: {
		sonarr: { defaults: sonarrAddForm },
		radarr: { defaults: radarrAddForm },
	},
};

const statusSource = { source: "anilist", id: aid(100) } as const;
const statusCases = [
	{
		name: "Sonarr",
		provider: "sonarr" as const,
		id: tvdb(200),
		mapping: {
			kind: "mapped" as const,
			source: "auto" as const,
			providerId: 200,
			season: 3,
			matchedTitle: "Series match",
		},
		payloadKey: "series" as const,
		payload: createdSeries,
		library: apiServicesMock.sonarrLibrary.getSeriesLibraryStatusByTvdbId,
		run: (input: Parameters<typeof sonarrHandlers.getSeriesStatus>[0]) =>
			sonarrHandlers.getSeriesStatus(input),
	},
	{
		name: "Radarr",
		provider: "radarr" as const,
		id: tmdb(300),
		mapping: {
			kind: "mapped" as const,
			source: "upstream" as const,
			providerId: 300,
		},
		payloadKey: "movie" as const,
		payload: createdMovie,
		library: apiServicesMock.radarrLibrary.getMovieLibraryStatusByTmdbId,
		run: (input: Parameters<typeof radarrHandlers.getMovieStatus>[0]) =>
			radarrHandlers.getMovieStatus(input),
	},
];

describe("Arr RPC handlers", () => {
	beforeEach(async () => {
		vi.resetAllMocks();
		revision = await connectionRevision(credentials);

		providerConfigMock.requireProviderConfig.mockResolvedValue({
			credentials,
			options: providerOptions,
		});
		apiServicesMock.mappingService.getMapping.mockImplementation(
			(provider) =>
				statusCases.find((entry) => entry.provider === provider)?.mapping,
		);

		apiServicesMock.captureResetGuard.mockReturnValue(() => true);
		apiServicesMock.sonarrLibrary.captureCacheGuard.mockReturnValue(() => true);
		apiServicesMock.radarrLibrary.captureCacheGuard.mockReturnValue(() => true);
		apiServicesMock.sonarrLibrary.upsertSeriesSnapshot.mockResolvedValue(true);
		apiServicesMock.radarrLibrary.upsertMovieSnapshot.mockResolvedValue(true);
	});

	const searches = [
		{
			provider: "sonarr",
			result: createdSeries,
			id: createdSeries.tvdbId,
			idsKey: "libraryTvdbIds",
			linkedKey: "linkedAniListIdsByTvdbId",
			lookup: apiServicesMock.sonarrClient.lookupSeries,
			library: apiServicesMock.sonarrLibrary.getSeriesSnapshots,
			run: () => sonarrHandlers.searchSonarr({ term: "Series" }),
		},
		{
			provider: "radarr",
			result: createdMovie,
			id: createdMovie.tmdbId,
			idsKey: "libraryTmdbIds",
			linkedKey: "linkedAniListIdsByTmdbId",
			lookup: apiServicesMock.radarrClient.lookupMovies,
			library: apiServicesMock.radarrLibrary.getMovieSnapshots,
			run: () => radarrHandlers.searchRadarr({ term: "Movie" }),
		},
	];

	it.each(searches)(
		"preserves $provider results and linked IDs when the library is unavailable",
		async ({
			provider,
			result,
			id,
			idsKey,
			linkedKey,
			lookup,
			library,
			run,
		}) => {
			providerConfigMock.requireProviderCredentials.mockResolvedValue(
				credentials,
			);
			lookup.mockResolvedValue([result]);
			library.mockRejectedValue(
				new Error(`library failure ${credentials.apiKey}`),
			);
			apiServicesMock.mappingService.getLinkedAniListIdsByProviderIds.mockResolvedValue(
				new Map([[id, [aid(100)]]]),
			);
			const log = vi.spyOn(console, "error").mockImplementation(() => {});

			await expect(run()).resolves.toEqual({
				results: [result],
				[idsKey]: null,
				[linkedKey]: { [id]: [100] },
			});
			expect(
				apiServicesMock.mappingService.getLinkedAniListIdsByProviderIds,
			).toHaveBeenCalledWith(provider, new Set([id]));
			expect(log).toHaveBeenCalled();
			expect(JSON.stringify(log.mock.calls)).not.toContain(credentials.apiKey);
		},
	);

	it.each(searches)(
		"propagates $provider lookup errors",
		async ({ lookup, library, run }) => {
			providerConfigMock.requireProviderCredentials.mockResolvedValue(
				credentials,
			);
			const error = new Error("lookup failed");
			lookup.mockRejectedValue(error);
			library.mockResolvedValue([]);

			await expect(run()).rejects.toBe(error);
		},
	);

	it.each(statusCases)(
		"returns unknown status without resolving when $name is unconfigured",
		async ({ run, library }) => {
			providerConfigMock.getProviderConfig.mockResolvedValue(null);

			await expect(run({ source: statusSource })).resolves.toEqual({
				mapping: {
					kind: "unmapped",
					hadResolveAttempt: false,
				},
				isInLibrary: null,
			});

			expect(providerConfigMock.getProviderConfig).toHaveBeenCalledOnce();
			expect(
				apiServicesMock.mappingService.resolveMapping,
			).not.toHaveBeenCalled();
			expect(library).not.toHaveBeenCalled();
		},
	);

	for (const statusCase of statusCases) {
		it.each([
			{ label: "present", membership: true, includePayload: true },
			{
				label: "confirmed absent with optional lookup data",
				membership: false,
				includePayload: true,
			},
			{
				label: "unknown without a wire reason",
				membership: null,
				includePayload: false,
			},
		])(
			`uses one ${statusCase.name} config snapshot and preserves $label status shape`,
			async ({ membership, includePayload }) => {
				const input = {
					source: statusSource,
					title: "User title",
					metadata: null,
					force_mapping_retry: true,
					force_verify: true,
				};
				providerConfigMock.getProviderConfig.mockResolvedValue(credentials);
				apiServicesMock.mappingService.resolveMapping.mockResolvedValue(
					statusCase.mapping,
				);
				statusCase.library.mockResolvedValue({
					provider: statusCase.provider,
					providerId: statusCase.id,
					isInLibrary: membership,
					...(membership === null
						? { libraryUnknownReason: "library-check-failed" }
						: {}),
					...(includePayload
						? { [statusCase.payloadKey]: statusCase.payload }
						: {}),
				});

				await expect(statusCase.run(input)).resolves.toEqual({
					mapping: statusCase.mapping,
					connectionRevision: revision,
					isInLibrary: membership,
					...(includePayload
						? { [statusCase.payloadKey]: statusCase.payload }
						: {}),
				});

				expect(providerConfigMock.getProviderConfig).toHaveBeenCalledOnce();
				expect(
					apiServicesMock.mappingService.resolveMapping,
				).toHaveBeenCalledOnce();
				expect(
					apiServicesMock.mappingService.resolveMapping,
				).toHaveBeenCalledWith(statusCase.provider, statusSource, aid(100), {
					forceRetry: true,
					title: "User title",
					metadata: null,
				});
				const libraryInput = statusCase.library.mock.calls[0]?.[0];
				expect(statusCase.library).toHaveBeenCalledWith({
					...(statusCase.provider === "sonarr"
						? { tvdbId: statusCase.id }
						: { tmdbId: statusCase.id }),
					credentials,
					forceVerify: true,
					onCacheChanged: expect.any(Function),
				});
				expect(bumpProviderLibraryRevisionMock).not.toHaveBeenCalled();
				await libraryInput.onCacheChanged();
				expect(bumpProviderLibraryRevisionMock).toHaveBeenCalledExactlyOnceWith(
					statusCase.provider,
				);
			},
		);

		it(`preserves invalid mapped ${statusCase.name} IDs without library I/O`, async () => {
			const invalidMapping = {
				...statusCase.mapping,
				providerId: Number.MAX_SAFE_INTEGER + 1,
			};
			providerConfigMock.getProviderConfig.mockResolvedValue(credentials);
			apiServicesMock.mappingService.resolveMapping.mockResolvedValue(
				invalidMapping,
			);

			await expect(statusCase.run({ source: statusSource })).resolves.toEqual({
				mapping: invalidMapping,
				isInLibrary: null,
			});

			expect(providerConfigMock.getProviderConfig).toHaveBeenCalledOnce();
			expect(statusCase.library).not.toHaveBeenCalled();
		});

		for (const mapping of [
			{ kind: "ignored" },
			{
				kind: "ambiguous",
				targets: [{ provider: "sonarr", providerId: tvdb(999), season: 2 }],
			},
			{
				kind: "unmapped",
				hadResolveAttempt: true,
				rejectedProviderIds: [0, -1],
			},
		] as const) {
			it(`preserves ${mapping.kind} ${statusCase.name} mapping evidence`, async () => {
				providerConfigMock.getProviderConfig.mockResolvedValue(credentials);
				apiServicesMock.mappingService.resolveMapping.mockResolvedValue(
					mapping,
				);

				await expect(statusCase.run({ source: statusSource })).resolves.toEqual(
					{
						mapping,
						isInLibrary: null,
					},
				);

				expect(providerConfigMock.getProviderConfig).toHaveBeenCalledOnce();
				expect(statusCase.library).not.toHaveBeenCalled();
			});
		}

		it.each(["reset", "credential rotation"] as const)(
			`skips ${statusCase.name} library reads when %s begins during mapping`,
			async (transition) => {
				let current = true;
				apiServicesMock.captureResetGuard.mockReturnValue(() =>
					transition === "reset" ? current : true,
				);
				const captureCacheGuard =
					statusCase.provider === "sonarr"
						? apiServicesMock.sonarrLibrary.captureCacheGuard
						: apiServicesMock.radarrLibrary.captureCacheGuard;
				captureCacheGuard.mockReturnValue(() =>
					transition === "credential rotation" ? current : true,
				);
				providerConfigMock.getProviderConfig.mockResolvedValue(credentials);

				let completeMapping!: (mapping: typeof statusCase.mapping) => void;
				const mappingPending = new Promise<typeof statusCase.mapping>(
					(resolve) => {
						completeMapping = resolve;
					},
				);
				apiServicesMock.mappingService.resolveMapping.mockReturnValueOnce(
					mappingPending,
				);

				const pendingStatus = statusCase.run({ source: statusSource });
				await vi.waitFor(() =>
					expect(
						apiServicesMock.mappingService.resolveMapping,
					).toHaveBeenCalledOnce(),
				);
				current = false;
				completeMapping(statusCase.mapping);

				await expect(pendingStatus).resolves.toEqual({
					mapping: statusCase.mapping,
					isInLibrary: null,
				});
				expect(statusCase.library).not.toHaveBeenCalled();
			},
		);
	}

	it.each([
		{
			name: "Sonarr",
			provider: "sonarr" as const,
			created: createdSeries,
			setup: () => {
				addSonarrSeriesMock.mockResolvedValue(createdSeries);
			},
			run: () =>
				sonarrHandlers.addToSonarr({
					source: statusSource,
					connectionRevision: revision,
					tvdbId: createdSeries.tvdbId,
					title: createdSeries.title,
					form: sonarrAddForm,
				}),
			expectCacheUpdate: () => {
				expect(
					apiServicesMock.sonarrLibrary.upsertSeriesSnapshot,
				).toHaveBeenCalledWith(
					expect.objectContaining({
						id: createdSeries.id,
						tvdbId: createdSeries.tvdbId,
						title: createdSeries.title,
					}),
					credentials,
				);
			},
		},
		{
			name: "Radarr",
			provider: "radarr" as const,
			created: createdMovie,
			setup: () => {
				addRadarrMovieMock.mockResolvedValue(createdMovie);
			},
			run: () =>
				radarrHandlers.addToRadarr({
					source: statusSource,
					connectionRevision: revision,
					tmdbId: createdMovie.tmdbId,
					title: createdMovie.title,
					form: radarrAddForm,
				}),
			expectCacheUpdate: () => {
				expect(
					apiServicesMock.radarrLibrary.upsertMovieSnapshot,
				).toHaveBeenCalledWith(
					expect.objectContaining({
						id: createdMovie.id,
						tmdbId: createdMovie.tmdbId,
						title: createdMovie.title,
					}),
					credentials,
				);
			},
		},
	])(
		"updates cache and revision after adding to $name",
		async ({ provider, created, setup, run, expectCacheUpdate }) => {
			setup();

			await expect(run()).resolves.toBe(created);

			expectCacheUpdate();
			expect(apiServicesMock.scheduleLibraryRefresh).toHaveBeenCalledWith(
				provider,
			);
			expect(bumpProviderLibraryRevisionMock).toHaveBeenCalledWith(provider);
		},
	);

	it("blocks an old destination both before lookup and before sending", async () => {
		const input = {
			source: statusSource,
			connectionRevision: revision,
			tvdbId: createdSeries.tvdbId,
			title: createdSeries.title,
			form: sonarrAddForm,
		};
		const changed = { ...input, connectionRevision: "previous" };
		await expect(sonarrHandlers.addToSonarr(changed)).rejects.toMatchObject({
			code: ErrorCode.VALIDATION_ERROR,
		});
		expect(addSonarrSeriesMock).not.toHaveBeenCalled();

		addSonarrSeriesMock.mockImplementationOnce(async ({ beforeSend }) => {
			apiServicesMock.mappingService.getMapping.mockResolvedValueOnce({
				kind: "unmapped",
			});
			await beforeSend();
			return createdSeries;
		});
		await expect(sonarrHandlers.addToSonarr(input)).rejects.toMatchObject({
			code: ErrorCode.VALIDATION_ERROR,
		});

		let current = true;
		apiServicesMock.sonarrLibrary.captureCacheGuard.mockReturnValue(
			() => current,
		);
		addSonarrSeriesMock.mockImplementation(async ({ beforeSend }) => {
			current = false;
			await beforeSend();
			return createdSeries;
		});
		await expect(sonarrHandlers.addToSonarr(input)).rejects.toMatchObject({
			code: ErrorCode.VALIDATION_ERROR,
		});
		expect(
			apiServicesMock.sonarrLibrary.upsertSeriesSnapshot,
		).not.toHaveBeenCalled();
	});

	const mutations = [
		{
			name: "Sonarr add",
			provider: "sonarr",
			result: createdSeries,
			remote: addSonarrSeriesMock,
			upsert: apiServicesMock.sonarrLibrary.upsertSeriesSnapshot,
			run: () =>
				sonarrHandlers.addToSonarr({
					source: statusSource,
					connectionRevision: revision,
					tvdbId: tvdb(200),
					title: "Series",
					form: sonarrAddForm,
				}),
		},
		{
			name: "Sonarr update",
			provider: "sonarr",
			result: createdSeries,
			remote: updateSonarrSeriesMock,
			upsert: apiServicesMock.sonarrLibrary.upsertSeriesSnapshot,
			run: () =>
				sonarrHandlers.updateSonarrSeries({
					source: statusSource,
					connectionRevision: revision,
					tvdbId: tvdb(200),
					title: "Series",
					baseline: {
						...sonarrForm,
						id: createdSeries.id,
						path: "/anime/Example",
					},
					form: sonarrForm,
				}),
		},
		{
			name: "Radarr add",
			provider: "radarr",
			result: createdMovie,
			remote: addRadarrMovieMock,
			upsert: apiServicesMock.radarrLibrary.upsertMovieSnapshot,
			run: () =>
				radarrHandlers.addToRadarr({
					source: statusSource,
					connectionRevision: revision,
					tmdbId: tmdb(300),
					title: "Movie",
					form: radarrAddForm,
				}),
		},
		{
			name: "Radarr update",
			provider: "radarr",
			result: createdMovie,
			remote: updateRadarrMovieMock,
			upsert: apiServicesMock.radarrLibrary.upsertMovieSnapshot,
			run: () =>
				radarrHandlers.updateRadarrMovie({
					source: statusSource,
					connectionRevision: revision,
					tmdbId: tmdb(300),
					title: "Movie",
					baseline: {
						...radarrForm,
						id: createdMovie.id,
						path: "/movies/Example",
					},
					form: radarrForm,
				}),
		},
	];

	it.each(mutations)(
		"returns $name success when local maintenance fails",
		async ({ provider, result, remote, upsert, run }) => {
			remote.mockResolvedValue(result);
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				for (const failure of [upsert, bumpProviderLibraryRevisionMock]) {
					vi.clearAllMocks();
					failure.mockRejectedValueOnce(
						new Error(`cache failure ${credentials.apiKey}`),
					);
					await expect(run()).resolves.toBe(result);
					expect(apiServicesMock.scheduleLibraryRefresh).toHaveBeenCalledWith(
						provider,
					);
					expect(upsert).toHaveBeenCalledOnce();
					if (failure === upsert) {
						expect(bumpProviderLibraryRevisionMock).not.toHaveBeenCalled();
					} else {
						expect(bumpProviderLibraryRevisionMock).toHaveBeenCalledWith(
							provider,
						);
					}
					expect(log).toHaveBeenCalled();
					expect(JSON.stringify(log.mock.calls)).not.toContain(
						credentials.apiKey,
					);
				}
			} finally {
				log.mockRestore();
			}
		},
	);

	it.each(mutations)(
		"rejects remote $name failures without cache maintenance",
		async ({ remote, upsert, run }) => {
			remote.mockRejectedValue(new Error("remote failure"));
			await expect(run()).rejects.toBeDefined();
			expect(upsert).not.toHaveBeenCalled();
			expect(apiServicesMock.scheduleLibraryRefresh).not.toHaveBeenCalled();
			expect(bumpProviderLibraryRevisionMock).not.toHaveBeenCalled();
		},
	);

	it.each(["monitoringAction", "readback"])(
		"requests one Sonarr reconciliation after a %s failure",
		async (step) => {
			const partialSuccessError = {
				code: ErrorCode.API_ERROR,
				message: "Update partly succeeded",
				userMessage: "Update partly succeeded",
				details: { partialSuccess: true, step },
				timestamp: Date.now(),
			};

			updateSonarrSeriesMock.mockRejectedValue(partialSuccessError);

			await expect(
				sonarrHandlers.updateSonarrSeries({
					source: statusSource,
					connectionRevision: revision,
					tvdbId: tvdb(200),
					title: "Updated Series",
					baseline: {
						...sonarrForm,
						id: createdSeries.id,
						path: "/anime/Example",
					},
					form: sonarrForm,
				}),
			).rejects.toMatchObject({
				code: ErrorCode.API_ERROR,
				userMessage: partialSuccessError.userMessage,
				details: { partialSuccess: true, step },
			});

			expect(
				apiServicesMock.scheduleLibraryRefresh,
			).toHaveBeenCalledExactlyOnceWith("sonarr");
			expect(
				apiServicesMock.sonarrLibrary.upsertSeriesSnapshot,
			).not.toHaveBeenCalled();
			expect(bumpProviderLibraryRevisionMock).not.toHaveBeenCalled();
		},
	);
});
