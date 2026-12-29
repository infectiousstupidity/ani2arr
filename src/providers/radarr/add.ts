/** Radarr add workflow and payload helpers for save-time movie creation. */
// src/providers/radarr/add.ts

import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import * as v from "valibot";
import {
	ProviderQualityProfileIdSchema,
	type ProviderQualityProfileId,
	type ProviderTagId,
	type TmdbId,
} from "../schemas";
import type { ProviderCredentials, ProviderWriteGuard } from "../types";
import type { RadarrClient } from "./client";
import type { RadarrFormState } from "./form-state";
import type { RadarrMinimumAvailability, RadarrMovieMonitor } from "./schemas";
import type {
	RadarrAddMoviePayload,
	RadarrLookupMovie,
	RadarrMovie,
} from "./types";
import { resolveProviderTagIds } from "../provider-tags";

type AddRadarrMovieInput = {
	tmdbId: TmdbId;
	form: RadarrFormState;
	defaults: RadarrFormState;
	credentials: ProviderCredentials;
	beforeSend?: ProviderWriteGuard | undefined;
};

type AddRadarrMovieDeps = {
	client: RadarrClient;
};

function buildAddRadarrMoviePayload(
	movie: RadarrLookupMovie,
	options: {
		rootFolderPath: string;
		qualityProfileId: ProviderQualityProfileId;
		monitor: RadarrMovieMonitor;
		minimumAvailability: RadarrMinimumAvailability;
		searchForMovie: boolean;
		tags: ProviderTagId[];
	},
): RadarrAddMoviePayload {
	return {
		id: 0,
		title: movie.title,
		tmdbId: movie.tmdbId,
		...(movie.imdbId === undefined ? {} : { imdbId: movie.imdbId }),
		...(movie.titleSlug === undefined ? {} : { titleSlug: movie.titleSlug }),
		...(movie.originalTitle === undefined
			? {}
			: { originalTitle: movie.originalTitle }),
		...(movie.folderName === undefined ? {} : { folderName: movie.folderName }),
		...(movie.remotePoster === undefined
			? {}
			: { remotePoster: movie.remotePoster }),
		...(movie.year === undefined ? {} : { year: movie.year }),
		...(movie.runtime === undefined ? {} : { runtime: movie.runtime }),
		...(movie.status === undefined ? {} : { status: movie.status }),
		...(movie.overview === undefined ? {} : { overview: movie.overview }),
		...(movie.images === undefined ? {} : { images: movie.images }),
		...(movie.alternateTitles === undefined
			? {}
			: { alternateTitles: movie.alternateTitles }),
		...(movie.hasFile === undefined ? {} : { hasFile: movie.hasFile }),
		rootFolderPath: options.rootFolderPath,
		qualityProfileId: options.qualityProfileId,
		monitored: options.monitor !== "none",
		minimumAvailability: options.minimumAvailability,
		tags: options.tags,
		addOptions: {
			monitor: options.monitor,
			searchForMovie: options.searchForMovie,
		},
	};
}

export async function addRadarrMovie(
	input: AddRadarrMovieInput,
	deps: AddRadarrMovieDeps,
): Promise<RadarrMovie> {
	const payload = await resolveRadarrAddPayload({
		...input,
		client: deps.client,
	});

	return deps.client.addMovie(payload, input.credentials, input.beforeSend);
}

export async function resolveRadarrAddPayload(input: {
	client: RadarrClient;
	credentials: ProviderCredentials;
	beforeSend?: ProviderWriteGuard | undefined;
	defaults: RadarrFormState;
	form: RadarrFormState;
	tmdbId: TmdbId;
}): Promise<RadarrAddMoviePayload> {
	const { client, credentials, defaults, form, tmdbId } = input;
	const {
		qualityProfileId = defaults.qualityProfileId,
		rootFolderPath = defaults.rootFolderPath,
	} = form;
	const profile = v.safeParse(ProviderQualityProfileIdSchema, qualityProfileId);
	if (!profile.success || !rootFolderPath?.trim()) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Missing or invalid Radarr add destination.",
			"Select a root folder and quality profile before adding this movie.",
		);
	}
	const defaultOptions = defaults.addOptions ?? {};
	const {
		monitor = defaultOptions.monitor,
		searchForMovie = defaultOptions.searchForMovie,
	} = form.addOptions ?? {};
	const minimumAvailability =
		form.minimumAvailability ?? defaults.minimumAvailability;
	if (!minimumAvailability || !monitor || searchForMovie === undefined) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			"Incomplete Radarr add options.",
			"Check the minimum availability, monitoring and search settings.",
		);
	}

	const movie = await client.lookupMovieByTmdbId(tmdbId, credentials);
	if (!movie) {
		throw createError(
			ErrorCode.VALIDATION_ERROR,
			`Radarr lookup did not return a movie for TMDB ID ${tmdbId}.`,
			"Radarr could not find this movie in its lookup catalog.",
			{ tmdbId },
		);
	}

	const tags = await resolveProviderTagIds({
		provider: "radarr",
		client,
		credentials,
		existingIds: form.tags,
		freeformLabels: form.freeformTags,
		beforeSend: input.beforeSend,
	});

	return buildAddRadarrMoviePayload(movie, {
		qualityProfileId: profile.output,
		rootFolderPath,
		monitor,
		minimumAvailability,
		searchForMovie,
		tags,
	});
}
