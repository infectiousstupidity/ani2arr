// @vitest-environment happy-dom
import {
	QueryClient,
	QueryClientProvider,
	notifyManager,
} from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createDefaultPublicOptions } from "@/settings/schema";
import { getPublicOptionsSnapshot } from "@/settings/store";
import { UiPage } from "./ui-page";

const updatePublicOptions = vi.fn();
vi.mock("@/rpc", () => ({ getAni2arrApi: () => ({ updatePublicOptions }) }));
vi.mock("@/settings/store", () => ({ getPublicOptionsSnapshot: vi.fn() }));
vi.mock("./hidden-anime-section", () => ({ HiddenAnimeSection: () => null }));

it("rolls back only the failed preference and keeps the other selected until its saved snapshot arrives", async () => {
	const language = Promise.withResolvers<{ ok: true }>();
	const status = Promise.withResolvers<{ ok: true }>();
	updatePublicOptions
		.mockReturnValueOnce(language.promise)
		.mockReturnValueOnce(status.promise);
	const saved = createDefaultPublicOptions();
	saved.ui.browseCards.primaryStatus = "seerr";
	const snapshot = Promise.withResolvers<typeof saved>();
	vi.mocked(getPublicOptionsSnapshot)
		.mockResolvedValueOnce(createDefaultPublicOptions())
		.mockReturnValue(snapshot.promise);

	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	notifyManager.setScheduler(queueMicrotask);
	const client = new QueryClient();
	const container = document.createElement("div");
	const root = createRoot(container);
	const radio = (label: string) =>
		[...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
			(button) => button.textContent === label,
		)!;
	const selected = (label: string) => radio(label).getAttribute("aria-checked");
	try {
		await act(async () =>
			root.render(
				<QueryClientProvider client={client}>
					<UiPage />
				</QueryClientProvider>,
			),
		);
		await act(async () => radio("English").click());
		expect(updatePublicOptions).not.toHaveBeenCalled();
		await act(async () => radio("Native").click());
		expect(selected("Native")).toBe("true");
		await act(async () => radio("Seerr").click());
		expect(selected("Seerr")).toBe("true");
		expect(updatePublicOptions).toHaveBeenCalledTimes(2);

		await act(async () => language.reject(new Error("Language save failed")));
		expect(container.querySelector('[role="alert"]')?.textContent).toContain(
			"Language save failed",
		);
		expect(selected("English")).toBe("true");
		expect(selected("Seerr")).toBe("true");

		await act(async () => status.resolve({ ok: true }));
		expect(selected("Seerr")).toBe("true");
		await act(async () => radio("Arr").click());
		expect(updatePublicOptions).toHaveBeenCalledTimes(2);
		await act(async () => snapshot.resolve(saved));
		expect(selected("Seerr")).toBe("true");
		expect(radio("Arr").getAttribute("aria-disabled")).not.toBe("true");
	} finally {
		await act(async () => root.unmount());
		client.clear();
		notifyManager.setScheduler((callback) => setTimeout(callback, 0));
	}
});
