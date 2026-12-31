import type { MediaActionState } from "@/features/media-action/state";

// The page can copy button selectors and edit labels, but not the extension's refs.
export interface CardStatus {
	provider: string;
	state: MediaActionState;
	quickAdd: boolean;
}
export type CardRole =
	| "menu"
	| "advanced"
	| "external"
	| "fix"
	| "seerr"
	| "select"
	| "hide"
	| "restore"
	| "configure";
export type CardControls = ReadonlyMap<HTMLElement, CardStatus | CardRole>;
export const cardControls = new Map<HTMLElement, CardStatus | CardRole>();

export function registerCardControl(
	element: HTMLElement | null,
	status: CardStatus | CardRole,
) {
	if (!element) return;
	cardControls.set(element, status);
	return () => {
		cardControls.delete(element);
	};
}
