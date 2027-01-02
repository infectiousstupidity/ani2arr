/** Shared media-action state derivation for AniList browse and anime-page surfaces. */
// src/features/media-action/state.ts

import type { MappingResult } from "@/mapping/types";

export type MediaActionState =
	| "unconfigured"
	| "checking"
	| "adding"
	| "error"
	| "unmapped"
	| "unknown"
	| "in-library"
	| "can-add";

type MediaActionCommand =
	| "configure"
	| "quick-add"
	| "open-mapping"
	| "open-setup"
	| "retry-status"
	| "none";

export interface MediaActionStatus {
	state: MediaActionState;
	action: MediaActionCommand;
	errorSource: "status" | "add" | null;
	hasMapping: boolean;
	disabled: boolean;
}

export function getMediaActionStatus(input: {
	isConfigured: boolean;
	isChecking: boolean;
	isAdding: boolean;
	hasAddError: boolean;
	hasStatusError: boolean;
	mapping: MappingResult | null | undefined;
	isInLibrary: boolean | null;
	hasProviderId: boolean;
	canQuickAdd: boolean;
}): MediaActionStatus {
	const hasMapping = input.hasProviderId || input.isInLibrary === true;

	if (input.isChecking) {
		return {
			state: "checking",
			action: "none",
			errorSource: null,
			hasMapping,
			disabled: true,
		};
	}

	if (!input.isConfigured) {
		return {
			state: "unconfigured",
			action: "configure",
			errorSource: null,
			hasMapping: false,
			disabled: false,
		};
	}

	if (input.isAdding) {
		return {
			state: "adding",
			action: "none",
			errorSource: null,
			hasMapping,
			disabled: true,
		};
	}

	if (
		input.hasStatusError ||
		(input.mapping?.kind === "mapped" &&
			input.hasProviderId &&
			input.isInLibrary === null)
	) {
		return {
			state: "error",
			action: "retry-status",
			errorSource: "status",
			hasMapping,
			disabled: false,
		};
	}

	if (input.isInLibrary === true) {
		return {
			state: "in-library",
			action: "open-setup",
			errorSource: null,
			hasMapping,
			disabled: false,
		};
	}

	if (input.mapping?.kind === "unmapped") {
		return {
			state: "unmapped",
			action: "open-mapping",
			errorSource: null,
			hasMapping,
			disabled: false,
		};
	}

	if (input.mapping?.kind !== "mapped" || !input.hasProviderId) {
		return {
			state: "unknown",
			action: "open-mapping",
			errorSource: null,
			hasMapping,
			disabled: false,
		};
	}

	// A lost reply may mean the add succeeded. Setup checks the server first.
	if (input.hasAddError) {
		return {
			state: "error",
			action: "open-setup",
			errorSource: "add",
			hasMapping,
			disabled: false,
		};
	}

	return {
		state: "can-add",
		action: input.canQuickAdd ? "quick-add" : "open-setup",
		errorSource: null,
		hasMapping,
		disabled: false,
	};
}
