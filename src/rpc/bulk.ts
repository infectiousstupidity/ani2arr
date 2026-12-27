import type { MappingSource } from "@/mapping/types";
import type { AniListId } from "@/anilist/types";
import type { Provider } from "@/providers/types";
import type { AnimeFormat } from "@/shared/types/anime-format";

export interface BulkSource {
	anilistId: AniListId;
	title: string;
	format: AnimeFormat | null;
	/** Validated season evidence from a season query, when available. */
	seasonYear?: number | null;
	coverImage?: string;
}

export interface BulkEvidence {
	format: AnimeFormat | null;
	seasonYear: number | null;
}

export interface BulkRow extends BulkEvidence {
	anilistId: AniListId;
	provider?: Provider;
	externalId?: number;
	origin?: MappingSource;
	status: "ready" | "existing" | "blocked";
	reason?: string;
}

export interface BulkDestination {
	provider: Provider;
	summary: string;
	revision: string;
}

export interface BulkPreview {
	rows: BulkRow[];
	destinations: BulkDestination[];
}

export interface BulkOperation {
	provider: Provider;
	externalId: number;
	revision: string;
	sources: (BulkSource & { origin: MappingSource })[];
	search: boolean;
	allowAutomatic: boolean;
}

export interface BulkResult {
	status: "added" | "existing" | "review" | "failed" | "uncertain";
	message?: string;
	stop?: boolean;
}
