/** Sonarr add workflow and payload helpers for save-time series creation. */
// src/providers/sonarr/add.ts

import type {
	SonarrAddSeriesPayload,
	SonarrLookupSeries,
	SonarrSeries,
} from "./types";
import type { SonarrClient } from "./client";
import type { SonarrSeriesType } from "./schemas";
import * as v from "valibot";
import {
	ProviderQualityProfileIdSchema,
	type ProviderQualityProfileId,
	type ProviderTagId,
	type TvdbId,
} from "../schemas";
import type { ProviderCredentials, ProviderWriteGuard } from "../types";
import type { SonarrFormState } from "./form-state";
import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import { resolveProviderTagIds } from "../provider-tags";

type AddSonarrSeriesInput = {
	tvdbId: TvdbId;
	form: SonarrFormState;
	defaults: SonarrFormState;
	credentials: ProviderCredentials;
	beforeSend?: ProviderWriteGuard | undefined;
};

type AddSonarrSeriesDeps = {
	client: SonarrClient;
};

function buildAddSonarrSeriesPayload(
	series: SonarrLookupSeries,
	options: {
		rootFolderPath: string;
		qualityProfileId: ProviderQualityProfileId;
		seriesType: SonarrSeriesType;
		seasonFolder: boolean;
		monitor: SonarrAddSeriesPayload["addOptions"]["monitor"];
		searchForMissingEpisodes: boolean;
		searchForCutoffUnmetEpisodes: boolean;
		tags: ProviderTagId[];
	},
): SonarrAddSeriesPayload {
	return {
		...series,
		rootFolderPath: options.rootFolderPath,
		addOptions: {
			monitor: options.monitor,
			searchForMissingEpisodes: options.searchForMissingEpisodes,
			searchForCutoffUnmetEpisodes: options.searchForCutoffUnmetEpisodes,
		},
		qualityProfileId: options.qualityProfileId,
		seriesType: options.seriesType,
		seasonFolder: options.seasonFolder,
		monitored: options.monitor !== "none",
		tags: options.tags,
	};
}

export async function addSonarrSeries(
	input: AddSonarrSeriesInput,
	deps: AddSonarrSeriesDeps,
): Promise<SonarrSeries> {
	const payload = await resolveSonarrAddPayload({
		...input,
		client: deps.client,
	});

	return deps.client.addSeries(payload, input.credentials, input.beforeSend);
}

export async function resolveSonarrAddPayload(input: {
	client: SonarrClient;
	credentials: ProviderCredentials;
	beforeSend?: ProviderWriteGuard | undefined;
	defaults: SonarrFormState;
	form: SonarrFormState;
	tvdbId: TvdbId;
}): Promise<SonarrAddSeriesPayload> {
	const { client, credentials, defaults, form, tvdbId } = input;
	const defaultOptions = defaults.addOptions ?? {};
	const {
		monitor = defaultOptions.monitor,
		searchForMissingEpisodes = defaultOptions.searchForMissingEpisodes,
		searchForCutoffUnmetEpisodes = defaultOptions.searchForCutoffUnmetEpisodes,
	} = form.addOptions ?? {};
	const seasonFolder = form.seasonFolder ?? defaults.seasonFolder;
	const seriesType = form.seriesType ?? defaults.seriesType;
	const {
		qualityProfileId = defaults.qualityProfileId,
		rootFolderPath = defaults.rootFolderPath,
	} = form;
	const profile = v.safeParse(ProviderQualityProfileIdSchema, qualityProfileId);
	if (!profile.success || !rootFolderPath?.trim()) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing or invalid Sonarr add destination.",
			"Select a root folder and quality profile before adding this series.",
		);
	}

	if (
		seasonFolder === undefined ||
		!seriesType ||
		!monitor ||
		searchForMissingEpisodes === undefined ||
		searchForCutoffUnmetEpisodes === undefined
	) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Incomplete Sonarr add options.",
			"Check the series type, season folder, monitoring and search settings.",
		);
	}

	const series = await client.lookupSeriesByTvdbId(tvdbId, credentials);

	if (!series) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			`Sonarr lookup did not return a series for TVDB ID ${tvdbId}.`,
			"Sonarr could not find this series in its lookup catalog.",
			{ tvdbId },
		);
	}

	const tags = await resolveProviderTagIds({
		provider: "sonarr",
		client,
		credentials,
		existingIds: form.tags,
		freeformLabels: form.freeformTags,
		beforeSend: input.beforeSend,
	});

	return buildAddSonarrSeriesPayload(series, {
		qualityProfileId: profile.output,
		rootFolderPath,
		seasonFolder,
		seriesType,
		tags,
		monitor,
		searchForMissingEpisodes,
		searchForCutoffUnmetEpisodes,
	});
}
