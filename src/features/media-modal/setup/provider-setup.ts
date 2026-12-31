import { isArrAddReady } from "@/features/media-action/use-media-action";
import type { SourceIdentity } from "@/mapping/source-identity";
import { normalizePathForCompare } from "@/providers/provider-media-paths";
import type { RadarrFormState } from "@/providers/radarr/form-state";
import type { SonarrFormState } from "@/providers/sonarr/form-state";
import type { ProviderFormResources } from "@/providers/types";
import type { AddSonarrInput, AddRadarrInput } from "@/rpc/types";
import { ErrorCode } from "@/shared/errors/error.types";
import { normalizeError } from "@/shared/errors/error-utils";

export type ProviderSetupProps = {
	formId: string;
	connectionRevision: string | undefined;
	formResourcesFailed: boolean;
	source: SourceIdentity;
	hasTitle: boolean;
	isConfigured: boolean;
	formResources: ProviderFormResources | null;
	portalContainer: HTMLElement | ShadowRoot | null;
	targetLoading: boolean;
	verificationFailed: boolean;
	verificationSettled: boolean;
	onClose: () => void;
};

export type ProviderSetupForm = {
	content: React.JSX.Element;
	isDirty: boolean;
	footerState: {
		formId: string;
		canSubmit: boolean;
		isSubmitting: boolean;
		submitLabel: string;
		actionError: string | null;
	};
};

export function isSetupBlocked(props: ProviderSetupProps): boolean {
	return (
		!props.isConfigured ||
		!props.connectionRevision ||
		!props.hasTitle ||
		!props.verificationSettled ||
		props.verificationFailed ||
		props.formResourcesFailed ||
		!props.formResources
	);
}

// Stored defaults can reference choices the provider no longer offers.
export function hasAddChoices(
	form: SonarrFormState | RadarrFormState,
	resources: ProviderFormResources | null,
): boolean {
	if (!resources || !isArrAddReady(form)) return false;
	const root = normalizePathForCompare(form.rootFolderPath);
	return (
		resources.qualityProfiles.some(({ id }) => id === form.qualityProfileId) &&
		resources.rootFolders.some(
			({ path }) => normalizePathForCompare(path) === root,
		)
	);
}

export function getSetupError(
	{
		error,
		variables,
	}: { error: unknown; variables: AddSonarrInput | AddRadarrInput | undefined },
	connectionRevision: string | undefined,
	providerId: number | undefined,
): string | null {
	if (
		!error ||
		!variables ||
		variables.connectionRevision !== connectionRevision
	)
		return null;
	const previousId =
		"tvdbId" in variables ? variables.tvdbId : variables.tmdbId;
	if (previousId !== providerId) return null;
	const { code, details, userMessage } = normalizeError(error);
	if (
		details?.partialSuccess !== true &&
		(code === ErrorCode.NETWORK_ERROR || code === ErrorCode.UNKNOWN_ERROR)
	) {
		return "The save could not be confirmed. Check the library before trying again.";
	}
	return userMessage;
}
