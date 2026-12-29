/** Sonarr setup form for media modal add and edit flows. */
// Mirrors radarr/radarr-setup-form.tsx; keep shared draft, submit and footer lifecycle changes in sync.
// src/features/media-modal/sonarr/sonarr-setup-form.tsx

import { useState, type SubmitEvent } from "react";
import {
	getSetupError,
	hasAddChoices,
	isSetupBlocked,
	type ProviderSetupFooterState,
	type ProviderSetupProps,
} from "../setup/provider-setup";
import type { ProviderFormResources } from "@/providers/types";
import {
	normalizeSonarrFormState,
	type SonarrFormState,
} from "@/providers/sonarr/form-state";
import type { SonarrEditMonitoringAction } from "@/providers/sonarr/schemas";
import { useAddSeries, useUpdateSeries } from "@/queries/sonarr";
import {
	buildAddPathPreview,
	buildEditPathPreview,
} from "../setup/provider-path-preview";
import { BaseProviderSetupPanel } from "../setup/provider-setup-panel";
import type { ProviderRootFolderPathPreview } from "../setup/provider-root-folder-select";
import { SonarrAddOptionsFields } from "./sonarr-add-options-fields";
import { SonarrEditOptionsFields } from "./sonarr-edit-options-fields";
import {
	isSonarrSetupDraftDirty,
	getSonarrSetupStatusNotice,
	type SonarrSetupTarget,
} from "./sonarr-setup-values";

type SonarrDraftState = {
	targetKey: string | null;
	baselinePath: string;
	baselineValues: SonarrFormState;
	values: SonarrFormState;
	baselineMonitoringAction: SonarrEditMonitoringAction;
	monitoringAction: SonarrEditMonitoringAction;
};

type SonarrSetupFormResult = {
	content: React.JSX.Element;
	footerState: ProviderSetupFooterState;
};

type SonarrSetupFieldsInput = {
	targetLoading: boolean;
	target: SonarrSetupTarget | null;
	formResources: ProviderFormResources | null;
	pathPreview: ProviderRootFolderPathPreview | null;
	currentDraft: SonarrFormState;
	monitoringAction: SonarrEditMonitoringAction;
	setupMutationsBlocked: boolean;
	portalContainer: HTMLElement | ShadowRoot | null;
	onFieldChange: <K extends keyof SonarrFormState>(
		field: K,
		value: SonarrFormState[K],
	) => void;
	onMonitoringActionChange(value: SonarrEditMonitoringAction): void;
};

function getHeaderDescription(mode: "add" | "edit"): string {
	return mode === "edit"
		? "Update the folder and whole-series settings, then optionally apply a one-time episode monitoring action."
		: "Choose the root folder and monitoring settings for this series.";
}

function getInitialValues(target: SonarrSetupTarget | null): SonarrFormState {
	return normalizeSonarrFormState(target?.initialFormValues);
}

function getPathPreview(
	target: SonarrSetupTarget | null,
	draft: SonarrDraftState,
): ProviderRootFolderPathPreview | null {
	if (target === null) return null;
	const selectedRootFolderPath = draft.values.rootFolderPath ?? null;
	if (target.mode === "edit") {
		return buildEditPathPreview({
			selectedRootFolderPath:
				selectedRootFolderPath === draft.baselineValues.rootFolderPath
					? null
					: selectedRootFolderPath,
			existingMedia: target.series,
		});
	}

	return buildAddPathPreview({
		selectedRootFolderPath,
		providerFolderName: target.providerFolderName,
	});
}

function renderSonarrSetupFields(
	input: SonarrSetupFieldsInput,
): React.JSX.Element | null {
	const {
		targetLoading,
		target,
		formResources,
		pathPreview,
		currentDraft,
		monitoringAction,
		setupMutationsBlocked,
		portalContainer,
		onFieldChange,
		onMonitoringActionChange,
	} = input;

	if (targetLoading) {
		return (
			<div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-sm text-text-secondary">
				<p>Loading Sonarr target...</p>
			</div>
		);
	}

	if (!target || !formResources || !pathPreview) return null;

	if (target.mode === "edit") {
		return (
			<SonarrEditOptionsFields
				values={currentDraft}
				monitoringAction={monitoringAction}
				onChange={onFieldChange}
				onMonitoringActionChange={onMonitoringActionChange}
				disabled={setupMutationsBlocked}
				portalContainer={portalContainer}
				formResources={formResources}
				pathPreview={pathPreview}
			/>
		);
	}

	return (
		<SonarrAddOptionsFields
			values={currentDraft}
			onChange={onFieldChange}
			disabled={setupMutationsBlocked}
			portalContainer={portalContainer}
			formResources={formResources}
			pathPreview={pathPreview}
		/>
	);
}

export function useSonarrSetupForm(
	props: ProviderSetupProps & { target: SonarrSetupTarget | null },
): SonarrSetupFormResult {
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
	const addSeries = useAddSeries();
	const updateSeries = useUpdateSeries();
	const targetKey = target
		? `${connectionRevision}:${target.key}:${target.tvdbId}`
		: null;
	const initialValues = getInitialValues(target);
	const initialMonitoringAction = target?.initialMonitoringAction ?? "noChange";
	const initialDraft = {
		targetKey,
		baselinePath: target?.mode === "edit" ? target.series.path : "",
		baselineValues: initialValues,
		values: initialValues,
		baselineMonitoringAction: initialMonitoringAction,
		monitoringAction: initialMonitoringAction,
	} satisfies SonarrDraftState;
	const [draftState, setDraftState] = useState<SonarrDraftState | null>(null);
	const activeDraft =
		draftState?.targetKey === targetKey ? draftState : initialDraft;
	const currentDraft = activeDraft.values;
	const monitoringAction = activeDraft.monitoringAction;
	const isDirty = isSonarrSetupDraftDirty({
		baselineValues: activeDraft.baselineValues,
		values: currentDraft,
		baselineMonitoringAction: activeDraft.baselineMonitoringAction,
		monitoringAction,
	});
	const mode = target?.mode ?? "add";
	const pathPreview = getPathPreview(target, activeDraft);
	const isSubmitting = addSeries.isPending || updateSeries.isPending;
	const setupMutationsBlocked = isSubmitting || isSetupBlocked(props);
	const canSubmit =
		target !== null &&
		!setupMutationsBlocked &&
		(mode === "add" ? hasAddChoices(currentDraft, formResources) : isDirty);
	const mutation = mode === "edit" ? updateSeries : addSeries;

	const footerState = {
		canSubmit,
		isBusy: isSubmitting,
		isDirty,
		isSubmitting,
		submitLabel: mode === "edit" ? "Save changes" : "Add series",
		actionError: getSetupError(mutation.error),
	} satisfies ProviderSetupFooterState;

	const onFieldChange = <K extends keyof SonarrFormState>(
		field: K,
		value: SonarrFormState[K],
	): void => {
		setDraftState((state) => {
			const draft = state?.targetKey === targetKey ? state : initialDraft;

			return {
				...draft,
				values: { ...draft.values, [field]: value },
			};
		});
	};
	const onMonitoringActionChange = (
		value: SonarrEditMonitoringAction,
	): void => {
		setDraftState((state) => {
			const draft = state?.targetKey === targetKey ? state : initialDraft;

			return {
				...draft,
				monitoringAction: value,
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
			tvdbId: target.tvdbId,
			title: providerPayloadTitle,
			form: currentDraft,
			...(fallbackLookupTitle === undefined
				? {}
				: { primaryTitleHint: fallbackLookupTitle }),
			...(resolvedMetadata === null ? {} : { metadata: resolvedMetadata }),
		};

		if (target.mode === "edit") {
			updateSeries.mutate(
				{
					...payload,
					baseline: {
						...activeDraft.baselineValues,
						id: target.series.id,
						path: activeDraft.baselinePath,
					},
					monitoringAction,
				},
				{ onSuccess: onClose },
			);
		} else {
			addSeries.mutate(payload, { onSuccess: onClose });
		}
	};
	const statusNotice = getSonarrSetupStatusNotice({
		verificationFailed,
	});
	const setupFields = renderSonarrSetupFields({
		targetLoading,
		target,
		formResources,
		pathPreview,
		currentDraft,
		monitoringAction,
		setupMutationsBlocked,
		portalContainer,
		onFieldChange,
		onMonitoringActionChange,
	});
	const panel = (
		<BaseProviderSetupPanel
			providerName="Sonarr"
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
