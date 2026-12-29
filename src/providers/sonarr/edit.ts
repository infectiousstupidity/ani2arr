/** Sonarr edit workflow for full-resource update saves and monitoring actions. */

import { createError, normalizeError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import { editConflict, editedValue, prepareArrEdit } from "../arr-edit";
import {
	joinRootAndFolder,
	shouldMoveProviderFiles,
} from "../provider-media-paths";
import { resolveProviderTagIds } from "../provider-tags";
import type { SonarrSeriesId, TvdbId } from "../schemas";
import type { ProviderCredentials, ProviderWriteGuard } from "../types";
import type { SonarrClient } from "./client";
import type { SonarrFormState } from "./form-state";
import type { SonarrEditMonitoringAction } from "./schemas";
import type { SonarrSeries } from "./types";

type UpdateSonarrSeriesInput = {
	tvdbId: TvdbId;
	title: string;
	form: SonarrFormState;
	monitoringAction?: SonarrEditMonitoringAction;
	baseline: SonarrFormState & Pick<SonarrSeries, "id" | "path">;
	beforeSend?: ProviderWriteGuard;
	credentials: ProviderCredentials;
};

type UpdateSonarrSeriesDeps = {
	client: SonarrClient;
};

export async function updateSonarrSeries(
	input: UpdateSonarrSeriesInput,
	deps: UpdateSonarrSeriesDeps,
): Promise<SonarrSeries> {
	const { tvdbId, credentials, form, baseline, beforeSend } = input;
	const { client } = deps;

	if (!Number.isFinite(tvdbId)) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing or invalid TVDB ID for update.",
			"Unable to update this series because its TVDB ID is unknown.",
		);
	}

	if (!Number.isSafeInteger(baseline.id) || baseline.id <= 0) editConflict();
	const baseSeries = await client.getSeriesById(baseline.id, credentials);

	if (baseSeries.tvdbId !== tvdbId) editConflict();
	const changes = prepareArrEdit(baseSeries, baseline, form);
	const seasonFolder = editedValue(
		baseSeries.seasonFolder,
		baseline.seasonFolder,
		form.seasonFolder,
	);
	const seriesType = editedValue(
		baseSeries.seriesType,
		baseline.seriesType,
		form.seriesType,
	);
	const monitorNewItems = editedValue(
		baseSeries.monitorNewItems,
		baseline.monitorNewItems,
		form.monitorNewItems,
	);
	const rootFolderChanged = shouldMoveProviderFiles(
		baseSeries.rootFolderPath,
		changes.rootFolderPath,
	);
	const path = rootFolderChanged
		? await resolveMovedSeriesPath({
				client,
				credentials,
				rootFolderPath: changes.rootFolderPath,
				seriesId: baseSeries.id,
			})
		: baseSeries.path;
	const tags = await resolveProviderTagIds({
		provider: "sonarr",
		client,
		credentials,
		existingIds: changes.tags,
		freeformLabels: form.freeformTags,
		beforeSend,
	});

	const updated = await client.updateSeries(
		baseSeries.id,
		{
			...baseSeries,
			...changes,
			path,
			tags,
			seasonFolder,
			seriesType,
			monitorNewItems,
		},
		credentials,
		{
			moveFiles: shouldMoveProviderFiles(baseSeries.path, path),
			...(beforeSend && { beforeSend }),
		},
	);

	if (
		input.monitoringAction === undefined ||
		input.monitoringAction === "noChange"
	) {
		return updated;
	}

	try {
		await client.setSeriesMonitorMode(
			baseSeries.id,
			input.monitoringAction,
			credentials,
			beforeSend ? { beforeSend } : {},
		);
	} catch (error) {
		const normalized = normalizeError(error);
		throw createError(
			normalized.code,
			`Updated Sonarr series ${baseSeries.id}, but applying monitoring action '${input.monitoringAction}' failed: ${normalized.message}`,
			`The series was updated, but Sonarr could not apply the monitoring action. ${normalized.userMessage}`,
			{
				...normalized.details,
				partialSuccess: true,
				step: "monitoringAction",
				monitoringAction: input.monitoringAction,
				seriesId: baseSeries.id,
			},
		);
	}

	try {
		return await client.getSeriesById(baseSeries.id, credentials);
	} catch (error) {
		const normalized = normalizeError(error);
		throw createError(
			normalized.code,
			`Saved Sonarr series ${baseSeries.id} and its monitoring changes, but readback failed: ${normalized.message}`,
			"The series and monitoring changes were saved, but Sonarr could not reload the series.",
			{
				...normalized.details,
				partialSuccess: true,
				step: "readback",
				seriesId: baseSeries.id,
			},
		);
	}
}

async function resolveMovedSeriesPath(input: {
	client: SonarrClient;
	credentials: ProviderCredentials;
	rootFolderPath: string;
	seriesId: SonarrSeriesId;
}): Promise<string> {
	const generated = await input.client.getSeriesFolderName(
		input.seriesId,
		input.credentials,
	);
	const folderName = generated.folder.trim();

	if (!folderName) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Sonarr series folder for update.",
			"Unable to update this series because Sonarr did not return a generated folder name.",
		);
	}

	return joinRootAndFolder(input.rootFolderPath, folderName);
}
