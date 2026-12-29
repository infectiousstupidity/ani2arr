/** Sonarr add workflow and payload helpers for save-time series creation. */
// src/providers/sonarr/add.ts

import type {
	SonarrAddSeriesPayload,
	SonarrLookupSeries,
	SonarrSeries,
} from "./types";
import type { SonarrClient } from "./client";
import type { SonarrSeriesType } from "./schemas";
import type {
	ProviderQualityProfileId,
	ProviderTagId,
	TvdbId,
} from "../schemas";
import type { ProviderCredentials, ProviderWriteGuard } from "../types";
import type { SonarrFormState } from "./form-state";
import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import { resolveProviderTagIds } from "../provider-tags";

type AddSonarrSeriesInput = {
	tvdbId: TvdbId;
	title: string;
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
	title: string;
	tvdbId: TvdbId;
}): Promise<SonarrAddSeriesPayload> {
	const { client, credentials, defaults, form, tvdbId } = input;
	const monitor = form.addOptions?.monitor ?? defaults.addOptions?.monitor;
	const seasonFolder = form.seasonFolder ?? defaults.seasonFolder;
	const seriesType = form.seriesType ?? defaults.seriesType;
	const searchForMissingEpisodes =
		form.addOptions?.searchForMissingEpisodes ??
		defaults.addOptions?.searchForMissingEpisodes;
	const searchForCutoffUnmetEpisodes =
		form.addOptions?.searchForCutoffUnmetEpisodes ??
		defaults.addOptions?.searchForCutoffUnmetEpisodes;

	const qualityProfileId = resolveRequiredQualityProfileId({
		value: form.qualityProfileId,
		fallback: defaults.qualityProfileId,
		actionLabel: "add",
	});
	const rootFolderPath = resolveRequiredRootFolderPath({
		value: form.rootFolderPath,
		fallback: defaults.rootFolderPath,
		actionLabel: "add",
	});

	if (seasonFolder === undefined) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Sonarr season-folder setting for add.",
			"Select whether Sonarr should create season folders before adding this series.",
		);
	}

	if (!seriesType) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Sonarr series type for add.",
			"Select a Sonarr series type before adding this series.",
		);
	}

	if (!monitor) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Sonarr monitor option for add.",
			"Select a Sonarr monitoring option before adding this series.",
		);
	}

	if (
		searchForMissingEpisodes === undefined ||
		searchForCutoffUnmetEpisodes === undefined
	) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing Sonarr search settings for add.",
			"Select Sonarr search options before adding this series.",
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
		qualityProfileId,
		rootFolderPath,
		seasonFolder,
		seriesType,
		tags,
		monitor,
		searchForMissingEpisodes,
		searchForCutoffUnmetEpisodes,
	});
}

function resolveRequiredQualityProfileId(input: {
	value: ProviderQualityProfileId | undefined;
	fallback: ProviderQualityProfileId | undefined;
	actionLabel: "add";
}): ProviderQualityProfileId {
	const resolvedValue =
		typeof input.value === "number" && Number.isFinite(input.value)
			? input.value
			: input.fallback;

	if (typeof resolvedValue !== "number" || !Number.isFinite(resolvedValue)) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			`Missing Sonarr quality profile for ${input.actionLabel}.`,
			"Select a Sonarr quality profile before adding this series.",
		);
	}

	return resolvedValue;
}

function resolveRequiredRootFolderPath(input: {
	value: string | undefined;
	fallback: string | undefined;
	actionLabel: "add";
}): string {
	const resolvedValue = input.value?.trim() || input.fallback?.trim() || "";

	if (!resolvedValue) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			`Missing Sonarr root folder for ${input.actionLabel}.`,
			"Select a Sonarr root folder before adding this series.",
		);
	}

	return resolvedValue;
}
