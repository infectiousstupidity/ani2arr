import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import { parseMyAnimeListId } from "@/myanimelist/types";
import { parseTmdbId, parseTvdbId } from "@/providers/schemas";
import { SeerrClient } from "@/providers/seerr/client";
import { ErrorCode } from "@/shared/errors/error.types";
import { seerrHandlers } from "./seerr.handlers";

const apiServicesMock = vi.hoisted(() => ({
	anilistMetadataStore: {
		getMetadata: vi.fn(),
	},
	resolveSeerrAutomaticTarget: vi.fn(),
	mappingService: {
		getSeerrTarget: vi.fn(),
		listAllSeerrTargets: vi.fn(),
	},
	seerrClient: {
		requestMedia: vi.fn(),
		getMediaStatus: vi.fn(),
		getMediaDetails: vi.fn(),
	},
}));

const requireSeerrConnectionMock = vi.hoisted(() => vi.fn());

const manualStoreMock = vi.hoisted(() => ({
	clearManualSeerrTarget: vi.fn(),
	setManualSeerrTarget: vi.fn(),
}));

const bumpSeerrRequestRevisionMock = vi.hoisted(() => vi.fn());
const bumpMappingsRevisionMock = vi.hoisted(() => vi.fn());
const getUniqueAniListIdForSourceMock = vi.hoisted(() => vi.fn());

vi.mock("@/background/api-services", () => apiServicesMock);

vi.mock("@/background/provider-config", () => ({
	requireSeerrConnection: requireSeerrConnectionMock,
}));

vi.mock("@/mapping/manual.store", () => manualStoreMock);

vi.mock("@/mapping/upstream.store", () => ({
	getUniqueAniListIdForSource: getUniqueAniListIdForSourceMock,
}));

vi.mock("@/rpc/revision-signals", () => ({
	bumpMappingsRevision: bumpMappingsRevisionMock,
	bumpSeerrRequestRevision: bumpSeerrRequestRevisionMock,
}));

const aid = parseAniListId;
const mal = parseMyAnimeListId;
const tmdb = parseTmdbId;

describe("seerrHandlers", () => {
	beforeEach(() => {
		vi.resetAllMocks();

		getUniqueAniListIdForSourceMock.mockResolvedValue(null);
		manualStoreMock.clearManualSeerrTarget.mockImplementation(async () => {});
		manualStoreMock.setManualSeerrTarget.mockImplementation(async () => {});
		bumpMappingsRevisionMock.mockImplementation(async () => {});
	});

	it.each([
		{ name: "linked", linkedAniListId: aid(100) },
		{ name: "unlinked", linkedAniListId: null },
	])(
		"reads a $name MAL target with one link lookup",
		async ({ linkedAniListId }) => {
			const source = { source: "mal", id: mal(5114) } as const;
			const target = {
				...(linkedAniListId === null ? {} : { anilistId: linkedAniListId }),
				mediaType: "movie" as const,
				tmdbId: tmdb(123),
				source: "manual" as const,
			};
			getUniqueAniListIdForSourceMock.mockResolvedValue(linkedAniListId);
			apiServicesMock.mappingService.getSeerrTarget.mockResolvedValue(target);

			await expect(
				seerrHandlers.getSeerrTarget({ source, mediaType: "movie" }),
			).resolves.toBe(target);

			expect(getUniqueAniListIdForSourceMock).toHaveBeenCalledOnce();
			expect(getUniqueAniListIdForSourceMock).toHaveBeenCalledWith(source);
			expect(
				apiServicesMock.mappingService.getSeerrTarget,
			).toHaveBeenCalledWith(source, "movie", linkedAniListId);
		},
	);

	it.each([
		{ name: "linked", linkedAniListId: aid(100) },
		{ name: "unlinked", linkedAniListId: null },
	])(
		"resolves a $name MAL target with the original source",
		async ({ linkedAniListId }) => {
			const source = { source: "mal", id: mal(5114) } as const;
			getUniqueAniListIdForSourceMock.mockResolvedValue(linkedAniListId);
			apiServicesMock.resolveSeerrAutomaticTarget.mockResolvedValue(null);

			await seerrHandlers.getSeerrTarget({
				source,
				mediaType: "movie",
				title: "Perfect Blue",
			});

			expect(getUniqueAniListIdForSourceMock).toHaveBeenCalledOnce();
			expect(apiServicesMock.resolveSeerrAutomaticTarget).toHaveBeenCalledWith({
				source,
				anilistId: linkedAniListId,
				mediaType: "movie",
				title: "Perfect Blue",
			});
		},
	);

	it.each([
		{ name: "linked", linkedAniListId: aid(100) },
		{ name: "unlinked", linkedAniListId: null },
	])(
		"stores a TMDB-only manual TV target for a $name MAL source",
		async ({ linkedAniListId }) => {
			const input = {
				source: { source: "mal", id: mal(5114) } as const,
				mediaType: "tv" as const,
				tmdbId: tmdb(123),
				seasons: [2],
			};
			getUniqueAniListIdForSourceMock.mockResolvedValue(linkedAniListId);

			await expect(seerrHandlers.setManualSeerrTarget(input)).resolves.toEqual({
				ok: true,
			});

			expect(getUniqueAniListIdForSourceMock).toHaveBeenCalledOnce();
			expect(manualStoreMock.setManualSeerrTarget).toHaveBeenCalledWith(
				input.source,
				{
					mediaType: "tv",
					tmdbId: input.tmdbId,
					seasons: input.seasons,
				},
				linkedAniListId ?? undefined,
			);
			expect(bumpMappingsRevisionMock).toHaveBeenCalledOnce();
		},
	);

	it("rejects malformed runtime IDs, media types, and seasons", async () => {
		const source = { source: "mal", id: mal(5114) } as const;
		await expect(
			seerrHandlers.getSeerrTarget({
				source,
				mediaType: "series" as "tv",
			}),
		).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
		await expect(
			seerrHandlers.setManualSeerrTarget({
				source,
				mediaType: "tv",
				tmdbId: tmdb(1),
				seasons: [-1],
			}),
		).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
		expect(getUniqueAniListIdForSourceMock).not.toHaveBeenCalled();
		expect(manualStoreMock.setManualSeerrTarget).not.toHaveBeenCalled();
		expect(bumpMappingsRevisionMock).not.toHaveBeenCalled();
	});

	it.each([
		{
			name: "request media type",
			call: () =>
				seerrHandlers.requestInSeerr({
					mediaType: "series" as "tv",
					tmdbId: tmdb(1),
					seasons: [1],
				}),
		},
		{
			name: "request TVDB ID",
			call: () =>
				seerrHandlers.requestInSeerr({
					mediaType: "tv",
					tmdbId: tmdb(1),
					tvdbId: 0 as ReturnType<typeof parseTvdbId>,
					seasons: [1],
				}),
		},
		{
			name: "status seasons",
			call: () =>
				seerrHandlers.getSeerrMediaStatus({
					mediaType: "tv",
					tmdbId: tmdb(1),
					seasons: [-1],
				}),
		},
		{
			name: "details TMDB ID",
			call: () =>
				seerrHandlers.getSeerrMediaDetails({
					mediaType: "movie",
					tmdbId: Number.NaN as ReturnType<typeof tmdb>,
				}),
		},
	])("rejects invalid $name before provider calls", async ({ call }) => {
		await expect(call()).rejects.toMatchObject({
			code: ErrorCode.VALIDATION_ERROR,
		});
		expect(requireSeerrConnectionMock).not.toHaveBeenCalled();
		expect(apiServicesMock.seerrClient.requestMedia).not.toHaveBeenCalled();
		expect(apiServicesMock.seerrClient.getMediaStatus).not.toHaveBeenCalled();
		expect(apiServicesMock.seerrClient.getMediaDetails).not.toHaveBeenCalled();
	});

	describe("request creation", () => {
		const input = {
			mediaType: "tv" as const,
			tmdbId: tmdb(701),
			seasons: [2, 3],
		};
		const fetchMock = vi.fn<typeof fetch>();
		beforeEach(() => {
			const client = new SeerrClient({ hasUrlPermission: async () => true });
			apiServicesMock.seerrClient.requestMedia.mockImplementation(
				client.requestMedia.bind(client),
			);
			requireSeerrConnectionMock.mockResolvedValue({
				url: "https://seerr.example",
				auth: { mode: "session" },
				account: { id: 2, displayName: "Member" },
			});
			vi.stubGlobal("fetch", fetchMock);
			fetchMock.mockResolvedValueOnce(
				Response.json({ id: 2, displayName: "Member" }),
			);
		});
		afterEach(() => {
			vi.unstubAllGlobals();
		});

		it("publishes only verified creation and credits only the new season, not the nested request history", async () => {
			fetchMock.mockResolvedValueOnce(
				Response.json(
					{
						id: 2,
						type: "tv",
						status: 1,
						is4k: false,
						requestedBy: { id: 2, permissions: 32 },
						media: {
							mediaType: "tv",
							tmdbId: 701,
							requests: [{ id: 1, seasons: [{ seasonNumber: 2 }] }],
						},
						seasons: [{ id: 2, seasonNumber: 3, status: 1 }],
					},
					{ status: 201 },
				),
			);
			await expect(
				seerrHandlers.requestInSeerr(input, "origin"),
			).resolves.toEqual({ id: 2, status: 1, seasons: [3] });
			expect(bumpSeerrRequestRevisionMock).toHaveBeenCalledExactlyOnceWith({
				mediaType: "tv",
				tmdbId: 701,
				origin: "origin",
			});
		});

		it.each([201, 202, 409])(
			"does not publish success or retry an unconfirmed HTTP %i",
			async (status) => {
				fetchMock.mockResolvedValueOnce(
					Response.json(
						{ message: "No seasons available to request" },
						{ status },
					),
				);
				await expect(seerrHandlers.requestInSeerr(input)).rejects.toMatchObject(
					{ details: { status } },
				);
				expect(bumpSeerrRequestRevisionMock).not.toHaveBeenCalled();
				expect(fetchMock).toHaveBeenCalledTimes(2);
			},
		);
	});

	it("returns AniList entries sharing the same effective Seerr target", async () => {
		apiServicesMock.mappingService.listAllSeerrTargets.mockResolvedValue([
			{
				anilistId: aid(100),
				mediaType: "movie",
				tmdbId: tmdb(123),
				source: "manual",
			},
			{
				anilistId: aid(200),
				mediaType: "movie",
				tmdbId: tmdb(123),
				source: "anibridge",
			},
			{
				anilistId: aid(300),
				mediaType: "movie",
				tmdbId: tmdb(999),
				source: "anibridge",
			},
		]);
		apiServicesMock.anilistMetadataStore.getMetadata.mockResolvedValue({
			metadata: [
				{
					id: aid(100),
					titles: {
						romaji: "Perfect Blue",
					},
					format: "MOVIE",
					seasonYear: 1998,
					coverImage: {
						medium: null,
						large: "https://img.example/perfect-blue.jpg",
					},
				},
			],
		});

		await expect(
			seerrHandlers.getSeerrLinkedAniListEntries({
				mediaType: "movie",
				tmdbId: tmdb(123),
			}),
		).resolves.toEqual([
			{
				anilistId: aid(100),
				title: "Perfect Blue",
				format: "MOVIE",
				year: 1998,
				coverImage: "https://img.example/perfect-blue.jpg",
			},
			{
				anilistId: aid(200),
			},
		]);
	});
});
