// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import { useSeerrPreview } from "@/queries/bulk-add";
import type { SeerrPreview } from "@/rpc/seerr-preview";
import { SeerrPlan } from "./seerr-plan";

vi.mock("@/queries/bulk-add", () => ({ useSeerrPreview: vi.fn() }));

const destination = {
	server: "https://seerr.example",
	requester: "Member",
	revision: "one",
};
const film = {
	anilistId: parseAniListId(1),
	format: "MOVIE",
	seasonYear: 2024,
	status: "ready",
	mediaType: "movie",
	tmdbId: 42,
} as const;
const series = {
	...film,
	anilistId: parseAniListId(2),
	format: "TV" as const,
	mediaType: "tv" as const,
	seasons: [0, 1, 2],
	missing: [0, 2],
};

let root: ReturnType<typeof createRoot>;
afterEach(() => {
	act(() => root.unmount());
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

function render(data: SeerrPreview, closedTargets: string[] = []) {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const host = document.createElement("div");
	root = createRoot(host);
	const sources = data.rows.map(({ anilistId, format }) => ({
		anilistId,
		format,
		title: `Title ${anilistId}`,
	}));
	const onConfirm = vi.fn();
	const isCurrent = vi.fn(() => true);
	vi.mocked(useSeerrPreview).mockReturnValue({
		data,
		isCurrent,
		isFetching: false,
		isError: false,
		refetch: vi.fn(),
	});
	act(() =>
		root.render(
			<SeerrPlan
				sources={sources}
				hiddenIds=""
				closedTargets={new Set(closedTargets)}
				singleStep
				onConfirm={onConfirm}
			/>,
		),
	);
	return {
		host,
		sources,
		isCurrent,
		onConfirm,
		confirm: host.querySelector<HTMLButtonElement>("footer button")!,
	};
}

it("confirms only the current filtered contributors, preserving season evidence and the remaining budget", () => {
	const { host, sources, isCurrent, onConfirm, confirm } = render({
		destination,
		remaining: { movie: 1, tv: null },
		rows: [
			film,
			series,
			{
				...series,
				anilistId: parseAniListId(3),
				seasons: [2, 3],
				missing: [2, 3],
			},
			{ ...series, anilistId: parseAniListId(4), seasonYear: null },
			{ ...series, anilistId: parseAniListId(5), status: "blocked" },
		],
	});
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Title 3"]')!
			.click(),
	);
	act(() =>
		host.querySelector<HTMLInputElement>('input[value="2024"]')!.click(),
	);
	const summary = host.querySelector("aside")!.textContent;
	expect(summary).toContain(destination.server);
	expect(summary).toContain("Verified requester: Member");
	expect(summary).toContain("First request · Movie");
	expect(summary).toContain("Missing seasons: 0, 2");
	expect(confirm.textContent).toBe("Request first of 2");
	isCurrent.mockReturnValueOnce(false);
	act(() => confirm.click());
	expect(onConfirm).not.toHaveBeenCalled();
	act(() => confirm.click());
	expect(onConfirm).toHaveBeenCalledWith([
		{
			destination,
			mediaType: "movie",
			tmdbId: 42,
			seasons: [],
			sources: [{ ...sources[0], seasons: [], missing: [] }],
			budget: { movie: 1, tv: 2 },
		},
		{
			destination,
			mediaType: "tv",
			tmdbId: 42,
			seasons: [0, 2],
			sources: [{ ...sources[1], seasons: [0, 1, 2], missing: [0, 2] }],
			budget: { movie: 0, tv: 2 },
		},
	]);
});

it.each([
	["missing destination", { remaining: { movie: 1, tv: 2 } }],
	["unknown quota", { destination }],
	["exhausted movie quota", { destination, remaining: { movie: 0, tv: 2 } }],
	["insufficient TV quota", { destination, remaining: { movie: 1, tv: 1 } }],
] as const)("blocks even a first request with %s", (_, preview) => {
	const { confirm } = render({ ...preview, rows: [film, series] });
	expect(confirm.disabled).toBe(true);
});

it("blocks closed targets and overlapping attempts, but not other missing seasons", () => {
	const { confirm, onConfirm } = render(
		{
			destination,
			remaining: { movie: null, tv: null },
			rows: [
				film,
				series,
				{
					...series,
					anilistId: parseAniListId(3),
					seasons: [1, 3],
					missing: [1, 3],
				},
			],
		},
		["movie:42", "tv:42:1"],
	);
	expect(confirm.textContent).toBe("Request 1 item");
	act(() => confirm.click());
	expect(onConfirm).toHaveBeenCalledWith([
		expect.objectContaining({ mediaType: "tv", seasons: [0, 2] }),
	]);
});
