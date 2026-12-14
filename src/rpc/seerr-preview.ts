import type { AniListId } from "@/anilist/types";
import type { SeerrMediaType } from "@/providers/seerr/types";
import type { BulkEvidence, BulkSource } from "./bulk";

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

export interface SeerrDestination {
	server: string;
	requester: string;
	revision: string;
}

export interface SeerrOperation {
	destination: SeerrDestination;
	mediaType: SeerrMediaType;
	tmdbId: number;
	seasons: number[];
	sources: (BulkSource & { seasons: number[]; missing: number[] })[];
	/** Distinct outstanding charges, including this operation. */
	budget: Record<SeerrMediaType, number>;
}

export interface SeerrResult {
	status:
		| "pending"
		| "approved"
		| "covered"
		| "review"
		| "failed"
		| "uncertain";
	message?: string;
	requestId?: number;
	created?: number[];
	covered?: number[];
	stop?: boolean;
}

export interface SeerrPreview {
	destination?: SeerrDestination;
	rows: SeerrPreviewRow[];
	/** Movie and TV season allowances. Null means verified unlimited. */
	remaining?: Record<SeerrMediaType, number | null>;
}
