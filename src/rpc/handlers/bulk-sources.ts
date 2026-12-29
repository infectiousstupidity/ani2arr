import { browser } from "wxt/browser";
import { isAniListId, type AniListId } from "@/anilist/types";
import { anilistMetadataStore } from "@/background/api-services";
import type { BulkSource } from "@/rpc/bulk";
import { getHiddenAnime } from "@/settings/hidden-anime";
import { parseAnimeFormat } from "@/shared/types/anime-format";

export function watchBulkChanges() {
	// A mapping, hide or connection write can race the final reads and host permission check.
	let changed = false;
	const onChange: Parameters<
		typeof browser.storage.onChanged.addListener
	>[0] = (changes, area) => {
		if (
			area === "local" &&
			Object.keys(changes).some(
				(name) =>
					name.startsWith("mapping:") ||
					[
						"mappingsRevision",
						"publicOptions",
						"privateConnections",
						"hiddenAnime",
						"providerConnectionRevision",
					].includes(name),
			)
		)
			changed = true;
	};
	browser.storage.onChanged.addListener(onChange);
	return {
		current: () => !changed,
		dispose: () => browser.storage.onChanged.removeListener(onChange),
	};
}

export async function getBulkSources(sources: BulkSource[]) {
	if (!Array.isArray(sources)) throw new Error("Invalid bulk selection.");
	const unique = new Map<AniListId, BulkSource>();
	for (const source of sources) {
		if (
			!isAniListId(source?.anilistId) ||
			!Number.isSafeInteger(source.anilistId) ||
			typeof source.title !== "string" ||
			parseAnimeFormat(source.format) !== source.format ||
			(source.seasonYear !== undefined &&
				source.seasonYear !== null &&
				(!Number.isInteger(source.seasonYear) ||
					source.seasonYear < 1900 ||
					source.seasonYear > 2099))
		) {
			throw new Error("Invalid bulk source.");
		}
		const previous = unique.get(source.anilistId);
		if (previous && previous.format !== source.format)
			throw new Error("Conflicting formats for the same title.");
		unique.set(source.anilistId, source);
	}
	const hidden = await getHiddenAnime();
	const selected = [...unique.values()];
	const missing = selected
		.filter(
			({ anilistId, format, seasonYear }) =>
				!Object.hasOwn(hidden, anilistId) &&
				(format == null || seasonYear == null),
		)
		.map(({ anilistId }) => anilistId);
	const { metadata } =
		missing.length > 0
			? await anilistMetadataStore.getMetadata(missing)
			: { metadata: [] };
	const bundled = new Map(metadata.map((entry) => [entry.id, entry]));
	return {
		sources: selected.map((source) => {
			const entry = bundled.get(source.anilistId);
			return {
				...source,
				format: source.format ?? entry?.format ?? null,
				seasonYear: source.seasonYear ?? entry?.seasonYear ?? null,
			};
		}),
		hidden,
	};
}
