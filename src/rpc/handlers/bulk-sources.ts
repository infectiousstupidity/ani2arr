import { isAniListId, type AniListId } from "@/anilist/types";
import { anilistMetadataStore } from "@/background/api-services";
import type { BulkSource } from "@/rpc/bulk";
import { getHiddenAnime } from "@/settings/hidden-anime";
import { parseAnimeFormat } from "@/shared/types/anime-format";

export async function getBulkSources(sources: BulkSource[]) {
	if (!Array.isArray(sources)) throw new Error("Invalid bulk selection.");
	const unique = new Map<AniListId, BulkSource>();
	for (const source of sources) {
		if (
			!isAniListId(source?.anilistId) ||
			!Number.isSafeInteger(source.anilistId) ||
			typeof source.title !== "string" ||
			parseAnimeFormat(source.format) !== source.format
		) {
			throw new Error("Invalid bulk source.");
		}
		const previous = unique.get(source.anilistId);
		if (previous && previous.format !== source.format)
			throw new Error("Conflicting formats for the same title.");
		unique.set(source.anilistId, source);
	}
	const hidden = await getHiddenAnime();
	// Even cards with a format need the bundled AniList season year.
	const visible = [...unique.keys()].filter((id) => !Object.hasOwn(hidden, id));
	const { metadata } =
		visible.length > 0
			? await anilistMetadataStore.getMetadata(visible)
			: { metadata: [] };
	const bundled = new Map(metadata.map((entry) => [entry.id, entry]));
	return {
		sources: [...unique.values()].map((source) => {
			const entry = bundled.get(source.anilistId);
			return {
				...source,
				format: source.format ?? entry?.format ?? null,
				seasonYear: entry?.seasonYear ?? null,
			};
		}),
		hidden,
	};
}
