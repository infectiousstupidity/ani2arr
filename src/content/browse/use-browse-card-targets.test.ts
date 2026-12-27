// @vitest-environment happy-dom

/** DOM target tests for browse-card light-DOM portal containers. */

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import { anilistBrowseAdapter } from "@/content/anilist/browse/adapter";
import {
	BROWSE_OVERLAY_CONTAINER_CLASS,
	type BrowseAdapter,
	type HostMediaTarget,
} from "./types";
import {
	cleanupBrowseCardTargets,
	isRelevantBrowseMutation,
	scanBrowseCardTargets,
	useBrowseCardTargets,
} from "./use-browse-card-targets";

function createCard(id: number, title = "Example"): HTMLElement {
	const card = document.createElement("div");
	card.className = "card";
	card.dataset.id = String(id);
	card.dataset.title = title;

	const cover = document.createElement("a");
	cover.className = "cover";
	cover.href = `/anime/${id}`;
	card.append(cover);
	document.body.append(card);
	return card;
}

function getCover(card: Element): HTMLElement {
	const cover = card.querySelector<HTMLElement>(".cover");
	if (!cover) throw new Error("Expected cover");
	return cover;
}

function createAniListCard(id: number, title: string): HTMLElement {
	const card = document.createElement("div");
	card.className = "media-card";
	const cover = document.createElement("a");
	cover.className = "cover";
	cover.href = `/anime/${id}`;
	const titleLink = document.createElement("a");
	titleLink.className = "title";
	titleLink.textContent = title;
	card.append(cover, titleLink);
	return card;
}

function getPlacementContainer(card: Element): HTMLElement | null {
	return getCover(card).querySelector(`.${BROWSE_OVERLAY_CONTAINER_CLASS}`);
}

function createAdapter(
	input: {
		anchorCorner?: BrowseAdapter["anchorCorner"];
		presentation?: "status-column";
	} = {},
): BrowseAdapter {
	return {
		cardSelector: ".card",
		parseCard(card): HostMediaTarget | null {
			const mountTarget = card.querySelector<HTMLElement>(
				input.presentation === "status-column" ? ".status" : ".cover",
			);
			if (!mountTarget) return null;
			const anilistId = parseAniListId(
				Number((card as HTMLElement).dataset.id),
			);
			return {
				source: { source: "anilist", id: anilistId },
				anilistId,
				title: (card as HTMLElement).dataset.title ?? "",
				format: null,
				mountTarget,
				...(input.presentation ? { presentation: input.presentation } : {}),
			};
		},
		getScanRoot: () => document.body,
		getObserverRoot: () => document.body,
		...(input.anchorCorner ? { anchorCorner: input.anchorCorner } : {}),
	};
}

describe("scanBrowseCardTargets", () => {
	beforeEach(() => {
		document.body.replaceChildren();
	});

	it("creates, reuses, and cleans one portal target", () => {
		const card = createCard(101);
		const options = {
			adapter: createAdapter({ anchorCorner: "bottom-left" }),
		};

		const firstTargets = scanBrowseCardTargets(options);
		const firstContainer = getPlacementContainer(card);
		const secondTargets = scanBrowseCardTargets(options);

		expect(firstTargets).toHaveLength(1);
		expect(secondTargets).toHaveLength(1);
		expect(firstContainer).not.toBeNull();
		expect(secondTargets[0]?.container).toBe(firstContainer);
		expect(getCover(card).dataset.a2aProcessed).toBe("anilist:101");
		expect(firstContainer?.dataset.corner).toBe("bottom-left");

		cleanupBrowseCardTargets(firstTargets);

		expect(getCover(card).dataset.a2aProcessed).toBeUndefined();
		expect(getPlacementContainer(card)).toBeNull();
	});

	it("uses unique stable portal keys for duplicate media cards", () => {
		createCard(147_105, "Tongari Boushi no Atelier");
		createCard(147_105, "Tongari Boushi no Atelier");
		const options = { adapter: createAdapter() };

		const firstKeys = scanBrowseCardTargets(options).map(
			(target) => target.key,
		);
		const secondKeys = scanBrowseCardTargets(options).map(
			(target) => target.key,
		);

		expect(new Set(firstKeys).size).toBe(2);
		expect(secondKeys).toEqual(firstKeys);
	});

	it("prepends, reuses, and cleans a status-column target", () => {
		const card = createCard(52_991, "Sousou no Frieren");
		const statusCell = document.createElement("td");
		statusCell.className = "status";
		const nativeButton = document.createElement("a");
		nativeButton.textContent = "Add to My List";
		statusCell.append(nativeButton);
		card.append(statusCell);
		const options = {
			adapter: createAdapter({ presentation: "status-column" }),
		};

		const firstTargets = scanBrowseCardTargets(options);
		const container = firstTargets[0]?.container;
		const secondTargets = scanBrowseCardTargets(options);

		expect(firstTargets).toHaveLength(1);
		expect(secondTargets[0]?.container).toBe(container);
		expect(container?.dataset.presentation).toBe("status-column");
		expect([...statusCell.children]).toEqual([container, nativeButton]);

		cleanupBrowseCardTargets(firstTargets);

		expect([...statusCell.children]).toEqual([nativeButton]);
		expect(statusCell.dataset.a2aProcessed).toBeUndefined();
	});

	it("incrementally parses title replacements and tail appends, preserving order and cleanup", async () => {
		const page = document.createElement("main");
		page.className = "page-content";
		const first = createAniListCard(1, "First");
		const second = createAniListCard(2, "Second");
		page.append(first, second);
		document.body.append(page);
		const parseCard = vi.spyOn(anilistBrowseAdapter, "parseCard");
		const renderHost = document.createElement("div");
		document.body.append(renderHost);
		const root = createRoot(renderHost);
		async function update(change: () => void) {
			await act(async () => {
				change();
				// Let the observer enqueue its frame before we await it.
				await Promise.resolve();
				await new Promise<number>(requestAnimationFrame);
			});
		}
		function Targets() {
			const targets = useBrowseCardTargets(anilistBrowseAdapter, true);
			return createElement(
				"div",
				null,
				targets.map((target) => target.parsed.title).join(","),
			);
		}

		await act(async () => root.render(createElement(Targets)));
		parseCard.mockClear();
		const firstTitle = first.querySelector<HTMLAnchorElement>(".title");
		if (!firstTitle) throw new Error("Expected first title");
		await update(() => {
			firstTitle.textContent = "First revised";
		});
		expect(parseCard).toHaveBeenCalledTimes(1);
		expect(parseCard).toHaveBeenCalledWith(first);
		expect(renderHost.textContent).toContain("First revised,Second");

		parseCard.mockClear();
		const third = createAniListCard(3, "Third");
		await update(() => {
			page.append(third);
		});
		expect(parseCard).toHaveBeenCalledTimes(1);
		expect(parseCard).toHaveBeenCalledWith(third);
		expect(renderHost.textContent).toContain("First revised,Second,Third");

		const replacementPage = document.createElement("main");
		replacementPage.className = "page-content";
		const replacement = createAniListCard(4, "Replacement");
		replacementPage.append(replacement);
		parseCard.mockClear();
		await update(() => {
			page.replaceWith(replacementPage);
		});
		expect(parseCard).toHaveBeenCalledWith(replacement);
		expect(renderHost.textContent).toContain("Replacement");
		expect(renderHost.textContent).not.toContain("First revised");
		await act(async () => root.unmount());
		expect(
			document.querySelectorAll(`.${BROWSE_OVERLAY_CONTAINER_CLASS}`),
		).toHaveLength(0);
	});

	it("rescans only for mutations that can change parsed cards", async () => {
		const card = createCard(1);
		const [target] = scanBrowseCardTargets({ adapter: createAdapter() });
		if (!target) throw new Error("Expected target");
		const outside = document.createElement("div");
		document.body.append(outside);

		const records: MutationRecord[] = [];
		const observer = new MutationObserver((batch) => records.push(...batch));
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["href"],
			characterData: true,
		});
		const relevantAfter = async (mutate: () => void): Promise<boolean> => {
			records.length = 0;
			mutate();
			await Promise.resolve();
			return records.some((record) =>
				isRelevantBrowseMutation(record, ".card"),
			);
		};

		// Overlay portal renders and their container never trigger a rescan.
		expect(await relevantAfter(() => target.container.append("status"))).toBe(
			false,
		);
		expect(
			await relevantAfter(() =>
				getCover(card).append(document.createElement("div")),
			),
		).toBe(true);
		expect(
			await relevantAfter(() => {
				target.container.remove();
				getCover(card).append(target.container);
			}),
		).toBe(false);
		// Host changes outside cards are ignored unless they add or remove cards.
		expect(await relevantAfter(() => outside.append("feed item"))).toBe(false);
		expect(await relevantAfter(() => createCard(2))).toBe(true);
		expect(
			await relevantAfter(() =>
				getCover(card).setAttribute("href", "/anime/3"),
			),
		).toBe(true);
		observer.disconnect();
	});
});
