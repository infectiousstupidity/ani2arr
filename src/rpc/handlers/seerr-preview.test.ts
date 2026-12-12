import { beforeEach, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import type { BulkSource } from "@/rpc/bulk";
import { getSeerrPreview } from "./seerr-preview";

const hidden = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => vi.fn());
vi.mock("@/settings/hidden-anime", () => ({ getHiddenAnime: hidden }));
vi.mock("@/background/provider-config", () => ({
	requireSeerrConnection: session,
}));
vi.mock("@/background/api-services", async () => {
	const { SeerrClient } = await import("@/providers/seerr/client");
	return {
		anilistMetadataStore: {
			getMetadata: async () => ({
				metadata: [{ id: 1, format: "TV", seasonYear: 2021 }],
			}),
		},
		seerrClient: new SeerrClient({ hasUrlPermission: async () => true }),
		captureResetGuard: vi.fn().mockReturnValue(() => true),
	};
});
vi.mock("@/mapping/manual.store", () => ({
	readManualRecords: vi
		.fn()
		.mockResolvedValue((key: string) =>
			key === "anilist:4" ? { facts: { tmdbShow: 99 } } : undefined,
		),
}));
vi.mock("@/mapping/auto.store", () => ({
	readAutomaticRecords: vi.fn().mockResolvedValue(vi.fn()),
}));
vi.mock("@/mapping/upstream.store", () => ({
	readSnapshotRecords: vi.fn().mockResolvedValue((key: string) => {
		if (key === "anilist:3") return { facts: { tmdbMovie: 701 } };
		return {
			facts: { tmdbShow: 701 },
			scopes: {
				tmdbShow: { id: 701, seasons: key === "anilist:1" ? [1, 2] : [2, 3] },
			},
		};
	}),
}));

const first: BulkSource = {
	anilistId: parseAniListId(1),
	title: "First",
	format: "TV",
};
const second: BulkSource = { ...first, anilistId: parseAniListId(2) };
const movie: BulkSource = {
	...first,
	anilistId: parseAniListId(3),
	format: "MOVIE",
};
const responses: Record<string, unknown> = {};
const fetchMock = vi.fn(async (url: string, _options: RequestInit) => {
	const endpoint = new URL(url).pathname.slice("/api/v1/".length);
	return Response.json(responses[endpoint]);
});

beforeEach(() => {
	hidden.mockResolvedValue({});
	session.mockResolvedValue({
		auth: { mode: "session" },
		url: "https://seerr.invalid",
		account: { id: 2, displayName: "Private" },
	});
	vi.stubGlobal("fetch", fetchMock);
	Object.assign(responses, {
		"auth/me": { id: 2, permissions: 32 },
		status: { version: "3.5.2" },
		"settings/public": {
			partialRequestsEnabled: false,
			enableSpecialEpisodes: false,
		},
		"user/2/quota": {
			movie: { used: 0, restricted: false },
			tv: { limit: 3, used: 1, remaining: 2, restricted: false },
		},
		"tv/701": {
			id: 701,
			seasons: [1, 2, 3].map((seasonNumber) => ({
				seasonNumber,
				episodeCount: 12,
			})),
		},
		"movie/701": { id: 701, title: "Film" },
	});
});

it("checks each typed target once per preview with fresh session GETs and preserves contributor scope", async () => {
	const preview = await getSeerrPreview([first, second, movie]);
	expect(preview.remaining).toEqual({ movie: null, tv: 2 });
	expect(preview.rows).toMatchObject([
		{
			format: "TV",
			seasonYear: 2021,
			status: "ready",
			mediaType: "tv",
			tmdbId: 701,
			seasons: [1, 2],
			missing: [1, 2],
			required: [1, 2, 3],
		},
		{
			format: "TV",
			seasonYear: null,
			status: "ready",
			missing: [2, 3],
			required: [1, 2, 3],
		},
		{ status: "ready", mediaType: "movie", tmdbId: 701 },
	]);
	responses["tv/701"] = { id: 999 };
	const refreshed = await getSeerrPreview([first, movie]);
	expect(refreshed.rows).toMatchObject([
		{ status: "blocked" },
		{ status: "ready" },
	]);
	const calls = fetchMock.mock.calls;
	expect(calls.filter(([url]) => url.endsWith("/tv/701"))).toHaveLength(2);
	for (const [, options] of calls) {
		expect(options.method ?? "GET").toBe("GET");
		expect(options).toMatchObject({
			cache: "no-store",
			credentials: "include",
		});
	}
});

it("blocks hidden targets outside the selection and never borrows seasons from a different TMDB series", async () => {
	hidden.mockResolvedValue({ 2: "Hidden" });
	const { rows, remaining } = await getSeerrPreview([
		first,
		{ ...first, anilistId: parseAniListId(4) },
	]);
	expect(remaining).toBeUndefined();
	expect(rows).toMatchObject([
		{ status: "blocked", reason: expect.stringContaining("hidden") },
		{
			status: "blocked",
			tmdbId: 99,
			reason: expect.stringContaining("TMDB seasons"),
		},
	]);
	expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects API keys before any read and discards the plan on a mid-preview account switch", async () => {
	session.mockResolvedValueOnce({ auth: { mode: "apiKey", apiKey: "secret" } });
	await expect(getSeerrPreview([first])).rejects.toThrow(/session/);
	expect(fetchMock).not.toHaveBeenCalled();
	fetchMock.mockResolvedValueOnce(Response.json({ id: 2, permissions: 32 }));
	responses["auth/me"] = { id: 1, permissions: 2 };
	await expect(getSeerrPreview([first])).rejects.toThrow(/account/);
});

it("enforces standard-quality permissions, exhausted quotas, and verified unlimited quotas", async () => {
	responses["auth/me"] = { id: 2, permissions: 524_288 | 2048 };
	responses["user/2/quota"] = {
		movie: { used: 0, limit: 0, restricted: false },
		tv: { limit: 1, remaining: 0, used: 1, restricted: true },
	};
	const { rows, remaining } = await getSeerrPreview([first, movie]);
	expect(remaining).toEqual({ tv: 0, movie: null });
	expect(rows).toMatchObject([
		{ status: "blocked", reason: expect.stringContaining("quota") },
		{ status: "blocked", reason: expect.stringContaining("permission") },
	]);
});

it.each([
	["status", { version: "3.5.1" }],
	["settings/public", {}],
	["user/2/quota", {}],
	[
		"user/2/quota",
		{
			tv: { used: 0, restricted: false },
			movie: { limit: 2, used: 0, restricted: false },
		},
	],
])("requires verified policy evidence from %s", async (path, data) => {
	responses[path] = data;
	await expect(getSeerrPreview([first])).rejects.toThrow();
});
