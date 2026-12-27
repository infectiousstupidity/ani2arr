import { useLayoutEffect } from "react";

// Browsers also match :focus-visible on pointer-focused text fields. Only
// opt in after Tab navigation, including when tabbing in from the host page.
export function useKeyboardFocus(container: HTMLElement | null): void {
	useLayoutEffect(() => {
		const root = container?.getRootNode();
		if (!(root instanceof ShadowRoot) || !(root.host instanceof HTMLElement))
			return;
		const host = root.host;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Tab") host.dataset.a2aKeyboard = "";
		};
		const clear = () => {
			delete host.dataset.a2aKeyboard;
		};
		globalThis.addEventListener("keydown", onKeyDown, true);
		globalThis.addEventListener("pointerdown", clear, true);
		return () => {
			globalThis.removeEventListener("keydown", onKeyDown, true);
			globalThis.removeEventListener("pointerdown", clear, true);
			clear();
		};
	}, [container]);
}
