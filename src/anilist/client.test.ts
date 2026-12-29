/** Focused tests for AniList client response and error mapping. */
// src/anilist/client.test.ts

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AniListError, parseAniListId } from "@/anilist/types";

// The client keeps a module-level rate-limit cooldown, so each test loads a fresh copy.
let fetchAniListMedia: typeof import("./client").fetchAniListMedia;
let fetchAniListSeasonEntries: typeof import("./client").fetchAniListSeasonEntries;

beforeEach(async () => {
	vi.resetModules();
	({ fetchAniListMedia, fetchAniListSeasonEntries } = await import("./client"));
});

const response = (
	payload: unknown,
	options: { ok?: boolean; status?: number; headers?: Headers } = {},
): Response =>
	({
		ok: options.ok ?? true,
		status: options.status ?? 200,
		headers: options.headers ?? new Headers(),
		json: async () => payload,
	}) as Response;

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("AniList client", () => {
	it("throws GraphQL errors with useful messages", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				response({ errors: [{ message: "AniList exploded", status: 500 }] }),
			),
		);

		await expect(fetchAniListMedia(parseAniListId(301))).rejects.toMatchObject({
			message: "AniList GraphQL Error: AniList exploded",
			status: 500,
		});
	});

	it("respects Retry-After on GraphQL rate limits returned with HTTP 200", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				response(
					{ errors: [{ status: 429, message: "Rate limited" }] },
					{
						headers: new Headers({ "Retry-After": "2" }),
					},
				),
			),
		);

		await expect(fetchAniListMedia(parseAniListId(302))).rejects.toMatchObject({
			name: "AniListError",
			status: 429,
			retryAfterMs: 2000,
		} satisfies Partial<AniListError>);
	});

	it("normalizes nullable fields and filters invalid relation edges", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				response({
					data: {
						Media: {
							id: 501,
							format: "BRAND_NEW_FORMAT",
							title: { romaji: "Current", english: null },
							synonyms: ["Alias", null, 123],
							relations: {
								edges: [
									null,
									{ relationType: null, node: { id: 1 } },
									{ relationType: "SEQUEL", node: { id: null } },
									{
										relationType: "PREQUEL",
										node: {
											id: 500,
											format: "TV",
											title: { english: "Prequel" },
										},
									},
								],
							},
							coverImage: { large: "large.jpg", medium: null },
						},
					},
				}),
			),
		);

		const result = await fetchAniListMedia(parseAniListId(501));

		expect(result).toMatchObject({
			id: 501,
			format: null,
			title: { romaji: "Current" },
			synonyms: ["Alias"],
			relations: {
				edges: [
					{
						relationType: "PREQUEL",
						node: {
							id: 500,
							format: "TV",
							title: { english: "Prequel" },
						},
					},
				],
			},
			coverImage: { large: "large.jpg", medium: null },
		});
	});

	it("throws when response lacks media", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => response({ data: { Media: null } })),
		);

		await expect(fetchAniListMedia(parseAniListId(401))).rejects.toThrow(
			"AniList response missing media for 401",
		);
	});
});

const seasonEntry = (id: number, overrides: Record<string, unknown> = {}) => ({
	id,
	type: "ANIME",
	isAdult: false,
	season: "SPRING",
	seasonYear: 2024,
	format: "TV",
	title: { english: `Title ${id}` },
	coverImage: { large: `${id}.jpg`, medium: null },
	...overrides,
});

const seasonPage = (
	currentPage: number,
	ids: number[],
	hasNextPage: boolean,
): Response =>
	response({
		data: {
			Page: {
				pageInfo: { currentPage, hasNextPage },
				media: ids.map((id) => seasonEntry(id)),
			},
		},
	});

const ids = (from: number, count: number) =>
	Array.from({ length: count }, (_, index) => from + index);

const requestedPages = (fetchMock: ReturnType<typeof vi.fn>) =>
	fetchMock.mock.calls.map(
		([, init]) =>
			(
				JSON.parse((init as RequestInit).body as string) as {
					variables: { page: number };
				}
			).variables.page,
	);

describe("AniList season pagination", () => {
	it("reads pages in order until AniList reports no next page and deduplicates IDs", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(seasonPage(1, ids(1, 50), true))
			.mockResolvedValueOnce(seasonPage(2, [50, 51, 51, 52], false));
		vi.stubGlobal("fetch", fetchMock);

		const entries = await fetchAniListSeasonEntries("SPRING", 2024);

		expect(requestedPages(fetchMock)).toEqual([1, 2]);
		expect(entries.map((entry) => entry.id)).toEqual(ids(1, 52));
		expect(entries[0]).toEqual({
			id: 1,
			titles: { english: "Title 1" },
			seasonYear: 2024,
			format: "TV",
			coverImage: { large: "1.jpg", medium: null },
		});
		expect(
			JSON.parse(fetchMock.mock.calls[0]?.[1].body as string).variables,
		).toEqual({ season: "SPRING", seasonYear: 2024, page: 1, perPage: 50 });
	});

	it("fails when a page before the last is not full", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce(seasonPage(1, ids(1, 49), true)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList returned a partial season page 1",
		);
	});

	it("fails when AniList repeats a page", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(seasonPage(1, ids(1, 50), true))
				.mockResolvedValueOnce(seasonPage(2, ids(1, 50), true)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList repeated season page 2",
		);
	});

	it("fails when AniList answers with a different page number", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(seasonPage(1, ids(1, 50), true))
				.mockResolvedValueOnce(seasonPage(1, ids(51, 10), false)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList returned an invalid season page 2",
		);
	});

	it("fails instead of dropping adult or invalid entries", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce(
				response({
					data: {
						Page: {
							pageInfo: { currentPage: 1, hasNextPage: false },
							media: [seasonEntry(1), seasonEntry(2, { isAdult: true })],
						},
					},
				}),
			),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList returned an invalid season entry",
		);
	});

	it("fails when a page is larger than the requested page size", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce(seasonPage(1, ids(1, 51), false)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList returned an oversized season page 1",
		);
	});

	it("fails when a follow-up page is empty", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(seasonPage(1, ids(1, 50), true))
				.mockResolvedValueOnce(seasonPage(2, [], false)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).rejects.toThrow(
			"AniList returned an empty season page 2",
		);
	});

	it("returns an empty season when the only page is empty", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce(seasonPage(1, [], false)),
		);

		await expect(fetchAniListSeasonEntries("SPRING", 2024)).resolves.toEqual(
			[],
		);
	});
});

describe("AniList rate-limit cooldown", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: Date.UTC(2024, 3, 1) });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("blocks later calls without fetching until Retry-After passes", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				response(null, {
					ok: false,
					status: 429,
					headers: new Headers({ "Retry-After": "2" }),
				}),
			)
			.mockResolvedValueOnce(seasonPage(1, [7], false));
		vi.stubGlobal("fetch", fetchMock);

		await expect(
			fetchAniListSeasonEntries("SPRING", 2024),
		).rejects.toMatchObject({ status: 429, retryAfterMs: 2000 });
		vi.advanceTimersByTime(500);
		await expect(fetchAniListMedia(parseAniListId(1))).rejects.toMatchObject({
			status: 429,
			retryAfterMs: 1500,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);

		vi.advanceTimersByTime(1500);
		await expect(
			fetchAniListSeasonEntries("SPRING", 2024),
		).resolves.toMatchObject([{ id: 7 }]);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("stops before the next call when AniList reports no remaining requests", async () => {
		const resetAtSeconds = Date.now() / 1000 + 30;
		const fetchMock = vi.fn().mockResolvedValueOnce({
			...seasonPage(1, ids(1, 50), true),
			headers: new Headers({
				"X-RateLimit-Remaining": "0",
				"X-RateLimit-Reset": String(resetAtSeconds),
			}),
		} as Response);
		vi.stubGlobal("fetch", fetchMock);

		await expect(
			fetchAniListSeasonEntries("SPRING", 2024),
		).rejects.toMatchObject({ status: 429, retryAfterMs: 30_000 });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
