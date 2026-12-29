/** Radarr edit workflow for full-resource movie updates. */

import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import { editConflict, editedValue, prepareArrEdit } from "../arr-edit";
import {
	resolveRadarrEditPath,
	shouldMoveProviderFiles,
} from "../provider-media-paths";
import { resolveProviderTagIds } from "../provider-tags";
import type { TmdbId } from "../schemas";
import type { ProviderCredentials, ProviderWriteGuard } from "../types";
import type { RadarrClient } from "./client";
import type { RadarrFormState } from "./form-state";
import type { RadarrMovie } from "./types";

type UpdateRadarrMovieInput = {
	tmdbId: TmdbId;
	form: RadarrFormState;
	baseline: RadarrFormState & Pick<RadarrMovie, "id" | "path">;
	beforeSend?: ProviderWriteGuard;
	credentials: ProviderCredentials;
};

type UpdateRadarrMovieDeps = {
	client: RadarrClient;
};

export async function updateRadarrMovie(
	input: UpdateRadarrMovieInput,
	deps: UpdateRadarrMovieDeps,
): Promise<RadarrMovie> {
	const { tmdbId, credentials, form, baseline, beforeSend } = input;
	const { client } = deps;

	if (!Number.isFinite(tmdbId)) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing or invalid TMDB ID for update.",
			"Unable to update this movie because its TMDB ID is unknown.",
		);
	}

	if (!Number.isSafeInteger(baseline.id) || baseline.id <= 0) editConflict();
	const baseMovie = await client.getMovieById(baseline.id, credentials);

	if (baseMovie.tmdbId !== tmdbId) editConflict();
	const changes = prepareArrEdit(baseMovie, baseline, form);
	const minimumAvailability = editedValue(
		baseMovie.minimumAvailability,
		baseline.minimumAvailability,
		form.minimumAvailability,
	);
	const path = resolveRadarrEditPath(baseMovie, changes.rootFolderPath);
	if (path === null) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Radarr movie folder for update.",
			"Unable to update this movie because its current folder path is unknown.",
		);
	}

	const tags = await resolveProviderTagIds({
		provider: "radarr",
		client,
		credentials,
		existingIds: changes.tags,
		freeformLabels: form.freeformTags,
		beforeSend,
	});

	return client.updateMovie(
		baseMovie.id,
		{
			...baseMovie,
			...changes,
			path,
			tags,
			...(minimumAvailability === undefined ? {} : { minimumAvailability }),
		},
		credentials,
		{
			moveFiles: shouldMoveProviderFiles(baseMovie.path, path),
			...(beforeSend && { beforeSend }),
		},
	);
}
