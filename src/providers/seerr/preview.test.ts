import { expect, it } from "vitest";
import { previewEligibility, readPreviewCoverage } from "./preview";

const settings = { partialRequestsEnabled: true, enableSpecialEpisodes: false };
const show = {
	id: 701,
	seasons: [0, 1, 2, 3].map((seasonNumber) => ({
		seasonNumber,
		episodeCount: 12,
	})),
};
const request = {
	type: "tv",
	is4k: false,
	status: 1,
	isAutoRequest: false,
	requestedBy: { id: 2 },
	seasons: [{ seasonNumber: 2, status: 1 }],
};
const mediaInfo = {
	mediaType: "tv",
	tmdbId: 701,
	status: 4,
	seasons: [{ seasonNumber: 1, status: 5 }],
	requests: [request],
};

it("separates available, pending, and missing standard seasons without widening whole-series scope", () => {
	const target = readPreviewCoverage({ ...show, mediaInfo }, "tv", 701, 2);
	expect(previewEligibility(target, [1], settings)).toMatchObject({
		status: "existing",
		reason: "Available.",
	});
	expect(previewEligibility(target, [2], settings)).toMatchObject({
		status: "existing",
		reason: expect.stringContaining("requested"),
	});
	expect(
		previewEligibility(target, [1, 2, 3], {
			...settings,
			partialRequestsEnabled: false,
		}),
	).toEqual({ status: "ready", missing: [3], required: [3] });
});

it.each([3, 5])(
	"does not count stale pending seasons under inactive request status %i as covered",
	(status) => {
		const target = readPreviewCoverage(
			{
				...show,
				mediaInfo: { ...mediaInfo, requests: [{ ...request, status }] },
			},
			"tv",
			701,
			2,
		);
		expect(
			previewEligibility(target, [3], {
				...settings,
				partialRequestsEnabled: false,
			}).status,
		).toBe("blocked");
	},
);

it("ignores 4K coverage and requires explicit permission for specials", () => {
	const target = readPreviewCoverage(
		{
			...show,
			mediaInfo: {
				...mediaInfo,
				status: 1,
				status4k: 5,
				seasons: [{ seasonNumber: 1, status: 1, status4k: 5 }],
				requests: [{ ...request, is4k: true }],
			},
		},
		"tv",
		701,
		2,
	);
	expect(previewEligibility(target, [1, 2], settings)).toEqual({
		status: "ready",
		missing: [1, 2],
	});
	expect(previewEligibility(target, [0, 1], settings).status).toBe("blocked");
	expect(
		previewEligibility(target, [0], {
			...settings,
			enableSpecialEpisodes: true,
		}),
	).toEqual({ status: "ready", missing: [0] });
});

it("blocks failed and partial seasons, and never substitutes library records for real TMDB seasons", () => {
	const target = readPreviewCoverage(
		{
			...show,
			mediaInfo: {
				...mediaInfo,
				seasons: [
					{ seasonNumber: 1, status: 4 },
					{ seasonNumber: 9, status: 5 },
				],
				requests: [{ ...request, status: 4 }],
			},
		},
		"tv",
		701,
		2,
	);
	for (const season of [1, 2, 9])
		expect(previewEligibility(target, [season, 3], settings).status).toBe(
			"blocked",
		);
	expect(previewEligibility(target, [3], settings).status).toBe("ready");
	expect(
		previewEligibility(target, [3], {
			...settings,
			partialRequestsEnabled: false,
		}).status,
	).toBe("blocked");
});

it("rejects the same user's existing auto-request even when their seasons do not overlap", () => {
	const value = {
		...show,
		mediaInfo: {
			...mediaInfo,
			requests: [{ ...request, isAutoRequest: true }],
		},
	};
	expect(() => readPreviewCoverage(value, "tv", 701, 2)).toThrow(
		/auto-request/,
	);
	const other = readPreviewCoverage(value, "tv", 701, 3);
	expect(previewEligibility(other, [3], settings).status).toBe("ready");
});
