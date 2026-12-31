/** Common provider-domain types owned by the provider domain. */
// src/providers/types.ts

import type { ProviderQualityProfileId, ProviderTagId } from "./schemas";

export const PROVIDERS = ["sonarr", "radarr"] as const;
export type Provider = (typeof PROVIDERS)[number];

export type ProviderWriteGuard = () => void | Promise<void>;

export interface ProviderCredentials {
	url: string;
	apiKey: string;
}

export interface ProviderTag {
	id: ProviderTagId;
	label: string;
}

export interface ProviderRootFolder {
	id: number;
	path: string;
	freeSpace?: number | null;
}

interface ProviderQualityProfile {
	id: ProviderQualityProfileId;
	name: string;
}

export interface ProviderFormResources {
	qualityProfiles: ProviderQualityProfile[];
	rootFolders: ProviderRootFolder[];
	tags: ProviderTag[];
}
