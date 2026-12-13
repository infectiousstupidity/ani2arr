// @vitest-environment happy-dom
import {
	QueryClient,
	QueryClientProvider,
	notifyManager,
} from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { browser } from "wxt/browser";
import { getHiddenAnime, setAnimeHidden } from "@/settings/hidden-anime";
import { HiddenAnimeSection } from "./hidden-anime-section";

vi.mock("@/rpc", () => ({ getAni2arrApi: () => ({ setAnimeHidden }) }));

it("watches storage, retries failed reads and restores only the searched ID after a save failure", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	notifyManager.setScheduler(queueMicrotask);
	const client = new QueryClient();
	const container = document.createElement("div");
	const root = createRoot(container);
	const search = async (text: string) => {
		const input = container.querySelector("input")!;
		await act(async () => {
			Object.getOwnPropertyDescriptor(
				HTMLInputElement.prototype,
				"value",
			)!.set!.call(input, text);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
	};
	const click = async () =>
		act(async () => container.querySelector("button")!.click());
	try {
		vi.spyOn(browser.storage.local, "get").mockRejectedValueOnce(
			new Error("unavailable"),
		);
		await act(async () =>
			root.render(
				<QueryClientProvider client={client}>
					<HiddenAnimeSection />
				</QueryClientProvider>,
			),
		);
		expect(container.querySelector('[role="alert"]')?.textContent).toContain(
			"Could not load",
		);
		expect(container.textContent).not.toContain("No hidden anime");
		await click();
		expect(container.textContent).toContain("No hidden anime");

		await act(async () =>
			browser.storage.local.set({ hiddenAnime: { 11: "Alpha", 22: "Beta" } }),
		);
		await search("aLp");
		expect(container.textContent).toContain("Alpha");
		expect(container.textContent).not.toContain("Beta");
		await search("22");
		expect(container.textContent).not.toContain("Alpha");
		expect(container.textContent).toContain("Beta");
		vi.spyOn(browser.storage.local, "set").mockRejectedValueOnce(
			new Error("quota"),
		);
		await click();
		expect(container.querySelector('[role="alert"]')?.textContent).toContain(
			"Could not restore",
		);
		expect(container.textContent).toContain("Beta");
		await click();
		expect(container.textContent).toContain("No matching titles");
		await expect(getHiddenAnime()).resolves.toEqual({ 11: "Alpha" });
	} finally {
		await act(async () => root.unmount());
		client.clear();
		notifyManager.setScheduler((callback) => setTimeout(callback, 0));
	}
});
