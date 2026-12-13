// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import {
	invalidateAfterMappingsRevision,
	invalidateAfterProviderLibraryChange,
	resetAfterProviderConnectionChange,
} from "@/queries/invalidation";
import { queryKeys } from "@/queries/query-keys";
import type { Ani2arrApi } from "@/rpc";
import type { BulkPreview, BulkResult, BulkSource } from "@/rpc/bulk";
import { createDefaultPublicOptions } from "@/settings/schema";
import { BulkReview } from "./bulk-review";

const rpc = {
	submitSeerrTarget: vi.fn<Ani2arrApi["submitSeerrTarget"]>(),
	getSeerrPreview: vi.fn<Ani2arrApi["getSeerrPreview"]>(),
	getBulkPreview: vi.fn<Ani2arrApi["getBulkPreview"]>(),
	addBulkTarget: vi.fn<Ani2arrApi["addBulkTarget"]>(),
};
vi.mock("@/rpc", () => ({ getAni2arrApi: () => rpc }));

const first: BulkSource = {
	anilistId: parseAniListId(1),
	title: "Meridian",
	format: "TV",
};
const sequel: BulkSource = {
	anilistId: parseAniListId(2),
	title: "Meridian II",
	format: "TV",
};
const film: BulkSource = {
	anilistId: parseAniListId(3),
	title: "Orbit",
	format: "MOVIE",
};
const extra: BulkSource = {
	anilistId: parseAniListId(4),
	title: "Signal",
	format: "TV",
};
function preview(sources: BulkSource[]): BulkPreview {
	const years = new Map([
		[first.anilistId, 2022],
		[sequel.anilistId, 2024],
		[film.anilistId, 2023],
	]);
	return {
		rows: sources.map(({ anilistId, format }) => ({
			anilistId,
			format,
			seasonYear: years.get(anilistId) ?? null,
			provider: format === "MOVIE" ? "radarr" : "sonarr",
			externalId: anilistId === 4 ? 7 : 42,
			status: "ready",
			origin: "upstream",
		})),
		destinations: [
			{
				provider: "sonarr",
				summary: "/series · HD · All episodes · No tags",
				revision: "tv",
			},
			{
				provider: "radarr",
				summary: "/movies · SD · Movie only · No tags",
				revision: "movies",
			},
		],
	};
}

let navigation: AbortController;
let client: QueryClient;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const onMatch = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.useFakeTimers();
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
	navigation = new AbortController();
	vi.stubGlobal("navigation", new EventTarget());
	client = new QueryClient();
	client.setQueryData(queryKeys.publicOptions(), createDefaultPublicOptions());
	rpc.getBulkPreview.mockImplementation(async (sources) => preview(sources));
	rpc.addBulkTarget.mockResolvedValue({ status: "added" });
});

afterEach(() => {
	act(() => root.unmount());
	client.clear();
	host.remove();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

async function render(
	sources: BulkSource[],
	hidden: Record<number, string> | null = {},
	destination: "seerr" | "library" = "library",
) {
	await act(() =>
		root.render(
			<StrictMode>
				<QueryClientProvider client={client}>
					<BulkReview
						navigation={navigation.signal}
						destination={destination}
						sources={sources}
						hidden={hidden ?? undefined}
						container={host}
						onClose={onClose}
						onMatch={onMatch}
					/>
				</QueryClientProvider>
			</StrictMode>,
		),
	);
	await act(() => vi.advanceTimersByTimeAsync(10));
}

function button(name: string) {
	const match = [...host.querySelectorAll("button")].find(
		(item) => item.textContent === name,
	);
	if (!match) throw new Error(`Missing ${name}: ${host.textContent}`);
	return match;
}

async function click(name: string) {
	await act(() => button(name).click());
	await act(() => vi.advanceTimersByTimeAsync(10));
}

const destination = {
	server: "https://seerr.example",
	requester: "Member",
	revision: "session-one",
};
function readyRequests() {
	rpc.getSeerrPreview.mockImplementation(async (sources) => ({
		destination,
		remaining: { tv: 3, movie: 1 },
		rows: sources.map(({ anilistId, format }) => ({
			anilistId,
			format,
			seasonYear: 2024,
			tmdbId: 42,
			status: "ready",
			...(format === "MOVIE"
				? { mediaType: "movie" as const }
				: {
						mediaType: "tv" as const,
						seasons: anilistId === 1 ? [1, 2] : [2, 3],
						missing: anilistId === 1 ? [2] : [2, 3],
					}),
		})),
	}));
}
it("submits only confirmed Seerr groups serially and credits the receipt, not every reviewed season", async () => {
	readyRequests();
	const pending =
		Promise.withResolvers<
			Awaited<ReturnType<Ani2arrApi["submitSeerrTarget"]>>
		>();
	rpc.submitSeerrTarget
		.mockReturnValueOnce(pending.promise)
		.mockResolvedValueOnce({ status: "approved", requestId: 18 });
	await render([first, sequel, film], {}, "seerr");
	expect(rpc.submitSeerrTarget).not.toHaveBeenCalled();
	await click("Request 2 items");
	expect(rpc.submitSeerrTarget).toHaveBeenCalledTimes(1);
	expect(rpc.submitSeerrTarget.mock.calls[0]?.[0]).toMatchObject({
		destination,
		mediaType: "tv",
		tmdbId: 42,
		seasons: [2, 3],
		budget: { movie: 1, tv: 2 },
	});
	await act(async () => {
		pending.resolve({
			status: "pending",
			requestId: 17,
			created: [3],
			covered: [2],
		});
		await vi.advanceTimersByTimeAsync(20);
	});
	expect(rpc.submitSeerrTarget.mock.calls[1]?.[0]).toMatchObject({
		mediaType: "movie",
		tmdbId: 42,
		seasons: [],
		budget: { tv: 0, movie: 1 },
	});
	expect(host.textContent).toContain("Pending approval");
	expect(host.textContent).toContain("Created seasons: 3");
	expect(host.textContent).toContain("Already covered: 2");
	expect(host.textContent).toContain("Approved");
	expect(rpc.addBulkTarget).not.toHaveBeenCalled();
	expect(rpc.getBulkPreview).not.toHaveBeenCalled();
});
it("never replays a lost Seerr receipt or dispatches its remaining groups without new review", async () => {
	readyRequests();
	rpc.submitSeerrTarget
		.mockRejectedValueOnce(new Error("port closed"))
		.mockResolvedValueOnce({ status: "pending", requestId: 1 });
	await render([first, film], {}, "seerr");
	await click("Request 2 items");
	expect(host.textContent).toContain("Uncertain");
	expect(host.textContent).not.toContain("Review failures");
	await click("Review remaining");
	expect(rpc.getSeerrPreview).toHaveBeenLastCalledWith([film]);
	expect(rpc.submitSeerrTarget).toHaveBeenCalledTimes(1);
	await click("Request 1 item");
	expect(rpc.submitSeerrTarget.mock.calls.map(([op]) => op.mediaType)).toEqual([
		"tv",
		"movie",
	]);
	expect(host.textContent).toContain("Uncertain");
});
it("allows a disjoint season retry after only part of a failed group succeeds", async () => {
	rpc.getSeerrPreview.mockImplementation(async (sources) => ({
		destination,
		remaining: { tv: null, movie: null },
		rows: sources.map(({ anilistId, format }) => ({
			anilistId,
			format,
			seasonYear: 2024,
			mediaType: "tv",
			tmdbId: 42,
			status: "ready",
			seasons: [Number(anilistId)],
			missing: [Number(anilistId)],
		})),
	}));
	rpc.submitSeerrTarget
		.mockResolvedValueOnce({ status: "failed" })
		.mockResolvedValue({ status: "pending" });
	await render([first, sequel], {}, "seerr");
	await click("Request 1 item");
	await click("Review failures");
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian II"]')!
			.click(),
	);
	await click("Request 1 item");
	await click("Review failures");
	await click("Request 1 item");
	expect(rpc.submitSeerrTarget.mock.calls.map(([op]) => op.seasons)).toEqual([
		[1, 2],
		[1],
		[2],
	]);
});
it("stops the Seerr run on a hide and redacts its late receipt", async () => {
	readyRequests();
	const pending =
		Promise.withResolvers<
			Awaited<ReturnType<Ani2arrApi["submitSeerrTarget"]>>
		>();
	rpc.submitSeerrTarget.mockReturnValueOnce(pending.promise);
	await render([first, film], {}, "seerr");
	await click("Request 2 items");
	await render([first, film], { 1: first.title }, "seerr");
	await act(async () => {
		pending.resolve({ status: "pending", requestId: 2, created: [2] });
		await vi.advanceTimersByTimeAsync(20);
	});
	expect(rpc.submitSeerrTarget).toHaveBeenCalledTimes(1);
	expect(host.textContent).not.toContain(first.title);
	expect(host.textContent).not.toContain("Request #2");
	expect(host.textContent).not.toContain("Created seasons");
	expect(host.textContent).toContain("Stopped");
});
it("deduplicates overlapping seasons and never widens whole-series scope", async () => {
	rpc.getSeerrPreview.mockImplementation(async (sources) => ({
		destination,
		remaining: { movie: null, tv: 1 },
		rows: sources.map(({ anilistId, format }) => ({
			anilistId,
			format,
			seasonYear: 2023,
			tmdbId: 42,
			status: "ready",
			...(format === "MOVIE"
				? { mediaType: "movie" as const }
				: {
						mediaType: "tv" as const,
						seasons: anilistId === 1 ? [1, 2] : [2, 3],
						missing: anilistId === 1 ? [2] : [2, 3],
						required: [2, 3],
					}),
		})),
	}));
	const sources = [first, sequel, film];
	await render(sources, {}, "seerr");
	expect(rpc.submitSeerrTarget).not.toHaveBeenCalled();
	expect(host.textContent).toContain("Movies: 1 selected");
	expect(host.textContent).toContain("Eligible TV seasons: 2 selected");
	expect(host.textContent).toContain("Over quota");
	expect(button("Request 2 items").disabled).toBe(true);
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian II"]')!
			.click(),
	);
	expect(host.textContent).toContain("requires the whole series");
	expect(host.textContent).toContain("Missing seasons: 2");
	expect(button("Request 2 items").disabled).toBe(true);
	expect(host.textContent).not.toContain("Over quota");
	toggleFilter("MOVIE");
	expect(host.textContent).not.toContain("TV · TMDB");
	await click("Clear filters");
	expect(host.textContent).toContain("requires the whole series");
	expect(rpc.getSeerrPreview).toHaveBeenCalledTimes(1);
	await render(sources, { 1: "Meridian" }, "seerr");
	expect(rpc.getSeerrPreview).toHaveBeenLastCalledWith([sequel, film]);
	expect(host.querySelector("aside")?.textContent).not.toContain("TV · TMDB");
	expect(rpc.getBulkPreview).not.toHaveBeenCalled();
	expect(rpc.addBulkTarget).not.toHaveBeenCalled();
});

it("rechecks Seerr after switching windows and hides previously verified quota until confirmed", async () => {
	const pending =
		Promise.withResolvers<Awaited<ReturnType<Ani2arrApi["getSeerrPreview"]>>>();
	rpc.getSeerrPreview
		.mockResolvedValueOnce({
			rows: [
				{
					anilistId: first.anilistId,
					format: "TV",
					seasonYear: 2020,
					status: "ready",
					mediaType: "tv",
					tmdbId: 1,
					missing: [1],
				},
			],
			remaining: { movie: 1, tv: 7 },
		})
		.mockReturnValueOnce(pending.promise);
	await render([first], {}, "seerr");
	expect(host.textContent).toContain("7 remaining");
	const summary = host.querySelector("aside")!;
	expect(summary.tabIndex).toBe(0);
	act(() => {
		summary.focus();
		summary.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Tab",
				bubbles: true,
				cancelable: true,
			}),
		);
	});
	expect(document.activeElement).toBe(button("Close"));
	await act(async () => {
		globalThis.dispatchEvent(new Event("focus"));
		await vi.advanceTimersByTimeAsync(10);
	});
	expect(host.textContent).not.toContain("7 remaining");
	await act(async () => {
		pending.resolve({
			rows: [
				{
					anilistId: first.anilistId,
					format: "TV",
					seasonYear: 2020,
					status: "blocked",
					reason: "No saved Seerr match.",
				},
			],
		});
		await vi.advanceTimersByTimeAsync(10);
	});
	expect(host.textContent).toContain("Quota not checked");
	expect(host.textContent).not.toContain("0 remaining");
});

it("discards stale Seerr coverage on a mapping or session change, without falling back to direct adds", async () => {
	const late =
		Promise.withResolvers<Awaited<ReturnType<Ani2arrApi["getSeerrPreview"]>>>();
	rpc.getSeerrPreview
		.mockReturnValueOnce(late.promise)
		.mockResolvedValueOnce({ rows: [], remaining: { movie: null, tv: null } })
		.mockRejectedValueOnce(new Error("Disconnected"));
	await render([first], {}, "seerr");
	await act(async () => {
		invalidateAfterMappingsRevision(client, [first.anilistId]);
		globalThis.dispatchEvent(new Event("focus"));
		await vi.advanceTimersByTimeAsync(20);
		expect(rpc.getSeerrPreview).toHaveBeenCalledTimes(1);
		late.resolve({
			rows: [
				{
					anilistId: first.anilistId,
					format: "TV",
					seasonYear: null,
					status: "existing",
					reason: "Stale coverage",
				},
			],
			remaining: { movie: null, tv: null },
		});
		await vi.advanceTimersByTimeAsync(20);
	});
	expect(rpc.getSeerrPreview).toHaveBeenCalledTimes(2);
	expect(host.textContent).toContain("Could not verify Seerr");
	await act(async () => {
		resetAfterProviderConnectionChange(client, "seerr");
		await vi.advanceTimersByTimeAsync(20);
	});
	expect(rpc.getSeerrPreview).toHaveBeenCalledTimes(3);
	expect(host.textContent).not.toContain("Stale coverage");
	expect(host.textContent).toContain("Could not verify Seerr");
	expect(rpc.getBulkPreview).not.toHaveBeenCalled();
});

it("wraps Tab at enabled controls even when the last action is disabled", async () => {
	const container = document.createElement("div");
	document.body.append(container);
	const shadow = container.attachShadow({ mode: "closed" });
	shadow.append(host);
	await render([first]);
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian"]')!
			.click(),
	);
	expect(button("Add 0 items").disabled).toBe(true);
	const back = button("Back");
	const close = button("Close");
	back.focus();
	back.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "Tab",
			bubbles: true,
			cancelable: true,
		}),
	);
	expect(shadow.activeElement).toBe(close);
	close.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "Tab",
			bubbles: true,
			cancelable: true,
			shiftKey: true,
		}),
	);
	expect(shadow.activeElement).toBe(back);
	container.remove();
});
it("counts distinct provider targets after exclusions and sends only the frozen contributors once", async () => {
	await render([first, sequel, first, film]);
	expect(host.textContent).toContain("3 included");
	expect(host.textContent).toContain("TVDB 42");
	expect(host.textContent).toContain("TMDB 42");
	expect(button("Add 2 items").disabled).toBe(false);
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian"]')!
			.click(),
	);
	expect(host.textContent).toContain("2 included");
	expect(host.textContent).toContain("Still included via Meridian II");
	expect(rpc.getBulkPreview).toHaveBeenCalledTimes(1);
	const add = button("Add 2 items");
	await act(() => {
		add.click();
		add.click();
	});
	expect(rpc.addBulkTarget.mock.calls).toEqual([
		[
			{
				provider: "sonarr",
				externalId: 42,
				sources: [{ ...sequel, origin: "upstream" }],
				search: false,
				allowAutomatic: false,
				revision: "tv",
			},
		],
		[
			{
				provider: "radarr",
				externalId: 42,
				sources: [{ ...film, origin: "upstream" }],
				search: false,
				allowAutomatic: false,
				revision: "movies",
			},
		],
	]);
});

function toggleFilter(value: string) {
	act(() =>
		host
			.querySelector<HTMLInputElement>(
				`fieldset input[value="${CSS.escape(value)}"]`,
			)!
			.click(),
	);
}

it("filters contributors locally before grouping shared TVDB and same-number TMDB targets", async () => {
	vi.stubGlobal("fetch", vi.fn());
	await render([first, sequel, film, { ...extra, format: null }]);
	toggleFilter("2022");
	expect(host.textContent).toContain("1 unverified");
	expect(host.textContent).toContain("Unknown year");
	expect(button("Add 1 item").disabled).toBe(false);
	toggleFilter("2024");
	expect(host.textContent).toContain("2 included");
	expect(button("Add 1 item").disabled).toBe(false);
	toggleFilter("2022");
	expect(host.textContent).toContain("1 included");
	expect(host.textContent).toContain(sequel.title);
	toggleFilter("TV");
	toggleFilter("2023");
	toggleFilter("2024");
	expect(button("Add 0 items").disabled).toBe(true);
	toggleFilter("MOVIE");
	expect(button("Add 1 item").disabled).toBe(false);
	toggleFilter("2024");
	expect(rpc.getBulkPreview).toHaveBeenCalledOnce();
	expect(rpc.addBulkTarget).not.toHaveBeenCalled();
	expect(fetch).not.toHaveBeenCalled();
	await click("Add 2 items");
	expect(
		rpc.addBulkTarget.mock.calls.map(([op]) => [op.provider, op.sources]),
	).toEqual([
		["sonarr", [{ ...sequel, origin: "upstream" }]],
		["radarr", [{ ...film, origin: "upstream" }]],
	]);
});

it("keeps filters across refresh and hiding, then clears without restoring unchecked or hidden titles", async () => {
	const sources = [first, sequel, film, { ...extra, format: null }];
	await render(sources);
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian"]')!
			.click(),
	);
	toggleFilter("TV");
	expect(host.textContent).toContain("1 unverified");
	expect(button("Add 1 item").disabled).toBe(false);
	toggleFilter("2024");
	await render(sources, { 2: sequel.title });
	await render(sources);
	expect(button("Add 0 items").disabled).toBe(true);
	toggleFilter("2024");
	expect(button("Add 0 items").disabled).toBe(true);
	const changed = preview([first, film, extra]);
	changed.rows[2]!.externalId = 99;
	rpc.getBulkPreview.mockResolvedValueOnce(changed);
	await click("Refresh review");
	expect(button("Add 1 item").disabled).toBe(false);
	expect(host.textContent).toContain("TVDB 99");
	await click("Clear filters");
	expect(host.textContent).not.toContain(sequel.title);
	expect(host.textContent).toContain("1 excluded");
	await click("Add 2 items");
	expect(
		rpc.addBulkTarget.mock.calls.map(([op]) => [op.provider, op.externalId]),
	).toEqual([
		["radarr", 42],
		["sonarr", 99],
	]);
});

it("retries only filtered failure contributors and retains earlier failures", async () => {
	rpc.addBulkTarget
		.mockResolvedValueOnce({ status: "failed" })
		.mockResolvedValueOnce({ status: "failed" });
	await render([first, sequel, film]);
	await click("Add 2 items");
	await click("Review failures");
	toggleFilter("2024");
	await click("Add 1 item");
	expect(rpc.addBulkTarget).toHaveBeenLastCalledWith(
		expect.objectContaining({ sources: [{ ...sequel, origin: "upstream" }] }),
	);
	await click("Review failures");
	expect(rpc.getBulkPreview).toHaveBeenLastCalledWith([first, film]);
	expect(host.textContent).toContain("Already covered");
	expect(button("Add 1 item").disabled).toBe(false);
});

it("requires explicit automatic and search opt-ins, never confirms unknown membership or restores a hidden title", async () => {
	const sources = [first, film, extra];
	rpc.getBulkPreview.mockImplementation(async (selected) => {
		const data = preview(selected);
		data.rows[0]!.origin = "auto";
		Object.assign(data.rows[1]!, {
			status: "blocked",
			reason: "Library membership unknown.",
		});
		return data;
	});
	await render(sources, { 4: extra.title });
	await render(sources);
	expect(host.textContent).not.toContain(extra.title);
	expect(host.textContent).toContain("Library membership unknown.");
	expect(button("Add 0 items").disabled).toBe(true);
	act(() => {
		for (const input of host.querySelectorAll<HTMLInputElement>("aside input"))
			input.click();
	});
	await click("Add 1 item");
	expect(rpc.addBulkTarget).toHaveBeenCalledExactlyOnceWith({
		provider: "sonarr",
		externalId: 42,
		revision: "tv",
		sources: [{ ...first, origin: "auto" }],
		search: true,
		allowAutomatic: true,
	});
});

it("requires explicit refresh after matching and refuses an incomplete response", async () => {
	await render([first]);
	await click("Match individually");
	expect(onMatch).toHaveBeenCalledWith(first, "sonarr");
	expect(button("Add 0 items").disabled).toBe(true);
	rpc.getBulkPreview.mockResolvedValueOnce(preview([]));
	await click("Refresh review");
	expect(host.textContent).toContain("Could not check every title");
	expect(button("Add 0 items").disabled).toBe(true);
	await click("Refresh review");
	expect(button("Add 1 item").disabled).toBe(false);
	expect(rpc.addBulkTarget).not.toHaveBeenCalled();
});

it.each(["stop", "hide", "leave", "pagehide", "navigate", "round trip"])(
	"%s prevents the next send, not the in-flight result",
	async (action) => {
		const pending = Promise.withResolvers<BulkResult>();
		rpc.addBulkTarget.mockReturnValueOnce(pending.promise);
		await render([first, film]);
		await click("Add 2 items");
		expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
		if (action === "stop") await click("Stop remaining");
		if (action === "hide") await render([first, film], { 3: film.title });
		if (action === "leave") act(() => root.render(null));
		if (action === "pagehide") globalThis.dispatchEvent(new Event("pagehide"));
		const original = location.href;
		if (action === "navigate") history.replaceState(null, "", "?search=next");
		if (action === "round trip") {
			history.replaceState(null, "", "?search=next");
			globalThis.dispatchEvent(new Event("popstate"));
			history.replaceState(null, "", original);
		}
		try {
			await act(() => pending.resolve({ status: "existing" }));
		} finally {
			if (action === "navigate") history.replaceState(null, "", original);
		}
		expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
		if (action === "leave") return;
		expect(host.textContent).toContain("Covered");
		expect(host.textContent).toContain("Not attempted");
		if (action === "hide") expect(host.textContent).not.toContain(film.title);
	},
);

it("does not auto-dispatch another target when the browser only polls navigation", async () => {
	vi.stubGlobal("navigation", null);
	await render([first, film]);
	await click("Add first of 2");
	expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
	expect(host.textContent).toContain("Not attempted");
});
it("pauses on a lost reply, reconciles only matching revisions and never submits the uncertain target again", async () => {
	rpc.addBulkTarget.mockRejectedValueOnce(new Error("lost reply"));
	await render([first, film]);
	await click("Add 2 items");
	expect(host.textContent).toContain("Uncertain");
	expect(host.textContent).not.toContain("Review failures");
	const check = preview([first]);
	check.rows[0]!.status = "existing";
	check.destinations[0]!.revision = "another server";
	rpc.getBulkPreview.mockResolvedValueOnce(check);
	await click("Check uncertain");
	expect(host.textContent).toContain("Uncertain");
	check.destinations[0]!.revision = "tv";
	rpc.getBulkPreview.mockResolvedValueOnce(check);
	await click("Check uncertain");
	expect(host.textContent).toContain("Covered");
	expect(host.textContent).not.toContain("Added");
	await click("Review remaining");
	expect(rpc.getBulkPreview).toHaveBeenLastCalledWith([film]);
	expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
	await click("Add 1 item");
	expect(rpc.addBulkTarget).toHaveBeenLastCalledWith(
		expect.objectContaining({ sources: [{ ...film, origin: "upstream" }] }),
	);
	expect(host.textContent).toContain("Covered");
});

it.each([{ status: "review" }, { status: "failed", stop: true }] as const)(
	"continues past an isolated failure but pauses on $status and separates retries",
	async (result) => {
		rpc.addBulkTarget
			.mockResolvedValueOnce({ status: "failed" })
			.mockResolvedValueOnce(result);
		await render([first, film, extra]);
		await click("Add 3 items");
		expect(rpc.addBulkTarget).toHaveBeenCalledTimes(2);
		expect(host.textContent).toContain("Paused · 2 of 3 finished");
		await click("Review failures");
		expect(rpc.getBulkPreview).toHaveBeenLastCalledWith(
			result.status === "review" ? [first] : [first, film],
		);
		await click("Back");
		await click("Review remaining");
		expect(rpc.getBulkPreview).toHaveBeenLastCalledWith([extra]);
		expect(rpc.addBulkTarget).toHaveBeenCalledTimes(2);
	},
);

it("discards late previews when an installment is hidden and never names the hidden contributor", async () => {
	const pending = Promise.withResolvers<BulkPreview>();
	const sources = [first, sequel];
	const shared = preview([first]);
	Object.assign(shared.rows[0]!, {
		status: "blocked",
		reason: "Shares a target with a hidden title.",
	});
	rpc.getBulkPreview
		.mockReturnValueOnce(pending.promise)
		.mockResolvedValueOnce(shared);
	await render(sources);
	await render(sources, { 2: sequel.title });
	await act(() => pending.resolve(preview(sources)));
	await act(() => vi.advanceTimersByTimeAsync(10));
	expect(rpc.getBulkPreview).toHaveBeenLastCalledWith([first]);
	expect(host.textContent).not.toContain(sequel.title);
	expect(host.textContent).toContain("Shares a target with a hidden title.");
	expect(button("Add 0 items").disabled).toBe(true);
});

it("Escape during a send closes without confirming another operation", async () => {
	const pending = Promise.withResolvers<BulkResult>();
	rpc.addBulkTarget.mockReturnValueOnce(pending.promise);
	await render([first, film]);
	await click("Add 2 items");
	act(() => {
		document.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Escape",
				bubbles: true,
				cancelable: true,
			}),
		);
	});
	expect(onClose).toHaveBeenCalledTimes(1);
	await act(() => pending.resolve({ status: "added" }));
	expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
});

it("keeps exclusions and hidden removals but refuses confirmation without a hidden snapshot", async () => {
	const sources = [first, film, extra];
	await render(sources, { 4: extra.title });
	act(() =>
		host
			.querySelector<HTMLInputElement>('[aria-label="Include Meridian"]')!
			.click(),
	);
	await render(sources, null);
	expect(button("Add 0 items").disabled).toBe(true);
	expect(button("Refresh review").disabled).toBe(true);
	await render(sources);
	expect(host.textContent).not.toContain(extra.title);
	await click("Add 1 item");
	expect(rpc.addBulkTarget).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ provider: "radarr" }),
	);
});

it("stops on hidden snapshot loss and keeps the uncertain report through recovery", async () => {
	const pending = Promise.withResolvers<BulkResult>();
	rpc.addBulkTarget.mockReturnValueOnce(pending.promise);
	const sources = [first, film];
	await render(sources);
	await click("Add 2 items");
	await render(sources, null);
	await act(() => pending.resolve({ status: "added" }));
	expect(rpc.addBulkTarget).toHaveBeenCalledTimes(1);
	expect(host.textContent).toContain("Not attempted");
	await render(sources);
	expect(host.textContent).toContain("Added");
	await click("Review remaining");
	rpc.addBulkTarget.mockRejectedValueOnce(new Error("lost reply"));
	await click("Add 1 item");
	await render(sources, null);
	expect(host.textContent).toContain("Uncertain");
	await render(sources);
	expect(host.textContent).toContain("Uncertain");
	expect(host.textContent).toContain("Added");
	expect(rpc.getBulkPreview).toHaveBeenCalledTimes(2);
});

it.each(["mapping", "connection"])(
	"discards pending and confirmable previews on a %s revision",
	async (revision) => {
		const pending = Promise.withResolvers<BulkPreview>();
		const fresh = Promise.withResolvers<BulkPreview>();
		rpc.getBulkPreview
			.mockReturnValueOnce(pending.promise)
			.mockReturnValueOnce(fresh.promise);
		await render([first], { 2: sequel.title });
		act(() => {
			invalidateAfterProviderLibraryChange(client, "sonarr");
			invalidateAfterMappingsRevision(client, [film.anilistId]);
		});
		expect(rpc.getBulkPreview).toHaveBeenCalledTimes(1);
		act(() => {
			if (revision === "mapping")
				invalidateAfterMappingsRevision(client, [sequel.anilistId]);
			else resetAfterProviderConnectionChange(client, "sonarr");
		});
		expect(rpc.getBulkPreview).toHaveBeenCalledTimes(2);
		await act(() => pending.resolve(preview([first])));
		await act(() => vi.advanceTimersByTimeAsync(10));
		expect(button("Add 0 items").disabled).toBe(true);
		await act(() => fresh.resolve(preview([first])));
		await act(() => vi.advanceTimersByTimeAsync(10));
		const add = button("Add 1 item");
		act(() => {
			if (revision === "mapping")
				invalidateAfterMappingsRevision(client, [first.anilistId]);
			else resetAfterProviderConnectionChange(client, "sonarr");
			add.click();
		});
		expect(rpc.addBulkTarget).not.toHaveBeenCalled();
	},
);
