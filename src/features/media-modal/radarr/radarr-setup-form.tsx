/** Radarr setup form for media modal add and edit flows. */
// Mirrors sonarr/sonarr-setup-form.tsx; keep shared draft, submit and footer lifecycle changes in sync.
// src/features/media-modal/radarr/radarr-setup-form.tsx

import { useState, type SubmitEvent } from "react";
import {
	getSetupError,
	hasAddChoices,
	isSetupBlocked,
	type ProviderSetupFooterState,
	type ProviderSetupProps,
} from "../setup/provider-setup";
import type { ProviderFormResources } from "@/providers/types";
import { normalizeRadarrFormState } from "@/providers/radarr/form-state";
import type { RadarrFormState } from "@/providers/radarr/form-state";
import { useAddMovie, useUpdateMovie } from "@/queries/radarr";
import { BaseProviderSetupPanel } from "../setup/provider-setup-panel";
import type { ProviderRootFolderPathPreview } from "../setup/provider-root-folder-select";
import { RadarrAddOptionsFields } from "./radarr-add-options-fields";
import { RadarrEditOptionsFields } from "./radarr-edit-options-fields";
import {
	buildAddPathPreview,
	buildRadarrEditPathPreview,
} from "../setup/provider-path-preview";
import {
	isRadarrSetupDraftDirty,
	getRadarrSetupStatusNotice,
	type RadarrSetupTarget,
} from "./radarr-setup-values";

type RadarrDraftState = {
	targetKey: string | null;
	baselinePath: string;
	baselineValues: RadarrFormState;
	values: RadarrFormState;
};

type RadarrSetupFormResult = {
	content: React.JSX.Element;
	footerState: ProviderSetupFooterState;
};

type RadarrSetupFieldsInput = {
	targetLoading: boolean;
	target: RadarrSetupTarget | null;
	formResources: ProviderFormResources | null;
	pathPreview: ProviderRootFolderPathPreview | null;
	currentDraft: RadarrFormState;
	setupMutationsBlocked: boolean;
	portalContainer: HTMLElement | ShadowRoot | null;
	onFieldChange: <K extends keyof RadarrFormState>(
		field: K,
		value: RadarrFormState[K],
	) => void;
};

function getHeaderDescription(mode: "add" | "edit"): string {
	return mode === "edit"
		? "Update the folder and quality settings for this Radarr item."
		: "Choose the root folder and add options for this movie.";
}

function getInitialValues(target: RadarrSetupTarget | null): RadarrFormState {
	return normalizeRadarrFormState(target?.initialFormValues);
}

function getPathPreview(
	target: RadarrSetupTarget | null,
	draft: RadarrDraftState,
): ProviderRootFolderPathPreview | null {
	if (target === null) return null;
	const selectedRootFolderPath = draft.values.rootFolderPath ?? null;
	if (target.mode === "edit") {
		return buildRadarrEditPathPreview({
			selectedRootFolderPath:
				selectedRootFolderPath === draft.baselineValues.rootFolderPath
					? null
					: selectedRootFolderPath,
			existingMedia: target.movie,
		});
	}

	return buildAddPathPreview({
		selectedRootFolderPath,
		providerFolderName: target.providerFolderName,
	});
}

function renderRadarrSetupFields(
	input: RadarrSetupFieldsInput,
): React.JSX.Element | null {
	const {
		targetLoading,
		target,
		formResources,
		pathPreview,
		currentDraft,
		setupMutationsBlocked,
		portalContainer,
		onFieldChange,
	} = input;

	if (targetLoading) {
		return (
			<div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-sm text-text-secondary">
				<p>Loading Radarr target...</p>
			</div>
		);
	}

	if (!target || !formResources || !pathPreview) return null;

	if (target.mode === "edit") {
		return (
			<RadarrEditOptionsFields
				values={currentDraft}
				onChange={onFieldChange}
				disabled={setupMutationsBlocked}
				portalContainer={portalContainer}
				formResources={formResources}
				pathPreview={pathPreview}
			/>
		);
	}

	return (
		<RadarrAddOptionsFields
			values={currentDraft}
			onChange={onFieldChange}
			disabled={setupMutationsBlocked}
			portalContainer={portalContainer}
			formResources={formResources}
			pathPreview={pathPreview}
		/>
	);
}

export function useRadarrSetupForm(
	props: ProviderSetupProps & { target: RadarrSetupTarget | null },
): RadarrSetupFormResult {
	const {
		formId,
		connectionRevision,
		formResourcesFailed,
		source,
		target,
		providerPayloadTitle,
		fallbackLookupTitle,
		resolvedMetadata,
		isConfigured,
		formResources,
		portalContainer,
		targetLoading,
		verificationFailed,
		onClose,
	} = props;
	const addMovie = useAddMovie();
	const updateMovie = useUpdateMovie();
	const targetKey = target
		? `${connectionRevision}:${target.key}:${target.tmdbId}`
		: null;
	const initialValues = getInitialValues(target);
	const initialDraft = {
		targetKey,
		baselinePath: target?.mode === "edit" ? target.movie.path : "",
		baselineValues: initialValues,
		values: initialValues,
	} satisfies RadarrDraftState;
	const [draftState, setDraftState] = useState<RadarrDraftState | null>(null);
	const activeDraft =
		draftState?.targetKey === targetKey ? draftState : initialDraft;
	const currentDraft = activeDraft.values;
	const isDirty = isRadarrSetupDraftDirty({
		baselineValues: activeDraft.baselineValues,
		values: currentDraft,
	});
	const mode = target?.mode ?? "add";
	const pathPreview = getPathPreview(target, activeDraft);
	const isSubmitting = addMovie.isPending || updateMovie.isPending;
	const setupMutationsBlocked = isSubmitting || isSetupBlocked(props);
	const canSubmit =
		target !== null &&
		!setupMutationsBlocked &&
		(mode === "add" ? hasAddChoices(currentDraft, formResources) : isDirty);
	const mutation = mode === "edit" ? updateMovie : addMovie;

	const footerState = {
		canSubmit,
		isBusy: isSubmitting,
		isDirty,
		isSubmitting,
		submitLabel: mode === "edit" ? "Save changes" : "Add movie",
		actionError: getSetupError(mutation.error),
	} satisfies ProviderSetupFooterState;

	const onFieldChange = <K extends keyof RadarrFormState>(
		field: K,
		value: RadarrFormState[K],
	): void => {
		setDraftState((state) => {
			const draft = state?.targetKey === targetKey ? state : initialDraft;

			return {
				...draft,
				values: { ...draft.values, [field]: value },
			};
		});
	};
	const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
		event.preventDefault();
		if (!event.isTrusted) return;

		if (
			!canSubmit ||
			target === null ||
			!connectionRevision ||
			providerPayloadTitle === undefined
		) {
			return;
		}

		const payload = {
			source,
			connectionRevision,
			tmdbId: target.tmdbId,
			title: providerPayloadTitle,
			form: currentDraft,
			...(fallbackLookupTitle === undefined
				? {}
				: { primaryTitleHint: fallbackLookupTitle }),
			...(resolvedMetadata === null ? {} : { metadata: resolvedMetadata }),
		};

		if (target.mode === "edit") {
			updateMovie.mutate(
				{
					...payload,
					baseline: {
						...activeDraft.baselineValues,
						id: target.movie.id,
						path: activeDraft.baselinePath,
					},
				},
				{ onSuccess: onClose },
			);
		} else {
			addMovie.mutate(payload, { onSuccess: onClose });
		}
	};
	const statusNotice = getRadarrSetupStatusNotice({
		verificationFailed,
	});
	const setupFields = renderRadarrSetupFields({
		targetLoading,
		target,
		formResources,
		pathPreview,
		currentDraft,
		setupMutationsBlocked,
		portalContainer,
		onFieldChange,
	});
	const panel = (
		<BaseProviderSetupPanel
			providerName="Radarr"
			isConfigured={isConfigured}
			hasFormResources={targetLoading || !!formResources}
			formResourcesFailed={formResourcesFailed}
			statusNotice={statusNotice}
			headerDescription={getHeaderDescription(mode)}
		>
			{setupFields}
		</BaseProviderSetupPanel>
	);

	if (!pathPreview) {
		return { content: panel, footerState };
	}

	return {
		content: (
			<form
				id={formId}
				onSubmit={handleSubmit}
				className="min-w-0 md:h-full md:min-h-0"
			>
				{panel}
			</form>
		),
		footerState,
	};
}
