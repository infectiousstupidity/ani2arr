// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { browser } from "wxt/browser";
import { scanBrowseCardTargets } from "@/content/browse/use-browse-card-targets";
import type { Ani2arrApi } from "@/rpc";
import { anilistBrowseAdapter } from "./adapter";
import { BrowseActions } from "./browse-actions";

const setAnimeHidden = vi.fn<Ani2arrApi["setAnimeHidden"]>();
vi.mock("@/rpc", () => ({ getAni2arrApi: () => ({ setAnimeHidden }) }));
const review = vi.fn();
let client: QueryClient;
let page: HTMLElement;
let toolbar: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.useFakeTimers();
	client = new QueryClient();
	page = document.createElement("main");
	page.className = "page-content search";
	toolbar = document.createElement("div");
	page.append(toolbar);
	document.body.append(page);
	root = createRoot(toolbar);
	setAnimeHidden.mockResolvedValue();
});

afterEach(() => {
	act(() => root.unmount());
	client.clear();
	vi.useRealTimers();
	page.remove();
});

function grid() {
	const results = document.createElement("div");
	results.className = "results";
	page.append(results);
	return results;
}

function addCard(results: HTMLElement, id: number) {
	const item = document.createElement("div");
	item.className = "media-card-wrap";
	const card = document.createElement("div");
	card.className = "media-card";
	const cover = document.createElement("a");
	cover.className = "cover";
	cover.href = `/anime/${id}`;
	const title = document.createElement("a");
	title.className = "title";
	title.textContent = `Anime ${id}`;
	card.append(cover, title);
	item.append(card);
	results.append(item);
	return { item, card, cover, title };
}

function render(
	hidden: Record<number, string> = {},
	inactive = false,
	context = "anime",
	seerrPreview = false,
) {
	const targets = scanBrowseCardTargets({ adapter: anilistBrowseAdapter });
	act(() =>
		root.render(
			<StrictMode>
				<QueryClientProvider client={client}>
					<BrowseActions
						key={context}
						targets={targets}
						hidden={hidden}
						inactive={inactive}
						portalContainer={toolbar}
						onReview={review}
						seerrPreview={seerrPreview}
					/>
				</QueryClientProvider>
			</StrictMode>,
		),
	);
}

function button(label: string, scope = toolbar) {
	const target = [...scope.querySelectorAll("button")].find(
		(node) => (node.getAttribute("aria-label") ?? node.textContent) === label,
	);
	if (!target) throw new Error(`Missing button: ${label}`);
	return target;
}

function checkbox(scope: HTMLElement) {
	const input = scope.querySelector("input");
	if (!input) throw new Error("Missing selection control");
	return input;
}

it("hides duplicate layout items, undoes a specific earlier hide and cleans up recycled and detached items", async () => {
	const first = grid();
	const a = addCard(first, 1);
	const second = grid();
	const duplicate = addCard(second, 1);
	const b = addCard(second, 2);
	const sentinel = document.createElement("div");
	second.append(sentinel);
	render();
	expect(a.cover.querySelector("button")).toBeNull();
	await act(async () => button("Hide Anime 1", a.card).click());
	expect(setAnimeHidden).toHaveBeenCalledWith({
		anilistId: 1,
		title: "Anime 1",
	});
	render({ 1: "Anime 1" });
	expect(a.item.dataset.a2aHidden).toBe("tail");
	expect(duplicate.item.dataset.a2aHidden).toBe("collapsed");
	await act(async () => button("Hide Anime 2", b.card).click());
	render({ 1: "Anime 1", 2: "Anime 2" });
	expect(duplicate.item.dataset.a2aHidden).toBe("tail");
	expect(b.item.dataset.a2aHidden).toBe("tail");
	expect(second.querySelectorAll("[data-a2a-hidden]")).toHaveLength(2);
	expect(sentinel.dataset.a2aHidden).toBeUndefined();
	await act(async () => button("Undo hide · Anime 1").click());
	expect(setAnimeHidden).toHaveBeenLastCalledWith({
		anilistId: 1,
		title: null,
	});
	render({ 2: "Anime 2" });
	expect(a.item.dataset.a2aHidden).toBeUndefined();
	expect(duplicate.item.dataset.a2aHidden).toBeUndefined();
	b.cover.href = "/anime/3";
	b.title.textContent = "Anime 3";
	render({ 2: "Anime 2" });
	expect(b.item.dataset.a2aHidden).toBeUndefined();
	expect(button("Hide Anime 3", b.card)).toBeDefined();
	render({ 1: "Anime 1" });
	a.item.remove();
	render({ 1: "Anime 1" });
	expect(a.item.dataset.a2aHidden).toBeUndefined();
	expect(a.card.querySelector("button")).toBeNull();
	act(() => root.render(null));
	expect(page.querySelector("[data-a2a-hidden],button")).toBeNull();
});

it("opens the same selection exclusively in Seerr preview and restores its trigger", () => {
	addCard(grid(), 1);
	render();
	act(() => button("Select").click());
	act(() => button("Select loaded").click());
	expect(toolbar.textContent).not.toContain("Preview Seerr");
	render({}, false, "anime", true);
	act(() => button("Preview Seerr").click());
	expect(review).toHaveBeenLastCalledWith({
		destination: "seerr",
		sources: [{ anilistId: 1, title: "Anime 1", format: null }],
	});
	render({}, true, "anime", true);
	render({}, false, "anime", true);
	expect(document.activeElement).toBe(button("Preview Seerr"));
});

it("keeps unique selected snapshots across append, clear loaded, review and remount, but not hide or restore", async () => {
	const results = grid();
	const a = addCard(results, 1);
	const duplicate = addCard(grid(), 1);
	const b = addCard(results, 2);
	render();
	expect(page.querySelector("input")).toBeNull();
	act(() => button("Select").click());
	act(() => checkbox(a.item).click());
	expect(checkbox(duplicate.item).checked).toBe(true);
	act(() => button("Select loaded").click());
	expect(checkbox(b.item).checked).toBe(true);
	const c = addCard(results, 3);
	render();
	expect(checkbox(c.item).checked).toBe(false);
	expect(toolbar.textContent).toContain("2 selected · 3 loaded");
	a.item.remove();
	duplicate.item.remove();
	render();
	act(() => button("Clear loaded").click());
	expect(checkbox(b.item).checked).toBe(false);
	act(() => button("Review 1 title").click());
	expect(review).toHaveBeenCalledWith({
		destination: "library",
		sources: [{ anilistId: 1, title: "Anime 1", format: null }],
	});
	render({}, true);
	expect(page.querySelector("button, input")).toBeNull();
	act(() => {
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
	});
	results.append(a.item);
	render();
	expect(document.activeElement).toBe(button("Review 1 title"));
	expect(checkbox(a.item).checked).toBe(true);
	expect(setAnimeHidden).not.toHaveBeenCalled();
	render({ 1: "Anime 1" });
	expect(button("Review 0 titles").disabled).toBe(true);
	act(() => button("Show hidden · 1").click());
	expect(a.item.dataset.a2aHidden).toBeUndefined();
	expect(a.item.querySelector("input")).toBeNull();
	act(() => button("Select loaded").click());
	expect(toolbar.textContent).toContain("2 selected · 2 loaded");
	await act(async () => button("Restore Anime 1", a.item).click());
	expect(setAnimeHidden).toHaveBeenCalledWith({ anilistId: 1, title: null });
	render({ 99: "Other hidden title" });
	expect(toolbar.textContent).not.toContain("Conceal again");
	render({ 99: "Other hidden title", 1: "Anime 1" });
	expect(a.item.dataset.a2aHidden).toBeDefined();
	render();
	expect(checkbox(a.item).checked).toBe(false);
});

it("forgets detached selections on a remote hide during review, clear selection, Escape or navigation", () => {
	const results = grid();
	const a = addCard(results, 1);
	addCard(results, 2);
	render();
	act(() => button("Select").click());
	act(() => button("Select loaded").click());
	a.item.remove();
	render({ 1: "Anime 1" }, true);
	render();
	expect(toolbar.textContent).toContain("1 selected");
	results.append(a.item);
	render();
	expect(checkbox(a.item).checked).toBe(false);
	act(() => checkbox(a.item).click());
	a.item.remove();
	render();
	act(() => button("Clear selection").click());
	expect(toolbar.textContent).toContain("0 selected");
	act(() => button("Select loaded").click());
	act(() => {
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
	});
	expect(document.activeElement).toBe(button("Select"));
	act(() => button("Select").click());
	expect(toolbar.textContent).toContain("0 selected");
	act(() => button("Select loaded").click());
	render({}, false, "anime?year=2026");
	expect(page.querySelector("input")).toBeNull();
	expect(setAnimeHidden).not.toHaveBeenCalled();
});

it("drops a detached selection even when a remote hide and restore occur between snapshots", async () => {
	const results = grid();
	const a = addCard(results, 1);
	const b = addCard(results, 2);
	render();
	act(() => button("Select").click());
	act(() => button("Select loaded").click());
	a.item.remove();
	render({}, true);
	await act(async () => {
		await browser.storage.local.set({ hiddenAnime: { 1: "Anime 1" } });
		await browser.storage.local.set({ hiddenAnime: {} });
	});
	results.append(a.item);
	render();
	expect(checkbox(a.item).checked).toBe(false);
	expect(checkbox(b.item).checked).toBe(true);
});

it("announces a failed hide without suppressing the card or losing selection", async () => {
	const save = Promise.withResolvers<void>();
	setAnimeHidden.mockReturnValueOnce(save.promise);
	const a = addCard(grid(), 1);
	render();
	act(() => button("Select").click());
	act(() => checkbox(a.item).click());
	await act(async () => {
		button("Hide Anime 1", a.item).click();
		await vi.advanceTimersByTimeAsync(1);
	});
	expect(toolbar.textContent).toContain("0 selected");
	expect(a.item.dataset.a2aHidden).toBe("tail");
	await act(async () => {
		save.reject(new Error("save failed"));
		await vi.advanceTimersByTimeAsync(1);
	});
	expect(toolbar.querySelector('[role="alert"]')?.textContent).toContain(
		"Could not save",
	);
	expect(a.item.dataset.a2aHidden).toBeUndefined();
	expect(checkbox(a.item).checked).toBe(true);
});
