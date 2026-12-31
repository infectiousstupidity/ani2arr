// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { queryKeys } from "@/queries/query-keys";
import { publishExtensionResetCompleted } from "@/rpc/revision-signals";
import { createDefaultPublicOptions } from "@/settings/schema";
import { getPublicOptionsSnapshot } from "@/settings/store";
import { OptionsPage } from "./index";

const resetExtensionState = vi.hoisted(() => vi.fn());
vi.mock("@/rpc", () => ({ getAni2arrApi: () => ({ resetExtensionState }) }));
vi.mock("wxt/browser", async () => {
	const { fakeBrowser } = await import("wxt/testing/fake-browser");
	vi.spyOn(fakeBrowser.runtime, "getManifest").mockReturnValue({
		version: "0.0.0",
		manifest_version: 3,
		name: "ani2arr",
	});
	return { browser: fakeBrowser };
});
vi.mock("@/settings/store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/settings/store")>()),
	getPublicOptionsSnapshot: vi.fn(),
}));

it.each([
	[true, "Settings, mappings, and cached data were reset."],
	[false, "not all extension permissions could be removed"],
])(
	"displays the reset result after a broadcast unmounts AdvancedPage (permissions cleared: %s)",
	async (permissionsCleared, message) => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		const { fakeBrowser } = await import("wxt/testing/fake-browser");
		vi.spyOn(fakeBrowser.i18n, "getMessage").mockReturnValue("Message");
		const oldHash = globalThis.location.hash;
		globalThis.location.hash = "advanced";
		const client = new QueryClient();
		const defaults = createDefaultPublicOptions();
		client.setQueryData(queryKeys.publicOptions(), defaults);
		const readOptions = Promise.withResolvers<typeof defaults>();
		vi.mocked(getPublicOptionsSnapshot).mockReturnValue(readOptions.promise);
		const rpc = Promise.withResolvers<{
			ok: true;
			permissionsCleared: boolean;
		}>();
		resetExtensionState.mockReturnValueOnce(rpc.promise);
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		const mount = () =>
			root.render(
				<QueryClientProvider client={client}>
					<OptionsPage />
				</QueryClientProvider>,
			);
		const clickButton = (text: string) => {
			const button = [...document.querySelectorAll("button")].find(
				(candidate) => candidate.textContent?.trim() === text,
			);
			if (!button) throw new Error(`Button missing: ${text}`);
			button.click();
		};
		try {
			await act(async () => mount());
			await vi.waitFor(() =>
				expect(container.textContent).toContain("Reset all settings"),
			);
			await act(async () => clickButton("Reset all settings"));
			await act(async () => clickButton("Reset"));
			expect(resetExtensionState).toHaveBeenCalledOnce();

			await act(async () => {
				await publishExtensionResetCompleted();
			});
			await vi.waitFor(() => {
				expect(container.textContent).toContain("Loading settings...");
				expect(getPublicOptionsSnapshot).toHaveBeenCalled();
			});

			await act(async () => rpc.resolve({ ok: true, permissionsCleared }));
			expect(client.getQueryData(queryKeys.publicOptions())).toEqual(defaults);
			await act(async () => readOptions.resolve(defaults));
			await vi.waitFor(() =>
				expect(
					container.querySelector('[role="status"]')?.textContent,
				).toContain(message),
			);
		} finally {
			await act(async () => root.unmount());
			client.clear();
			container.remove();
			globalThis.location.hash = oldHash;
		}
	},
);
