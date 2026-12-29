/** Shared media-action hook for provider-neutral action state, URLs, and commands. */
// src/features/media-action/use-media-action.ts

import type { AniListMediaHint } from "@/anilist/types";
import type { SourceIdentity } from "@/mapping/source-identity";
import type { MappingResult } from "@/mapping/types";
import type { Provider } from "@/providers/types";
import { getProviderOpenTarget } from "@/providers/provider-links";
import { openProviderPage } from "@/rpc/provider-page";
import type { StatusInput } from "@/rpc/types";
import { getMediaActionStatus, type MediaActionStatus } from "./state";

export type MediaActionInputBase<TForm> = {
	source: SourceIdentity;
	displayTitle: string;
	providerTitle: string | null;
	metadata: AniListMediaHint | null;
	isConfigured: boolean;
	defaultForm: TForm | null;
	enabled: boolean;
	statusBlocked?: boolean;
	forceVerify?: boolean;
	forceMappingRetry?: boolean;
	onConfigure(): void;
	onOpenMapping(): void;
	onOpenSetup(): void;
};

export interface MediaAction {
	status: MediaActionStatus;
	openProvider: (() => void) | null;
	runPrimaryAction(): void;
}

interface MediaActionStatusOptions {
	enabled: boolean;
	force_verify?: boolean;
	force_mapping_retry?: boolean;
}

interface MediaActionStatusData {
	connectionRevision?: string;
	mapping: MappingResult;
	isInLibrary: boolean | null;
}

interface MediaActionStatusQuery {
	isPlaceholderData: boolean;
	fetchStatus: "fetching" | "paused" | "idle";
	data: MediaActionStatusData | undefined;
	isError: boolean;
	refetch(options: { throwOnError: false }): Promise<unknown>;
}

interface MediaActionMutationState {
	isIdle: boolean;
	isPending: boolean;
	isError: boolean;
}

type UseMediaActionInput<TForm> = MediaActionInputBase<TForm> & {
	provider: Provider;
	statusQuery: MediaActionStatusQuery;
	addMutation: MediaActionMutationState;
	hasProviderId: boolean;
	providerRouteSlug: string | null;
	runQuickAdd(): void;
};

type ArrDefaults = {
	qualityProfileId?: number | undefined;
	rootFolderPath?: string | undefined;
};

export function isArrAddReady(form: ArrDefaults | null): boolean {
	return Boolean(form?.qualityProfileId && form.rootFolderPath?.trim());
}

function shouldEnableStatus(input: MediaActionInputBase<unknown>): boolean {
	return input.enabled && input.isConfigured && input.statusBlocked !== true;
}

export function buildMediaActionStatusQuery(
	input: MediaActionInputBase<unknown>,
): {
	payload: Pick<StatusInput, "source" | "metadata" | "title">;
	options: MediaActionStatusOptions;
} {
	const payload: Pick<StatusInput, "source" | "metadata" | "title"> = {
		source: input.source,
		metadata: input.metadata,
	};
	if (input.providerTitle !== null) {
		payload.title = input.providerTitle;
	}

	const options: MediaActionStatusOptions = {
		enabled: shouldEnableStatus(input),
	};
	if (input.forceVerify !== undefined) {
		options.force_verify = input.forceVerify;
	}
	if (input.forceMappingRetry !== undefined) {
		options.force_mapping_retry = input.forceMappingRetry;
	}

	return { payload, options };
}

export function quickAddArrMedia<TForm>(
	input: MediaActionInputBase<TForm>,
	add: (details: {
		source: SourceIdentity;
		title: string;
		primaryTitleHint: string;
		metadata: AniListMediaHint | null;
		form: TForm;
	}) => void,
): void {
	if (input.providerTitle === null || input.defaultForm === null) return;
	add({
		source: input.source,
		title: input.providerTitle,
		primaryTitleHint: input.providerTitle,
		metadata: input.metadata,
		form: { ...input.defaultForm },
	});
}

export function useMediaAction<TForm extends ArrDefaults>(
	input: UseMediaActionInput<TForm>,
): MediaAction {
	const mapping = input.statusQuery.data?.mapping;
	const status = getMediaActionStatus({
		isConfigured: input.isConfigured,
		isChecking:
			input.statusBlocked === true ||
			input.statusQuery.fetchStatus !== "idle" ||
			input.statusQuery.isPlaceholderData,
		isAdding: input.addMutation.isPending,
		hasAddError: input.addMutation.isError,
		hasStatusError: input.statusQuery.isError,
		mapping,
		isInLibrary: input.statusQuery.data?.isInLibrary ?? null,
		hasProviderId: input.hasProviderId,
		canQuickAdd:
			input.addMutation.isIdle &&
			input.providerTitle !== null &&
			isArrAddReady(input.defaultForm) &&
			input.statusQuery.data?.connectionRevision !== undefined,
	});
	const searchTerm =
		mapping?.kind === "mapped"
			? (mapping.matchedTitle ?? input.displayTitle)
			: input.displayTitle;
	const providerOpenTarget =
		status.state === "unconfigured"
			? null
			: getProviderOpenTarget({
					isInLibrary:
						status.state === "in-library" && input.providerRouteSlug !== null,
					providerRouteSlug: input.providerRouteSlug,
					searchTerm,
				});

	return {
		status,
		openProvider: providerOpenTarget
			? () =>
					openProviderPage({
						provider: input.provider,
						target: providerOpenTarget,
					})
			: null,
		runPrimaryAction: () => {
			switch (status.action) {
				case "configure": {
					input.onConfigure();
					return;
				}
				case "open-mapping": {
					input.onOpenMapping();
					return;
				}
				case "open-setup": {
					input.onOpenSetup();
					return;
				}
				case "retry-status": {
					void input.statusQuery
						.refetch({ throwOnError: false })
						.catch(() => {});
					return;
				}
				case "quick-add": {
					input.runQuickAdd();
					return;
				}
				case "none": {
					return;
				}
			}
		},
	};
}
