import type { AniListId } from "@/anilist/types";
import type { SeerrMediaType } from "@/providers/seerr/types";
import type { BulkEvidence } from "./bulk";

export interface SeerrPreviewRow extends BulkEvidence {
	anilistId: AniListId;
	mediaType?: SeerrMediaType;
	tmdbId?: number;
	seasons?: number[];
	/** Uncovered seasons from this source only. */
	missing?: number[];
	/** With partial requests disabled, the selected union must cover these. */
	required?: number[];
	status: "ready" | "existing" | "blocked";
	reason?: string;
}

export interface SeerrPreview {
	rows: SeerrPreviewRow[];
	/** Movie and TV season allowances. Null means verified unlimited. */
	remaining?: Record<SeerrMediaType, number | null>;
}
