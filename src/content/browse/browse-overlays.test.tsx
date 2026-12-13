// @vitest-environment happy-dom

import * as Tooltip from "@radix-ui/react-tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import { sourceIdentityKey } from "@/mapping/source-identity";
import { parseMyAnimeListId } from "@/myanimelist/types";
import { parseTmdbId } from "@/providers/schemas";
import { queryKeys } from "@/queries/query-keys";
import type { Ani2arrApi } from "@/rpc";
import { createDefaultPublicOptions } from "@/settings/schema";
import { anilistBrowseAdapter } from "@/content/anilist/browse/adapter";
import { AniListOverlays } from "@/content/anilist/browse/search";
import { BrowseOverlays } from "./browse-overlays";
import type { BrowseAdapter } from "./types";

const rpc = {
	resolveAniListIdsForSources:
		vi.fn<Ani2arrApi["resolveAniListIdsForSources"]>(),
	getMappingIdentities: vi.fn<Ani2arrApi["getMappingIdentities"]>(),
	getSeriesStatus: vi.fn<Ani2arrApi["getSeriesStatus"]>(),
	getMovieStatus: vi.fn<Ani2arrApi["getMovieStatus"]>(),
	getSeerrTarget: vi.fn<Ani2arrApi["getSeerrTarget"]>(),
	getSeerrMediaStatus: vi.fn<Ani2arrApi["getSeerrMediaStatus"]>(),
};
vi.mock("@/settings/hidden-anime", () => ({
	getHiddenAnime: async () => ({ 2: "Anime 2" }),
	watchHiddenAnime: () => vi.fn(),
}));
vi.mock("@/rpc", () => ({ getAni2arrApi: () => rpc }));
vi.mock("@/queries/use-a2a-broadcasts", () => ({ useA2aBroadcasts: () => {} }));

function mal(id: number) {
	return { source: "mal" as const, id: parseMyAnimeListId(id) };
}

let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	// These cards represent visible host cards; happy-dom does not lay them out.
	vi.stubGlobal("IntersectionObserver", void 0);
	vi.useFakeTimers();
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const options = createDefaultPublicOptions();
	options.providers.sonarr.isConfigured = true;
	options.providers.radarr.isConfigured = true;
	options.seerr.isConfigured = true;
	client.setQueryData(queryKeys.publicOptions(), options);

	host = document.createElement("div");
	const mount = document.createElement("div");
	host.append(mount);
	document.body.append(host);
	root = createRoot(mount);

	const unmapped = {
		mapping: { kind: "unmapped" as const, hadResolveAttempt: true },
		isInLibrary: null,
	};
	rpc.getSeriesStatus.mockResolvedValue(unmapped);
	rpc.getMovieStatus.mockResolvedValue(unmapped);
	rpc.getSeerrTarget.mockImplementation(async ({ source, mediaType }) => {
		const target = {
			source: "manual" as const,
			tmdbId: parseTmdbId(source.id),
		};
		return mediaType === "movie"
			? { ...target, mediaType }
			: { ...target, mediaType, seasons: [1] };
	});
	rpc.getSeerrMediaStatus.mockResolvedValue({
		target: "available",
		overall: "available",
	});
});

afterEach(() => {
	act(() => root.unmount());
	client.clear();
	host.remove();
	vi.useRealTimers();
	vi.resetAllMocks();
});

function appendCard(id: number): HTMLElement {
	const card = document.createElement("div");
	card.dataset.malId = String(id);
	host.append(card);
	return card;
}

async function mountOverlays(): Promise<void> {
	const adapter: BrowseAdapter = {
		cardSelector: "[data-mal-id]",
		getScanRoot: () => host,
		getObserverRoot: () => host,
		parseCard: (card) =>
			card instanceof HTMLElement
				? {
						source: mal(Number(card.dataset.malId)),
						format: "TV",
						title: `MAL ${card.dataset.malId}`,
						mountTarget: card,
						presentation: "action-row",
					}
				: null,
	};
	const renderOverlays = () =>
		root.render(
			<QueryClientProvider client={client}>
				<Tooltip.Provider>
					<BrowseOverlays adapter={adapter} portalContainer={host} />
				</Tooltip.Provider>
			</QueryClientProvider>,
		);
	await act(renderOverlays);
}

async function waitFor(check: () => void): Promise<void> {
	// Flush observers, the RPC batch loader, and TanStack notifications in act.
	for (let step = 0; step < 5; step++) {
		await act(() => vi.advanceTimersByTimeAsync(20));
	}
	check();
}

function assertUsable(card: HTMLElement, provider: "Sonarr" | "Radarr"): void {
	const button = card.querySelector(
		`[aria-label="${CSS.escape(provider)} actions"] button:not([disabled])`,
	);
	expect(button?.textContent).toBe("Find match…");
}

it("limits selection to AniList results and resets it on search changes with all provider overlays off", async () => {
	const options = createDefaultPublicOptions();
	for (const provider of ["sonarr", "radarr", "seerr"] as const)
		options.ui.browseCards[provider].enabled = false;
	client.setQueryData(queryKeys.publicOptions(), options);
	const page = document.createElement("div");
	page.innerHTML = `<div class="search"><div class="results"><div class="media-card"><a class="cover" href="/anime/1/"></a><a class="title">Anime 1</a></div><div class="media-card"><a class="cover" href="/anime/2/"></a><a class="title">Anime 2</a></div></div><div class="results"><div class="media-card"><a class="cover" href="/anime/3/"></a><a class="title">Anime 3</a></div></div></div><div class="media-card"><a class="cover" href="/anime/4/"></a><a class="title">Anime 4</a></div>`;
	host.append(page);
	const render = (path: string) =>
		act(() =>
			root.render(
				<QueryClientProvider client={client}>
					<AniListOverlays
						adapter={anilistBrowseAdapter}
						portalContainer={host}
						url={`https://anilist.co/${path}`}
					/>
				</QueryClientProvider>,
			),
		);
	const button = (label: string) =>
		[...host.querySelectorAll("button")].find((b) => b.textContent === label);
	await render("search/anime");
	await waitFor(() => expect(button("Select")).toBeDefined());
	expect(page.querySelector("[aria-label='Hide Anime 4']")).toBeNull();
	act(() => button("Select")?.click());
	act(() => button("Select loaded")?.click());
	expect(button("Review 2 titles")?.disabled).toBe(false);
	expect(page.querySelector("[aria-label='Select Anime 2']")).toBeNull();
	await render("search/anime#section");
	expect(button("Review 2 titles")).toBeDefined();
	await render("search/anime?year=2025");
	await waitFor(() => expect(button("Select")).toBeDefined());
	expect(button("Review 2 titles")).toBeUndefined();
	for (const call of Object.values(rpc)) expect(call).not.toHaveBeenCalled();
	await render("home");
	expect(page.querySelector("[data-a2a-hidden]")).toBeNull();
	expect(button("Select")).toBeUndefined();
});

it("waits for MAL and linked mapping identities, and preserves resolved routes across a failed append", async () => {
	const linkedId = parseAniListId(123);
	const initialLookup =
		Promise.withResolvers<
			Awaited<ReturnType<Ani2arrApi["resolveAniListIdsForSources"]>>
		>();
	const appendedLookup =
		Promise.withResolvers<
			Awaited<ReturnType<Ani2arrApi["resolveAniListIdsForSources"]>>
		>();
	const linkedMapping =
		Promise.withResolvers<
			Awaited<ReturnType<Ani2arrApi["getMappingIdentities"]>>
		>();
	rpc.resolveAniListIdsForSources.mockImplementation((sources) =>
		sources.some(({ id }) => id === mal(3).id)
			? appendedLookup.promise
			: initialLookup.promise,
	);
	rpc.getMappingIdentities.mockReturnValue(linkedMapping.promise);

	const linked = appendCard(1);
	const unlinked = appendCard(2);
	await mountOverlays();
	await waitFor(() =>
		expect(rpc.resolveAniListIdsForSources).toHaveBeenCalled(),
	);
	for (const card of [linked, unlinked])
		expect.soft(card.querySelector("button")).toBeNull();
	for (const call of [
		rpc.getSeriesStatus,
		rpc.getMovieStatus,
		rpc.getSeerrTarget,
		rpc.getSeerrMediaStatus,
	]) {
		expect.soft(call).not.toHaveBeenCalled();
	}

	await act(async () =>
		initialLookup.resolve({
			[sourceIdentityKey(mal(1))]: linkedId,
			[sourceIdentityKey(mal(2))]: null,
		}),
	);
	await waitFor(() => {
		expect(rpc.getMappingIdentities).toHaveBeenCalledWith([linkedId]);
		assertUsable(unlinked, "Sonarr");
	});
	expect.soft(linked.querySelector("button")).toBeNull();
	expect.soft(rpc.getMovieStatus).not.toHaveBeenCalled();
	expect
		.soft(rpc.getSeriesStatus)
		.not.toHaveBeenCalledWith(expect.objectContaining({ source: mal(1) }));
	expect
		.soft(rpc.getSeerrTarget)
		.not.toHaveBeenCalledWith(expect.objectContaining({ source: mal(1) }));

	await act(async () =>
		linkedMapping.resolve([
			{
				source: { source: "anilist", id: linkedId },
				anilistId: linkedId,
				provider: "radarr",
				result: { kind: "mapped", source: "manual", providerId: 456 },
			},
		]),
	);
	await waitFor(() => {
		assertUsable(linked, "Radarr");
		expect(rpc.getMovieStatus).toHaveBeenCalledWith(
			expect.objectContaining({ source: mal(1) }),
		);
		expect(rpc.getSeerrMediaStatus).toHaveBeenCalledWith({
			mediaType: "movie",
			tmdbId: 1,
		});
	});

	const appended = appendCard(3);
	await waitFor(() =>
		expect(rpc.resolveAniListIdsForSources).toHaveBeenCalledWith(
			expect.arrayContaining([mal(3)]),
		),
	);
	assertUsable(linked, "Radarr");
	assertUsable(unlinked, "Sonarr");
	expect.soft(appended.querySelector("button")).toBeNull();
	for (const call of [
		rpc.getSeriesStatus,
		rpc.getMovieStatus,
		rpc.getSeerrTarget,
	]) {
		expect
			.soft(call)
			.not.toHaveBeenCalledWith(expect.objectContaining({ source: mal(3) }));
	}
	expect
		.soft(rpc.getSeerrMediaStatus)
		.not.toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 3 }));

	await act(async () =>
		appendedLookup.reject(new Error("MAL identity lookup failed")),
	);
	await waitFor(() => {
		assertUsable(appended, "Sonarr");
		expect(rpc.getSeerrMediaStatus).toHaveBeenCalledWith({
			mediaType: "tv",
			tmdbId: 3,
			seasons: [1],
		});
	});
	assertUsable(linked, "Radarr");
	assertUsable(unlinked, "Sonarr");
	expect(rpc.getSeriesStatus).not.toHaveBeenCalledWith(
		expect.objectContaining({ source: mal(1) }),
	);
	expect(rpc.getSeerrTarget).not.toHaveBeenCalledWith(
		expect.objectContaining({ source: mal(1), mediaType: "tv" }),
	);
	expect(rpc.getMappingIdentities).toHaveBeenCalledTimes(1);
	expect(rpc.resolveAniListIdsForSources.mock.calls).toEqual([
		[[mal(1), mal(2)]],
		[[mal(3)]],
	]);
});
