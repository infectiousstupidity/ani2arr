import { parseAnimeFormat } from "@/shared/types/anime-format";
/** AniList GraphQL client with rate-limit handling and defensive response mapping. */
// src/anilist/client.ts

import {
	AniListError,
	isAniListId,
	type AniListId,
	type AniListMedia,
	type AniListMetadata,
	type AniListMetadataBundle,
	type AniListMetadataChunkRef,
	type AniListSeason,
	type AniListTitles,
} from "@/anilist/types";

const ANILIST_GRAPHQL_API_URL = "https://graphql.anilist.co";
const DEFAULT_ANILIST_RETRY_AFTER_MS = 60_000;

const FETCH_MEDIA_QUERY = `
  query FetchMedia($id: Int!) {
    Media(id: $id, type: ANIME) {
      id
      format
      title { romaji english native }
      startDate { year }
      synonyms
      relations {
        edges {
          relationType(version: 2)
          node {
            id
            format
            title { romaji english native }
            startDate { year }
            synonyms
          }
        }
      }
      bannerImage
      coverImage {
        extraLarge
        large
        medium
        color
      }
      seasonYear
    }
  }
`;

const asRecord = (value: unknown): Record<string, unknown> | null =>
	value && typeof value === "object"
		? (value as Record<string, unknown>)
		: null;

const stringOrNull = (value: unknown): string | null =>
	typeof value === "string" && value.trim().length > 0 ? value : null;

const numberOrNull = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null;

const normalizeTitles = (value: unknown): AniListTitles => {
	const raw = asRecord(value);
	if (!raw) return {};

	const titles: AniListTitles = {};
	const english = stringOrNull(raw.english);
	const romaji = stringOrNull(raw.romaji);
	const native = stringOrNull(raw.native);
	if (english) titles.english = english;
	if (romaji) titles.romaji = romaji;
	if (native) titles.native = native;
	return titles;
};

const normalizeSynonyms = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((item): item is string => typeof item === "string")
		: [];

const normalizeStartDate = (
	value: unknown,
): { year?: number | null | undefined } | undefined => {
	const raw = asRecord(value);
	if (!raw) return undefined;

	const year = numberOrNull(raw.year);
	return year === null ? {} : { year };
};

const normalizeRelationNode = (
	value: unknown,
): NonNullable<AniListMedia["relations"]>["edges"][number]["node"] | null => {
	const raw = asRecord(value);
	if (!raw || !isAniListId(raw.id)) return null;

	const title = normalizeTitles(raw.title);
	const synonyms = normalizeSynonyms(raw.synonyms);
	const startDate = normalizeStartDate(raw.startDate);

	return {
		id: raw.id,
		...(parseAnimeFormat(raw.format) === null
			? {}
			: { format: parseAnimeFormat(raw.format) }),
		...(Object.keys(title).length > 0 ? { title } : {}),
		...(startDate ? { startDate } : {}),
		...(synonyms.length > 0 ? { synonyms } : {}),
	};
};

const normalizeRelations = (
	value: unknown,
): AniListMedia["relations"] | undefined => {
	const raw = asRecord(value);
	const edges = raw?.edges;
	if (!Array.isArray(edges)) return undefined;

	const normalized = edges
		.map((edge) => {
			const rawEdge = asRecord(edge);
			if (!rawEdge || typeof rawEdge.relationType !== "string") return null;

			const node = normalizeRelationNode(rawEdge.node);
			return node ? { relationType: rawEdge.relationType, node } : null;
		})
		.filter(
			(edge): edge is NonNullable<AniListMedia["relations"]>["edges"][number] =>
				edge !== null,
		);

	return { edges: normalized };
};

const normalizeCoverImage = (value: unknown): AniListMedia["coverImage"] => {
	const raw = asRecord(value);
	if (!raw) return null;

	return {
		extraLarge: stringOrNull(raw.extraLarge),
		large: stringOrNull(raw.large),
		medium: stringOrNull(raw.medium),
		color: stringOrNull(raw.color),
	};
};

const mapMedia = (value: unknown): AniListMedia => {
	const raw = asRecord(value);
	if (!raw || !isAniListId(raw.id)) {
		throw new AniListError("AniList response missing valid media ID");
	}

	const startDate = normalizeStartDate(raw.startDate);
	const relations = normalizeRelations(raw.relations);
	const bannerImage = stringOrNull(raw.bannerImage);
	const seasonYear = numberOrNull(raw.seasonYear);

	return {
		id: raw.id,
		format: parseAnimeFormat(raw.format),
		title: normalizeTitles(raw.title),
		...(startDate ? { startDate } : {}),
		synonyms: normalizeSynonyms(raw.synonyms),
		...(relations ? { relations } : {}),
		bannerImage,
		coverImage: normalizeCoverImage(raw.coverImage),
		seasonYear,
	};
};

const parseRetryAfterMs = (
	header: string | null,
	now = Date.now(),
): number | null => {
	if (!header) return null;

	const seconds = Number(header);
	if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;

	const dateMs = Date.parse(header);
	if (Number.isNaN(dateMs)) return null;

	const delay = dateMs - now;
	return delay > 0 ? delay : null;
};

const parseRateLimitResetMs = (header: string | null): number | null => {
	const seconds = Number(header);
	return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
};

const rateLimitDelayMs = (headers: Headers, now: number): number => {
	const resetDelayMs =
		(parseRateLimitResetMs(headers.get("X-RateLimit-Reset")) ?? now) - now;
	return (
		parseRetryAfterMs(headers.get("Retry-After"), now) ??
		(resetDelayMs > 0 ? resetDelayMs : DEFAULT_ANILIST_RETRY_AFTER_MS)
	);
};

const rateLimitError = (retryAfterMs: number): AniListError =>
	new AniListError("AniList rate limit exceeded", {
		status: 429,
		retryAfterMs,
	});

// Shared by every AniList call in this context so callers stop sending requests
// until AniList's window resets instead of each one hitting 429 again.
let rateLimitedUntil = 0;

async function postAniList(params: {
	query: string;
	variables: Record<string, unknown>;
}): Promise<unknown> {
	const cooldownMs = rateLimitedUntil - Date.now();
	if (cooldownMs > 0) throw rateLimitError(cooldownMs);

	const response = await fetch(ANILIST_GRAPHQL_API_URL, {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify(params),
	});

	const now = Date.now();
	if (
		response.status === 429 ||
		response.headers.get("X-RateLimit-Remaining") === "0"
	) {
		rateLimitedUntil = now + rateLimitDelayMs(response.headers, now);
	}

	if (!response.ok) {
		if (response.status === 429) {
			throw rateLimitError(rateLimitedUntil - now);
		}

		throw new AniListError(`AniList API Error: ${response.status}`, {
			status: response.status,
		});
	}

	return response.json();
}

const assertNoGraphqlErrors = (payload: unknown): void => {
	const errors = asRecord(payload)?.errors;
	if (!Array.isArray(errors) || errors.length === 0) return;

	const message =
		errors
			.map((error) => asRecord(error)?.message)
			.filter((value): value is string => typeof value === "string")
			.join(", ") || "Unknown AniList GraphQL error";
	// Some GraphQL failures arrive over HTTP 200. Preserve an unambiguous
	// status so the media service can skip retries for permanent errors.
	const status = asRecord(errors[0])?.status;
	throw new AniListError(
		`AniList GraphQL Error: ${message}`,
		typeof status === "number" &&
			status >= 400 &&
			status < 600 &&
			errors.every((error) => asRecord(error)?.status === status)
			? { status }
			: undefined,
	);
};

export async function fetchAniListMedia(id: AniListId): Promise<AniListMedia> {
	const payload = await postAniList({
		query: FETCH_MEDIA_QUERY,
		variables: { id },
	});
	assertNoGraphqlErrors(payload);

	const media = asRecord(asRecord(payload)?.data)?.Media;
	if (!media) {
		throw new AniListError(`AniList response missing media for ${id}`);
	}
	return mapMedia(media);
}

const normalizeMetadataCover = (
	value: unknown,
): AniListMetadata["coverImage"] => {
	const raw = asRecord(value);
	if (!raw) return null;

	return {
		medium: stringOrNull(raw.medium),
		large: stringOrNull(raw.large),
	};
};

function parseMetadataEntry(value: unknown): AniListMetadata | null {
	const raw = asRecord(value);
	if (!raw || !isAniListId(raw.id)) return null;

	return {
		id: raw.id,
		titles: normalizeTitles(raw.titles),
		seasonYear: numberOrNull(raw.seasonYear),
		format: parseAnimeFormat(raw.format),
		coverImage: normalizeMetadataCover(raw.coverImage),
	};
}

const parseChunkRef = (value: unknown): AniListMetadataChunkRef | null => {
	const raw = asRecord(value);
	if (!raw || typeof raw.file !== "string" || raw.file.trim().length === 0) {
		return null;
	}
	const count = numberOrNull(raw.count);
	if (count === null || !Number.isInteger(count) || count < 0) return null;

	return { file: raw.file, count };
};

export function parseMetadataBundle(
	value: unknown,
	fallbackGeneratedAt?: number,
): AniListMetadataBundle | null {
	const raw = asRecord(value);
	if (!raw) return null;

	const generatedAt = fallbackGeneratedAt ?? numberOrNull(raw.generatedAt);
	if (generatedAt === null) return null;

	const entries = Array.isArray(raw.entries)
		? raw.entries
				.map((entry) => parseMetadataEntry(entry))
				.filter((entry): entry is AniListMetadata => entry !== null)
		: [];
	if (Array.isArray(raw.entries) && entries.length !== raw.entries.length) {
		throw new Error(
			`AniList metadata bundle parse dropped ${raw.entries.length - entries.length} entries`,
		);
	}

	const chunks = Array.isArray(raw.chunks)
		? raw.chunks
				.map((chunk) => parseChunkRef(chunk))
				.filter((chunk): chunk is AniListMetadataChunkRef => chunk !== null)
		: [];
	if (Array.isArray(raw.chunks) && chunks.length !== raw.chunks.length) {
		throw new Error("Invalid AniList metadata chunk reference.");
	}

	return {
		generatedAt,
		...(entries.length > 0 ? { entries } : {}),
		...(chunks.length > 0 ? { chunks } : {}),
	};
}

const SEASON_PAGE_SIZE = 50;
const SEASON_MAX_PAGES = 40;

// Sorting by ID keeps page boundaries stable while AniList data changes.
const FETCH_SEASON_PAGE_QUERY = `
  query FetchSeasonPage($season: MediaSeason!, $seasonYear: Int!, $page: Int!, $perPage: Int!) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { currentPage hasNextPage }
      media(season: $season, seasonYear: $seasonYear, type: ANIME, isAdult: false, sort: ID) {
        id
        type
        isAdult
        season
        seasonYear
        format
        title { romaji english native }
        coverImage { large medium }
      }
    }
  }
`;

function parseSeasonEntry(
	value: unknown,
	season: AniListSeason,
	year: number,
): AniListMetadata {
	const raw = asRecord(value);
	if (
		!raw ||
		!isAniListId(raw.id) ||
		raw.type !== "ANIME" ||
		raw.isAdult !== false ||
		raw.season !== season ||
		raw.seasonYear !== year
	) {
		throw new AniListError("AniList returned an invalid season entry");
	}

	return {
		id: raw.id,
		titles: normalizeTitles(raw.title),
		seasonYear: year,
		format: parseAnimeFormat(raw.format),
		coverImage: normalizeMetadataCover(raw.coverImage),
	};
}

function parseSeasonPage(
	payload: unknown,
	season: AniListSeason,
	year: number,
	page: number,
): { media: AniListMetadata[]; hasNextPage: boolean } {
	assertNoGraphqlErrors(payload);

	const pageData = asRecord(asRecord(asRecord(payload)?.data)?.Page);
	const pageInfo = asRecord(pageData?.pageInfo);
	const media = pageData?.media;
	const hasNextPage = pageInfo?.hasNextPage;
	if (
		!Array.isArray(media) ||
		pageInfo?.currentPage !== page ||
		typeof hasNextPage !== "boolean"
	) {
		throw new AniListError(`AniList returned an invalid season page ${page}`);
	}
	if (media.length > SEASON_PAGE_SIZE) {
		throw new AniListError(`AniList returned an oversized season page ${page}`);
	}
	if (hasNextPage && media.length !== SEASON_PAGE_SIZE) {
		throw new AniListError(`AniList returned a partial season page ${page}`);
	}
	if (page > 1 && media.length === 0) {
		throw new AniListError(`AniList returned an empty season page ${page}`);
	}

	return {
		media: media.map((entry) => parseSeasonEntry(entry, season, year)),
		hasNextPage,
	};
}

/** Reads every non-adult anime in a season, failing instead of returning an incomplete list. */
export async function fetchAniListSeasonEntries(
	season: AniListSeason,
	year: number,
): Promise<AniListMetadata[]> {
	const entries = new Map<AniListId, AniListMetadata>();
	for (let page = 1; page <= SEASON_MAX_PAGES; page += 1) {
		const payload = await postAniList({
			query: FETCH_SEASON_PAGE_QUERY,
			variables: { season, seasonYear: year, page, perPage: SEASON_PAGE_SIZE },
		});
		const result = parseSeasonPage(payload, season, year, page);
		const previousSize = entries.size;
		for (const entry of result.media) {
			if (!entries.has(entry.id)) entries.set(entry.id, entry);
		}
		if (result.media.length > 0 && entries.size === previousSize) {
			throw new AniListError(`AniList repeated season page ${page}`);
		}
		if (!result.hasNextPage) return [...entries.values()];
	}
	throw new AniListError("AniList season has too many pages");
}
