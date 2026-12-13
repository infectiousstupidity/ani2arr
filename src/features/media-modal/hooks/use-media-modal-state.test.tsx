// @vitest-environment happy-dom
import { act, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { parseAniListId } from "@/anilist/types";
import type { MediaModalOpenState } from "../types";
import { useMediaModalState } from "./use-media-modal-state";

const input = {
	source: { source: "anilist", id: parseAniListId(1) },
	kind: "provider",
	provider: "sonarr",
	openSource: "content",
} satisfies MediaModalOpenState;

it.each(["no replacement", "different input", "same input", "same batch"])(
	"scopes a deferred action's close: %s",
	async (scenario) => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		const host = document.createElement("div");
		const root = createRoot(host);
		let modal!: ReturnType<typeof useMediaModalState>;
		function Harness() {
			modal = useMediaModalState();
			return modal.launch ? (
				<Fragment key={modal.launch.key}>
					<input />
				</Fragment>
			) : null;
		}
		const mountHarness = () => root.render(<Harness />);
		try {
			act(mountHarness);
			act(() => modal.open(input));
			const original = host.querySelector("input");
			const closeA = modal.launch!.close;
			const action = Promise.withResolvers<void>();
			const completed = action.promise.then(closeA);

			if (scenario === "same batch") {
				act(() => {
					closeA();
					modal.open(input);
				});
			} else if (scenario !== "no replacement") {
				act(closeA);
				expect(host.querySelector("input")).toBeNull();
				act(() =>
					modal.open(
						scenario === "different input"
							? { ...input, provider: "radarr" }
							: input,
					),
				);
			}

			await act(async () => {
				action.resolve();
				await completed;
			});
			const remaining = host.querySelector("input");
			if (scenario === "no replacement") {
				expect(remaining).toBeNull();
			} else {
				expect(remaining).not.toBeNull();
				expect(remaining).not.toBe(original);
			}
		} finally {
			act(() => root.unmount());
		}
	},
);
