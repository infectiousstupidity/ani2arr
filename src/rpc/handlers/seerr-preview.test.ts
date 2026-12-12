import { beforeEach, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import type { BulkSource } from "@/rpc/bulk";
import type { SeerrOperation } from "@/rpc/seerr-preview";
import { getSeerrPreview } from "./seerr-preview";
import { submitSeerrTarget } from "./seerr-submit";

type Listener = (changes: Record<string, unknown>, area: string) => void;
const listeners = vi.hoisted(() => new Set<Listener>());
vi.mock("wxt/browser", () => ({
	browser: {
		storage: {
			onChanged: {
				addListener: (fn: Listener) => listeners.add(fn),
				removeListener: (fn: Listener) => listeners.delete(fn),
			},
		},
	},
}));
const hidden = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => vi.fn());
const csrf = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const revision = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/rpc/revision-signals", () => ({
	bumpSeerrRequestRevision: revision,
}));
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
		seerrClient: new SeerrClient({
			hasUrlPermission: async () => true,
			getCsrfToken: csrf,
		}),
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
	captureAutomaticMappingGuard: vi.fn().mockReturnValue(() => true),
	readAutomaticRecords: vi.fn().mockResolvedValue(vi.fn()),
}));
vi.mock("@/mapping/upstream.store", () => ({
	readSnapshotRecords: vi.fn().mockResolvedValue((key: string) => {
		if (key === "anilist:3") return { facts: { tmdbMovie: 701 } };
		return {
			facts: { tmdbShow: 701 },
			scopes: {
				tmdbShow: {
					id: 701,
					seasons: key === "anilist:1" ? firstSeasons : [2, 3],
				},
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
const series = {
	id: 701,
	seasons: [1, 2, 3].map((seasonNumber) => ({
		seasonNumber,
		episodeCount: 12,
	})),
};
const responses: Record<string, unknown> = {};
let firstSeasons: number[];
const post = vi.fn<(url: string, options: RequestInit) => Response>();
const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
	if (options.method === "POST") return post(url, options);
	const endpoint = new URL(url).pathname.slice("/api/v1/".length);
	return Response.json(responses[endpoint]);
});

beforeEach(() => {
	firstSeasons = [1, 2];
	post.mockReset();
	hidden.mockResolvedValue({});
	session.mockResolvedValue({
		auth: { mode: "session" },
		url: "https://seerr.invalid",
		account: { id: 2, displayName: "Private" },
	});
	vi.stubGlobal("fetch", fetchMock);
	Object.assign(responses, {
		"auth/me": { id: 2, displayName: "Private", permissions: 32 },
		status: { version: "3.5.2" },
		"settings/public": {
			partialRequestsEnabled: false,
			enableSpecialEpisodes: false,
		},
		"user/2/quota": {
			movie: { used: 0, restricted: false },
			tv: { limit: 3, used: 1, remaining: 2, restricted: false },
		},
		"tv/701": series,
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

function withAvailable(...available: number[]) {
	return {
		...series,
		mediaInfo: {
			mediaType: "tv",
			tmdbId: 701,
			status: available.length === 3 ? 5 : 4,
			seasons: available.map((seasonNumber) => ({ seasonNumber, status: 5 })),
			requests: [],
		},
	};
}

async function reviewedSeries(): Promise<SeerrOperation> {
	responses["tv/701"] = withAvailable(1);
	const { destination, rows } = await getSeerrPreview([first, second]);
	expect(rows).toMatchObject([
		{ status: "ready", missing: [2] },
		{ status: "ready", missing: [2, 3] },
	]);
	return {
		destination: destination!,
		mediaType: "tv",
		tmdbId: 701,
		seasons: [2, 3],
		sources: [
			{ ...first, seasons: [1, 2], missing: [2] },
			{ ...second, seasons: [2, 3], missing: [2, 3] },
		],
		budget: { movie: 0, tv: 2 },
	};
}

it.each([
	[
		"a mapping changes without changing the missing union",
		() => {
			firstSeasons = [2];
		},
	],
	[
		"a contributor is hidden during POST preparation",
		() => {
			csrf.mockImplementationOnce(async () => {
				hidden.mockResolvedValue({ 1: "Hidden" });
				return null;
			});
		},
	],
	[
		"permissions change but still allow TV",
		() => {
			responses["auth/me"] = {
				id: 2,
				displayName: "Private",
				permissions: 524_288,
			};
		},
	],
	[
		"quota only fits part of the plan",
		() => {
			responses["user/2/quota"] = {
				movie: { used: 0, restricted: false },
				tv: { limit: 3, used: 2, remaining: 1, restricted: false },
			};
		},
	],
	[
		"another user covers S2 before submission",
		() => {
			responses["tv/701"] = withAvailable(1, 2);
		},
	],
])("stops without posting when %s", async (_, change) => {
	const operation = await reviewedSeries();
	change();
	await expect(submitSeerrTarget(operation, "tab")).resolves.toMatchObject({
		status: "review",
		stop: true,
	});
	expect(post).not.toHaveBeenCalled();
	expect(revision).not.toHaveBeenCalled();
});

it("discards a confirmation when storage changes while preparing the POST, even if re-reads return the old snapshot", async () => {
	const operation = await reviewedSeries();
	csrf.mockImplementationOnce(async () => {
		for (const listener of listeners) listener({ hiddenAnime: {} }, "local");
		return null;
	});
	expect(await submitSeerrTarget(operation, "tab")).toMatchObject({
		status: "review",
		stop: true,
	});
	expect(listeners.size).toBe(0);
	expect(post).not.toHaveBeenCalled();
});
it("reports definitive session rejection as failed, not a lost receipt", async () => {
	const operation = await reviewedSeries();
	const rejection = Response.json({}, { status: 401 });
	post.mockImplementationOnce(() => {
		responses["auth/me"] = {};
		return rejection;
	});
	expect(await submitSeerrTarget(operation, "tab")).toMatchObject({
		status: "failed",
		stop: true,
	});
	expect(rejection.bodyUsed).toBe(false);
	expect(post).toHaveBeenCalledOnce();
});
it("stops as covered without posting when both remaining seasons become available", async () => {
	const operation = await reviewedSeries();
	responses["tv/701"] = withAvailable(1, 2, 3);
	await expect(submitSeerrTarget(operation, "tab")).resolves.toMatchObject({
		status: "covered",
		stop: true,
	});
	expect(post).not.toHaveBeenCalled();
});

it.each([
	{ omitted: "covered", expected: { status: "pending", covered: [2] } },
	{ omitted: "unverified", expected: { status: "uncertain", stop: true } },
])(
	"credits only S3 from a subset 201 when omitted S2 is $omitted",
	async ({ omitted, expected }) => {
		const operation = await reviewedSeries();
		post.mockImplementationOnce(() => {
			if (omitted === "covered") responses["tv/701"] = withAvailable(1, 2);
			return Response.json(
				{
					id: 42,
					status: 1,
					is4k: false,
					requestedBy: { id: 2 },
					media: { mediaType: "tv", tmdbId: 701 },
					seasons: [{ seasonNumber: 3, status: 1 }],
				},
				{ status: 201 },
			);
		});
		const result = await submitSeerrTarget(operation, "tab");
		expect(result).toMatchObject({ ...expected, created: [3], requestId: 42 });
		if (omitted === "unverified") expect(result.covered).toBeUndefined();
		expect(post).toHaveBeenCalledOnce();
		const [url, options] = post.mock.calls[0]!;
		expect(url).toBe("https://seerr.invalid/api/v1/request");
		expect(JSON.parse(String(options.body))).toEqual({
			mediaType: "tv",
			mediaId: 701,
			seasons: [2, 3],
		});
		expect(revision).toHaveBeenCalledWith({
			mediaType: "tv",
			tmdbId: 701,
			origin: "tab",
		});
	},
);

it("stops without replaying a POST after a lost reply or a concurrent tab confirmation", async () => {
	const operation = await reviewedSeries();
	post.mockImplementationOnce(() => {
		throw new TypeError("Connection lost");
	});
	const results = await Promise.all([
		submitSeerrTarget(operation, "tab"),
		submitSeerrTarget(operation, "other-tab"),
	]);
	expect(results).toMatchObject([
		{ status: "uncertain", stop: true },
		{ status: "review", stop: true },
	]);
	expect(post).toHaveBeenCalledOnce();
});
