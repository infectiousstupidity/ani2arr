// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ProviderTagField } from "@/features/provider-ui/provider-tag-field";
import type { useUpdatePublicOptions } from "@/queries/options";
import type { RadarrFormState } from "@/providers/radarr/form-state";
import type { ProviderFormResources } from "@/providers/types";
import { ArrDefaultsSection } from "./arr-defaults-section";

(
	globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
	if (root) await act(async () => root?.unmount());
	container?.remove();
	root = null;
	container = null;
});

const resources = {
	rootFolders: [{ path: "/movies" }],
	qualityProfiles: [{ id: 7, name: "HD" }],
	tags: [{ id: 3, label: "Library" }],
} as unknown as ProviderFormResources;

const savedDefaults: RadarrFormState = {
	freeformTags: ["Custom"],
	tags: [resources.tags[0]!.id],
};

const button = (name: string) =>
	[...container!.querySelectorAll("button")].find(
		(el) => el.textContent === name,
	)!;

async function mount(formResources?: ProviderFormResources, mutate = vi.fn()) {
	if (!container) {
		container = document.createElement("div");
		document.body.append(container);
	}
	root ??= createRoot(container);
	const saveOptions = {
		mutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useUpdatePublicOptions>;
	await act(async () =>
		root!.render(
			<ArrDefaultsSection
				provider="radarr"
				description="desc"
				savedDefaults={savedDefaults}
				formResources={formResources}
				isFetching={false}
				saveOptions={saveOptions}
				toUpdate={(defaults) => ({ type: "radarrDefaults", defaults })}
				renderFields={({ values, onChange, onTagsChange }) => (
					<>
						<input
							data-testid="field"
							value={values.minimumAvailability ?? ""}
							onChange={(event) =>
								onChange(
									"minimumAvailability",
									event.target.value as RadarrFormState["minimumAvailability"],
								)
							}
						/>
						<ProviderTagField
							availableTags={formResources?.tags ?? []}
							selectedTagIds={values.tags}
							selectedFreeformTags={values.freeformTags}
							onChange={onTagsChange}
						/>
					</>
				)}
			/>,
		),
	);
	return mutate;
}

it("keeps edits when resources arrive and cancels to the new defaults", async () => {
	const mutate = await mount();

	const input = container!.querySelector<HTMLInputElement>("input")!;
	const setValue = Object.getOwnPropertyDescriptor(
		HTMLInputElement.prototype,
		"value",
	)!.set!;
	await act(async () => {
		setValue.call(input, "released");
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
	expect(button("Cancel").disabled).toBe(false);

	await mount(resources, mutate);
	expect(button("Cancel").disabled).toBe(false);
	expect(mutate).not.toHaveBeenCalled();
	await act(async () => button("Save defaults").click());
	expect(mutate).toHaveBeenCalledWith({
		type: "radarrDefaults",
		defaults: {
			...savedDefaults,
			rootFolderPath: "/movies",
			qualityProfileId: 7,
			minimumAvailability: "released",
		},
	});

	await act(async () => button("Cancel").click());
	expect(input.value).toBe("");
	expect(button("Cancel").disabled).toBe(true);
	expect(button("Save defaults").disabled).toBe(false);
});

it("keeps saved tag IDs until their labels are available for removal", async () => {
	const mutate = await mount();
	const remove = (name: string) =>
		container!
			.querySelector<HTMLButtonElement>(`[aria-label="Remove ${name}"]`)!
			.click();
	await act(async () => remove("Custom"));
	await mount(resources, mutate);
	await act(async () => button("Save defaults").click());
	expect(mutate.mock.calls[0]![0].defaults.tags).toEqual([3]);
	await act(async () => remove("Library"));
	await act(async () => button("Save defaults").click());
	expect(mutate.mock.calls[1]![0].defaults).not.toHaveProperty("tags");
});

it("shows resource-derived defaults when resources arrive without saving them", async () => {
	const mutate = await mount();
	expect(button("Save defaults").disabled).toBe(true);

	await mount(resources, mutate);
	expect(button("Cancel").disabled).toBe(true);
	expect(button("Save defaults").disabled).toBe(false);
	expect(mutate).not.toHaveBeenCalled();
});
