/** RPC handlers for AniList media fetch, search, and metadata flows. */
// src/rpc/handlers/anilist.handlers.ts

import { fetchAniListSeasonEntries } from "@/anilist/client";
import { resolveTitlePreference } from "@/anilist/title";
import {
	AniListError,
	isAniListSeason,
	type AniListId,
	type AniListSeason,
} from "@/anilist/types";
import {
	anilistMediaService,
	anilistMetadataStore,
} from "@/background/api-services";
import type { BulkSource } from "@/rpc/bulk";
import type { GetAniListMetadataInput } from "@/rpc/types";
import { getPublicOptionsSnapshot } from "@/settings/store";
import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";

export const anilistHandlers = {
	async fetchAniListMedia(anilistId: AniListId) {
		const media = await anilistMediaService.fetchMediaWithRelations(anilistId, {
			priority: "high",
		});
		return media ?? null;
	},

	async fetchAniListSeason(
		season: AniListSeason,
		year: number,
	): Promise<BulkSource[]> {
		if (
			!isAniListSeason(season) ||
			!Number.isInteger(year) ||
			year < 1900 ||
			year > 2099
		) {
			throw new Error("Invalid AniList season.");
		}

		const { ui } = await getPublicOptionsSnapshot();
		const entries = await fetchAniListSeasonEntries(season, year).catch(
			(error: unknown) => {
				if (!(error instanceof AniListError) || error.status !== 429)
					throw error;
				const seconds = Math.max(
					1,
					Math.ceil((error.retryAfterMs ?? 0) / 1000),
				);
				throw createError(
					ErrorCode.API_ERROR,
					error.message,
					`AniList rate limit reached. Wait ${seconds} ${seconds === 1 ? "second" : "seconds"} before trying again.`,
					{ status: 429, retryAfterMs: error.retryAfterMs },
				);
			},
		);
		return entries.map(({ id, titles, format, coverImage }) => {
			const cover = coverImage?.large ?? coverImage?.medium;
			return {
				anilistId: id,
				title: resolveTitlePreference({
					titles,
					preferred: ui.preferredAniListTitleLanguage,
				}).primary,
				format: format ?? null,
				seasonYear: year,
				...(cover ? { coverImage: cover } : {}),
			};
		});
	},

	async getAniListMetadata(input: GetAniListMetadataInput) {
		if (input.ids.length === 0) {
			return { metadata: [], missingIds: [] };
		}

		const result = await anilistMetadataStore.getMetadata(input.ids);

		return {
			metadata: result.metadata,
			...(Array.isArray(result.missingIds) && result.missingIds.length > 0
				? { missingIds: result.missingIds }
				: {}),
		};
	},
};
