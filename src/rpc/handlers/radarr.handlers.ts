/** RPC handlers for Radarr form resources, search, and validation flows. */
// src/rpc/handlers/radarr.handlers.ts

import {
	captureResetGuard,
	mappingService,
	radarrClient,
	radarrLibrary,
} from "@/background/api-services";
import {
	getProviderConfig,
	requireProviderCredentials,
} from "@/background/provider-config";
import { getUniqueAniListIdForSource } from "@/mapping/upstream.store";
import { addRadarrMovie } from "@/providers/radarr/add";
import { updateRadarrMovie as updateRadarrMovieProvider } from "@/providers/radarr/edit";
import { toRadarrMovieSnapshot } from "@/providers/radarr/library";
import { parseTmdbIdOrNull } from "@/providers/schemas";
import type {
	ProviderCredentials,
	ProviderFormResources,
} from "@/providers/types";
import type {
	AddRadarrInput,
	GetMovieStatusOutput,
	GetProviderFormResourcesInput,
	RadarrLookupInput,
	StatusInput,
	UpdateRadarrInput,
} from "@/rpc/types";
import { bumpProviderLibraryRevision } from "@/rpc/revision-signals";
import { logger } from "@/shared/utils/logger";
import {
	connectionRevision,
	maintainArrMutationCache,
	prepareArrWrite,
} from "./arr-mutation";
import { normalizeInputCredentials } from "./provider-credentials";

export const radarrHandlers = {
	async getMovieStatus(input: StatusInput): Promise<GetMovieStatusOutput> {
		const isResetCurrent = captureResetGuard();
		const isProviderCurrent = radarrLibrary.captureCacheGuard();
		const credentials = await getProviderConfig("radarr");
		if (!credentials || !isResetCurrent()) {
			return {
				mapping: { kind: "unmapped", hadResolveAttempt: false },
				isInLibrary: null,
			};
		}

		const linkedAniListId = await getUniqueAniListIdForSource(input.source);
		if (!isResetCurrent()) {
			return {
				mapping: { kind: "unmapped", hadResolveAttempt: false },
				isInLibrary: null,
			};
		}

		const mapping = await mappingService.resolveMapping(
			"radarr",
			input.source,
			linkedAniListId,
			{
				forceRetry: input.force_mapping_retry === true,
				...(input.title === undefined ? {} : { title: input.title }),
				...(input.metadata === undefined ? {} : { metadata: input.metadata }),
			},
		);
		if (mapping.kind !== "mapped") return { mapping, isInLibrary: null };

		const tmdbId = parseTmdbIdOrNull(mapping.providerId);
		if (
			tmdbId === null ||
			!isResetCurrent() ||
			!isProviderCurrent(credentials)
		) {
			return { mapping, isInLibrary: null };
		}

		const revision = await connectionRevision(credentials);
		const libraryStatus = await radarrLibrary.getMovieLibraryStatusByTmdbId({
			tmdbId,
			credentials,
			forceVerify: input.force_verify === true,
			onCacheChanged: async () => {
				await bumpProviderLibraryRevision("radarr");
			},
		});
		if (!isResetCurrent() || !isProviderCurrent(credentials)) {
			return { mapping, isInLibrary: null };
		}

		return {
			mapping,
			connectionRevision: revision,
			isInLibrary: libraryStatus.isInLibrary,
			...(libraryStatus.movie ? { movie: libraryStatus.movie } : {}),
		};
	},

	async addToRadarr(input: AddRadarrInput) {
		const { credentials, options, isCurrent, beforeSend } =
			await prepareArrWrite("radarr", input, input.tmdbId);
		const created = await addRadarrMovie(
			{
				tmdbId: input.tmdbId,
				beforeSend,
				form: input.form,
				defaults: options.providers.radarr.defaults,
				credentials,
			},
			{ client: radarrClient },
		);
		if (isCurrent()) {
			await maintainArrMutationCache("radarr", () =>
				radarrLibrary.upsertMovieSnapshot(
					toRadarrMovieSnapshot(created),
					credentials,
				),
			);
		}
		return created;
	},

	async updateRadarrMovie(input: UpdateRadarrInput) {
		const { credentials, isCurrent, beforeSend } = await prepareArrWrite(
			"radarr",
			input,
			input.tmdbId,
		);
		const updated = await updateRadarrMovieProvider(
			{
				tmdbId: input.tmdbId,
				beforeSend,
				baseline: input.baseline,
				form: input.form,
				credentials,
			},
			{ client: radarrClient },
		);
		if (isCurrent()) {
			await maintainArrMutationCache("radarr", () =>
				radarrLibrary.upsertMovieSnapshot(
					toRadarrMovieSnapshot(updated),
					credentials,
				),
			);
		}
		return updated;
	},

	async getRadarrFormResources(input?: GetProviderFormResourcesInput) {
		const maybeCredentials = input?.credentials;
		const credentials: ProviderCredentials =
			maybeCredentials?.url && maybeCredentials.apiKey
				? normalizeInputCredentials("radarr", maybeCredentials)
				: await requireProviderCredentials("radarr");

		const [qualityProfiles, rootFolders, tags] = await Promise.all([
			radarrClient.getQualityProfiles(credentials),
			radarrClient.getRootFolders(credentials),
			radarrClient.getTags(credentials),
		]);

		const formResources: ProviderFormResources = {
			qualityProfiles,
			rootFolders: rootFolders.map((folder) => ({
				id: folder.id,
				path: folder.path,
				...(folder.freeSpace === undefined
					? {}
					: { freeSpace: folder.freeSpace }),
			})),
			tags,
		};

		return formResources;
	},

	async searchRadarr(input: RadarrLookupInput) {
		const credentials = await requireProviderCredentials("radarr");

		const [results, library] = await Promise.all([
			radarrClient.lookupMovies(input.term, credentials),
			radarrLibrary.getMovieSnapshots(credentials).catch(() => {
				logger.error(
					"Radarr library unavailable during manual mapping search.",
				);
				return null;
			}),
		]);

		const uniqueTmdbIds = new Set(results.map((item) => item.tmdbId));
		const libraryTmdbIds =
			library
				?.filter((movie) => uniqueTmdbIds.has(movie.tmdbId))
				.map((movie) => movie.tmdbId) ?? null;
		const linkedAniListIds =
			await mappingService.getLinkedAniListIdsByProviderIds(
				"radarr",
				uniqueTmdbIds,
			);

		return {
			results,
			libraryTmdbIds,
			...(linkedAniListIds.size > 0
				? { linkedAniListIdsByTmdbId: Object.fromEntries(linkedAniListIds) }
				: {}),
		};
	},
};
