import { afterEach, expect, it, vi } from "vitest";
import type { AniListSeason } from "@/anilist/types";
import { updatePublicOptions } from "@/settings/store";
import { anilistHandlers } from "./anilist.handlers";

afterEach(() => {
	vi.unstubAllGlobals();
});

it("rejects seasons outside the supported range before calling AniList", async () => {
	const fetchMock = vi.fn();
	vi.stubGlobal("fetch", fetchMock);

	for (const [season, year] of [
		["SPRING", 1899],
		["SPRING", 2100],
		["SPRING", 2024.5],
		["AUTUMN", 2024],
	] as const) {
		await expect(
			anilistHandlers.fetchAniListSeason(season as AniListSeason, year),
		).rejects.toThrow("Invalid AniList season.");
	}
	expect(fetchMock).not.toHaveBeenCalled();
});

it("returns season entries as bulk sources in the preferred title language", async () => {
	await updatePublicOptions({ type: "titleLanguage", value: "native" });
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({
			ok: true,
			status: 200,
			headers: new Headers(),
			json: async () => ({
				data: {
					Page: {
						pageInfo: { currentPage: 1, hasNextPage: false },
						media: [
							{
								id: 9,
								type: "ANIME",
								isAdult: false,
								season: "FALL",
								seasonYear: 1900,
								format: "MOVIE",
								title: {
									english: "English",
									romaji: "Romaji",
									native: "Native",
								},
								coverImage: { large: null, medium: "m.jpg" },
							},
						],
					},
				},
			}),
		})),
	);

	await expect(
		anilistHandlers.fetchAniListSeason("FALL", 1900),
	).resolves.toEqual([
		{
			anilistId: 9,
			title: "Native",
			format: "MOVIE",
			seasonYear: 1900,
			coverImage: "m.jpg",
		},
	]);
});

it("reports an AniList season rate limit with the wait before retrying", async () => {
	const fetchMock = vi.fn(async () => ({
		ok: false,
		status: 429,
		headers: new Headers({ "Retry-After": "42" }),
	}));
	vi.stubGlobal("fetch", fetchMock);

	await expect(
		anilistHandlers.fetchAniListSeason("WINTER", 2024),
	).rejects.toMatchObject({
		code: "API_ERROR",
		userMessage:
			"AniList rate limit reached. Wait 42 seconds before trying again.",
		details: { status: 429 },
	});
	expect(fetchMock).toHaveBeenCalledOnce();
});
