import { ErrorCode } from "@/shared/errors/error.types";
import { createError } from "@/shared/errors/error-utils";
import type { RadarrFormState } from "./radarr/form-state";
import type { RadarrMovie } from "./radarr/types";
import type { SonarrFormState } from "./sonarr/form-state";
import type { SonarrSeries } from "./sonarr/types";

export function editConflict(): never {
	throw createError(
		ErrorCode.VALIDATION_ERROR,
		"The provider item changed during editing.",
		"This item changed since you opened it. Reopen it to review the latest settings.",
	);
}

// Untouched fields belong to the latest provider response, even on a full PUT.
export function editedValue<T>(
	current: T,
	baseline: NoInfer<T> | undefined,
	draft: NoInfer<T> | undefined,
): T {
	if (draft === undefined || draft === baseline) return current;
	if (current !== baseline && current !== draft) editConflict();
	return draft;
}

function sameTags(a: number[], b: number[]): boolean {
	const left = new Set(a);
	const right = new Set(b);
	return left.size === right.size && a.every((id) => right.has(id));
}

type EditForm = SonarrFormState | RadarrFormState;

export function prepareArrEdit(
	current: SonarrSeries | RadarrMovie,
	baseline: EditForm & { id: number; path: string },
	form: EditForm,
) {
	if (current.id !== baseline.id) editConflict();
	const qualityProfileId = editedValue(
		current.qualityProfileId,
		baseline.qualityProfileId,
		form.qualityProfileId,
	);
	const rootFolderPath = editedValue(
		current.rootFolderPath,
		baseline.rootFolderPath,
		form.rootFolderPath,
	);
	if (
		rootFolderPath !== current.rootFolderPath &&
		current.path !== baseline.path
	)
		editConflict();
	if (!rootFolderPath.trim() || !Number.isFinite(qualityProfileId)) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing folder or quality profile.",
			"Select a root folder and quality profile before saving.",
		);
	}

	const originalTags = baseline.tags ?? [];
	const tagsChanged =
		form.freeformTags.length > 0 ||
		(form.tags !== undefined && !sameTags(form.tags, originalTags));
	if (tagsChanged && !sameTags(current.tags, originalTags)) editConflict();

	return {
		qualityProfileId,
		rootFolderPath,
		monitored: editedValue(
			current.monitored,
			baseline.monitored,
			form.monitored,
		),
		tags: tagsChanged ? (form.tags ?? current.tags) : current.tags,
	};
}
