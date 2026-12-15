/** Typed RPC contract exposed across extension contexts. */
// src/rpc/index.ts
import {
	createProxyService,
	registerService,
	type ProxyServiceKey,
} from "@webext-core/proxy-service";
import type {
	SeerrPreview,
	SeerrOperation,
	SeerrResult,
} from "./seerr-preview";
import type {
	BulkOperation,
	BulkPreview,
	BulkResult,
	BulkSource,
} from "./bulk";
import type { AniListId, AniListMedia, AniListSeason } from "@/anilist/types";
import type { SourceIdentity } from "@/mapping/source-identity";
import type { MyAnimeListId } from "@/myanimelist/types";
import { normalizeError } from "@/shared/errors/error-utils";
import type { ProviderFormResources } from "@/providers/types";
import type { RadarrMovie } from "@/providers/radarr/types";
import type { SonarrSeries } from "@/providers/sonarr/types";
import type { PublicOptionsUpdate } from "@/settings/schema";
import type {
	GetAniListMetadataOutput,
	GetMyAnimeListMetadataOutput,
	GetMappingInspectionOutput,
	MappingListGroup,
	MappingIdentity,
	RadarrLookupOutput,
	SonarrLookupOutput,
	GetMovieStatusOutput,
	GetSeriesStatusOutput,
	StatusInput,
	AddSonarrInput,
	AddRadarrInput,
	GetProviderFormResourcesInput,
	UpdateSonarrInput,
	UpdateRadarrInput,
	SetManualMappingInput,
	ClearManualMappingInput,
	SonarrLookupInput,
	RadarrLookupInput,
	SetMappingIgnoreInput,
	ClearMappingIgnoreInput,
	SetMappingRejectedCandidateInput,
	ClearMappingRejectedCandidateInput,
	GetMappingInspectionInput,
	GetAniListMetadataInput,
	ProviderConnectionTestInput,
	SaveProviderConnectionInput,
	SaveSeerrConnectionInput,
	OpenProviderPageInput,
	OpenProviderPageOutput,
	OpenSeerrPageInput,
	OpenSeerrPageOutput,
	RequestInSeerrInput,
	RequestInSeerrOutput,
	GetSeerrMediaStatusInput,
	GetSeerrMediaStatusOutput,
	GetSeerrMediaDetailsInput,
	GetSeerrMediaDetailsOutput,
	GetSeerrPublicSettingsOutput,
	GetSeerrLinkedAniListEntriesInput,
	GetSeerrLinkedAniListEntriesOutput,
	GetSeerrTargetInput,
	SeerrRequestTarget,
	SetManualSeerrTargetInput,
	ClearManualSeerrTargetInput,
	SearchSeerrMediaInput,
	SearchSeerrMediaOutput,
	CheckSeerrSessionInput,
	TestSeerrApiKeyConnectionInput,
	SeerrConnectionCheckOutput,
} from "./types";

export interface Ani2arrApi {
	setAnimeHidden(input: {
		anilistId: AniListId;
		title: string | null;
	}): Promise<void>;
	getBulkPreview(sources: BulkSource[]): Promise<BulkPreview>;
	getSeerrPreview(sources: BulkSource[]): Promise<SeerrPreview>;
	submitSeerrTarget(
		operation: SeerrOperation,
		origin: string,
	): Promise<SeerrResult>;
	addBulkTarget(input: BulkOperation): Promise<BulkResult>;
	getSeriesStatus(input: StatusInput): Promise<GetSeriesStatusOutput>;
	getMovieStatus(input: StatusInput): Promise<GetMovieStatusOutput>;
	addToSonarr(input: AddSonarrInput): Promise<SonarrSeries>;
	addToRadarr(input: AddRadarrInput): Promise<RadarrMovie>;
	updateSonarrSeries(input: UpdateSonarrInput): Promise<SonarrSeries>;
	updateRadarrMovie(input: UpdateRadarrInput): Promise<RadarrMovie>;
	fetchAniListMedia(anilistId: AniListId): Promise<AniListMedia | null>;
	fetchAniListSeason(
		season: AniListSeason,
		year: number,
	): Promise<BulkSource[]>;
	getMappingIdentities(ids: AniListId[]): Promise<MappingIdentity[]>;
	updatePublicOptions(input: PublicOptionsUpdate): Promise<{ ok: true }>;
	saveProviderConnection(
		input: SaveProviderConnectionInput,
	): Promise<{ ok: true }>;
	saveSeerrConnection(input: SaveSeerrConnectionInput): Promise<{ ok: true }>;
	testSonarrConnection(
		input?: ProviderConnectionTestInput,
	): Promise<{ version: string }>;
	testRadarrConnection(
		input?: ProviderConnectionTestInput,
	): Promise<{ version: string }>;
	checkSeerrSession(
		input: CheckSeerrSessionInput,
	): Promise<SeerrConnectionCheckOutput>;
	testSeerrApiKeyConnection(
		input: TestSeerrApiKeyConnectionInput,
	): Promise<SeerrConnectionCheckOutput>;
	checkConfiguredSeerrConnection(): Promise<SeerrConnectionCheckOutput>;
	checkConfiguredSeerrCsrfSupport(): Promise<{ ok: true }>;
	requestInSeerr(
		input: RequestInSeerrInput,
		origin?: string,
	): Promise<RequestInSeerrOutput>;
	getSeerrMediaStatus(
		input: GetSeerrMediaStatusInput,
	): Promise<GetSeerrMediaStatusOutput>;
	getSeerrMediaDetails(
		input: GetSeerrMediaDetailsInput,
	): Promise<GetSeerrMediaDetailsOutput>;
	getSeerrPublicSettings(): Promise<GetSeerrPublicSettingsOutput>;
	getSeerrLinkedAniListEntries(
		input: GetSeerrLinkedAniListEntriesInput,
	): Promise<GetSeerrLinkedAniListEntriesOutput>;
	getSeerrTarget(
		input: GetSeerrTargetInput,
	): Promise<SeerrRequestTarget | null>;
	setManualSeerrTarget(input: SetManualSeerrTargetInput): Promise<{ ok: true }>;
	clearManualSeerrTarget(
		input: ClearManualSeerrTargetInput,
	): Promise<{ ok: true }>;
	searchSeerrMedia(
		input: SearchSeerrMediaInput,
	): Promise<SearchSeerrMediaOutput>;
	openProviderPage(
		input: OpenProviderPageInput,
	): Promise<OpenProviderPageOutput>;
	openSeerrPage(input: OpenSeerrPageInput): Promise<OpenSeerrPageOutput>;
	getSonarrFormResources(
		input?: GetProviderFormResourcesInput,
	): Promise<ProviderFormResources>;
	getRadarrFormResources(
		input?: GetProviderFormResourcesInput,
	): Promise<ProviderFormResources>;
	setManualMapping(input: SetManualMappingInput): Promise<{ ok: true }>;
	clearManualMapping(input: ClearManualMappingInput): Promise<{ ok: true }>;
	setMappingIgnore(input: SetMappingIgnoreInput): Promise<{ ok: true }>;
	clearMappingIgnore(input: ClearMappingIgnoreInput): Promise<{ ok: true }>;
	setMappingRejectedCandidate(
		input: SetMappingRejectedCandidateInput,
	): Promise<{ ok: true }>;
	clearMappingRejectedCandidate(
		input: ClearMappingRejectedCandidateInput,
	): Promise<{ ok: true }>;
	searchSonarr(input: SonarrLookupInput): Promise<SonarrLookupOutput>;
	searchRadarr(input: RadarrLookupInput): Promise<RadarrLookupOutput>;
	clearPersistentCaches(): Promise<{ ok: true }>;
	resetExtensionState(): Promise<{ ok: true; permissionsCleared: boolean }>;
	getMappings(): Promise<MappingListGroup[]>;
	getMappingInspection(
		input: GetMappingInspectionInput,
	): Promise<GetMappingInspectionOutput>;
	getAniListMetadata(
		input: GetAniListMetadataInput,
	): Promise<GetAniListMetadataOutput>;
	getMyAnimeListMetadata(
		malId: MyAnimeListId,
	): Promise<GetMyAnimeListMetadataOutput>;
	resolveAniListIdsForSources(
		sources: SourceIdentity[],
	): Promise<Record<string, AniListId | null>>;
}

const ANI2ARR_API_KEY = "Ani2arrApi" as ProxyServiceKey<Ani2arrApi>;

type Ani2arrApiProxyMethod = (...args: unknown[]) => Promise<unknown>;

export function registerAni2arrApi(api: Ani2arrApi) {
	return registerService(ANI2ARR_API_KEY, api);
}

function normalizeAni2arrApiErrors(api: Ani2arrApi): Ani2arrApi {
	return new Proxy(api, {
		get(target, property, receiver) {
			const value = Reflect.get(target, property, receiver) as unknown;
			if (typeof value !== "function") {
				return value;
			}

			return async (...args: unknown[]) => {
				try {
					return await (value as Ani2arrApiProxyMethod)(...args);
				} catch (error) {
					throw normalizeError(error);
				}
			};
		},
	}) as Ani2arrApi;
}

export function getAni2arrApi() {
	return normalizeAni2arrApiErrors(createProxyService(ANI2ARR_API_KEY));
}
