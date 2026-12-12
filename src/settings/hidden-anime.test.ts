import { expect, it, vi } from "vitest";
import { browser } from "wxt/browser";
import { type AniListId, parseAniListId } from "@/anilist/types";
import {
	clearPersistentCaches,
	resetExtensionState,
} from "@/background/api-services";
import {
	getHiddenAnime,
	setAnimeHidden,
	watchHiddenAnime,
} from "./hidden-anime";
import { saveProviderConnectionSnapshot } from "./store";

vi.mock("@/anilist/metadata.store", () => ({ AniListMetadataStore: class {} }));
vi.mock("@/shared/cache/ttl-cache", () => ({
	createTtlCache: () => ({ clear: vi.fn() }),
	clearAllTtlCaches: vi.fn(),
}));

const first = { anilistId: parseAniListId(11), title: "First" };
const second = { anilistId: parseAniListId(22), title: "Second" };

it("serializes targeted changes and exposes committed hides to concurrent background checks", async () => {
	const extra = {
		...second,
		title: `  ${"界".repeat(200)}`,
		poster: "unused",
		provider: "sonarr",
	};
	const changes = Promise.all([
		setAnimeHidden(first),
		setAnimeHidden(extra),
		setAnimeHidden({ anilistId: first.anilistId, title: null }),
	]);
	await expect(getHiddenAnime()).resolves.toEqual({ 22: "界".repeat(160) });
	await changes;
	await expect(browser.storage.local.get("hiddenAnime")).resolves.toEqual({
		hiddenAnime: { 22: "界".repeat(160) },
	});
});

it("reports only newly hidden IDs and flags malformed changes for refetch", async () => {
	const changed = vi.fn();
	const stop = watchHiddenAnime(changed);
	try {
		await setAnimeHidden(first);
		await setAnimeHidden(second);
		await setAnimeHidden({ ...first, title: null });
		await browser.storage.local.set({
			hiddenAnime: { 11: "First", 22: false },
		});
		expect(changed.mock.calls).toEqual([[[11]], [[22]], [[]], [null]]);
	} finally {
		stop();
	}
});

it("discards an in-flight background read superseded by a hide", async () => {
	const started = Promise.withResolvers<void>();
	const stale = Promise.withResolvers<Record<string, unknown>>();
	vi.spyOn(browser.storage.local, "get").mockImplementationOnce(() => {
		started.resolve();
		return stale.promise;
	});
	const check = getHiddenAnime();
	await started.promise;
	await setAnimeHidden(first);
	stale.resolve({});
	await expect(check).resolves.toEqual({ 11: "First" });
});

it("does not repair malformed storage on read or replace it on write", async () => {
	await expect(getHiddenAnime()).resolves.toEqual({});
	await expect(
		setAnimeHidden({ ...first, anilistId: 0 as AniListId }),
	).rejects.toThrow();
	await expect(setAnimeHidden({ ...first, title: " " })).rejects.toThrow();
	await expect(browser.storage.local.get("hiddenAnime")).resolves.toEqual({});
	const broken = { hiddenAnime: { 11: "First", 22: false } };
	await browser.storage.local.set(broken);
	await expect(getHiddenAnime()).rejects.toThrow();
	await expect(setAnimeHidden(second)).rejects.toThrow();
	await expect(browser.storage.local.get("hiddenAnime")).resolves.toEqual(
		broken,
	);
});

it("surfaces save failures without losing existing IDs or blocking the next write", async () => {
	await setAnimeHidden(first);
	vi.spyOn(browser.storage.local, "set").mockRejectedValueOnce(
		new Error("quota"),
	);
	const failed = setAnimeHidden({ anilistId: first.anilistId, title: null });
	const pending = setAnimeHidden(second);
	await expect(failed).rejects.toThrow("quota");
	await pending;
	await expect(getHiddenAnime()).resolves.toEqual({
		11: "First",
		22: "Second",
	});
});

it("preserves hides through connection and cache changes but removes them on full reset", async () => {
	await setAnimeHidden(first);
	await saveProviderConnectionSnapshot("sonarr", {
		url: "https://sonarr.example",
		apiKey: "fixture",
	});
	await clearPersistentCaches();
	await expect(getHiddenAnime()).resolves.toEqual({ 11: "First" });
	await Promise.all([setAnimeHidden(second), resetExtensionState()]);
	await expect(browser.storage.local.get("hiddenAnime")).resolves.toEqual({});
});
