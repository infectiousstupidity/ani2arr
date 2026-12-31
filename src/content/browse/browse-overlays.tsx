/** Content-owned browse overlay portals and media modal composition. */
// src/content/browse/browse-overlays.tsx

import React, { useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { metadataHintFromAniListMetadata } from "@/anilist/title";
import type { AniListId } from "@/anilist/types";
import { usePageTour } from "@/content/tour/use-page-tour";
import { MediaModal } from "@/features/media-modal";
import { useMediaModalState } from "@/features/media-modal/hooks/use-media-modal-state";
import { sourceIdentityKey } from "@/mapping/source-identity";
import { useAniListMetadataBatch } from "@/queries/anilist";
import { useMappingIdentities, useSourceAniListIdMap } from "@/queries/mapping";
import { usePublicOptions } from "@/queries/options";
import { useKeyboardFocus } from "@/shared/hooks/use-keyboard-focus";
import { useTheme } from "@/shared/hooks/use-theme";
import type { MappingIdentity } from "@/rpc/types";
import { providerOverlaysEnabled } from "./browse-card-provider";
import { BrowseCardOverlay } from "./browse-card-overlay";
import type { PublicOptions } from "@/settings/types";
import {
	useBrowseCardTargets,
	type BrowseCardTarget,
} from "./use-browse-card-targets";
import type { BrowseAdapter } from "./types";

export interface BrowseOverlaysProps {
	adapter: BrowseAdapter;
	portalContainer: HTMLElement;
}

function getMappedIdentitiesByAniListId(
	identities: readonly MappingIdentity[],
): Map<AniListId, MappingIdentity[]> {
	const identitiesById = new Map<AniListId, MappingIdentity[]>();
	for (const identity of identities) {
		if (identity.result.kind !== "mapped") continue;

		const existing = identitiesById.get(identity.anilistId);
		if (existing) {
			existing.push(identity);
		} else {
			identitiesById.set(identity.anilistId, [identity]);
		}
	}

	return identitiesById;
}

export function BrowseOverlays({
	adapter,
	portalContainer,
}: BrowseOverlaysProps): React.ReactElement {
	const { data: publicOptions } = usePublicOptions();
	const targets = useBrowseCardTargets(
		adapter,
		providerOverlaysEnabled(publicOptions),
	);
	return (
		<ProviderOverlays
			adapter={adapter}
			portalContainer={portalContainer}
			publicOptions={publicOptions}
			targets={targets}
		/>
	);
}

export function ProviderOverlays({
	adapter,
	portalContainer,
	targets,
	publicOptions,
}: BrowseOverlaysProps & {
	targets: readonly BrowseCardTarget[];
	publicOptions: PublicOptions | undefined;
}) {
	const hostRef = useRef<HTMLDivElement>(null);
	const mediaModal = useMediaModalState();
	useTheme(hostRef);
	useKeyboardFocus(portalContainer);
	usePageTour(portalContainer);
	const overlaysEnabled = providerOverlaysEnabled(publicOptions);
	const sourcesMissingAniListIds = useMemo(
		() =>
			targets.flatMap((target) =>
				target.parsed.anilistId === undefined ? [target.parsed.source] : [],
			),
		[targets],
	);
	const sourceAniListIds = useSourceAniListIdMap(sourcesMissingAniListIds, {
		enabled: overlaysEnabled && sourcesMissingAniListIds.length > 0,
	});
	const resolvedTargets = useMemo(
		() =>
			targets.map((target) => {
				if (target.parsed.anilistId !== undefined) return target;

				const anilistId =
					sourceAniListIds.data?.[sourceIdentityKey(target.parsed.source)];
				return anilistId === undefined || anilistId === null
					? target
					: {
							...target,
							parsed: {
								...target.parsed,
								anilistId,
							},
						};
			}),
		[targets, sourceAniListIds.data],
	);
	const targetIds = useMemo(
		() =>
			resolvedTargets.flatMap((target) =>
				target.parsed.anilistId === undefined ? [] : [target.parsed.anilistId],
			),
		[resolvedTargets],
	);
	const targetIdsMissingFormat = useMemo(
		() =>
			resolvedTargets
				.filter((target) => target.parsed.format === null)
				.flatMap((target) =>
					target.parsed.anilistId === undefined
						? []
						: [target.parsed.anilistId],
				),
		[resolvedTargets],
	);
	const metadataBatch = useAniListMetadataBatch(targetIdsMissingFormat, {
		enabled: overlaysEnabled && targetIdsMissingFormat.length > 0,
	});
	const mappingIdentities = useMappingIdentities(targetIds, {
		enabled: overlaysEnabled,
	});
	const mappedIdentitiesById = useMemo(
		() => getMappedIdentitiesByAniListId(mappingIdentities.data),
		[mappingIdentities.data],
	);
	const metadataById = useMemo(
		() =>
			new Map(
				(metadataBatch.data?.metadata ?? []).map((metadata) => [
					metadata.id,
					metadataHintFromAniListMetadata(metadata),
				]),
			),
		[metadataBatch.data],
	);

	return (
		<>
			<div ref={hostRef} />
			{resolvedTargets.map((target) => {
				const { anilistId, source } = target.parsed;
				const routePending =
					anilistId === undefined
						? sourceAniListIds.pendingSources[sourceIdentityKey(source)] ===
							true
						: mappingIdentities.pendingIds.has(anilistId);
				// Pending MAL identities have no safe provider actions, including setup.
				if (source.source === "mal" && routePending) return null;

				return createPortal(
					<BrowseCardOverlay
						parsed={target.parsed}
						adapter={adapter}
						publicOptions={publicOptions}
						mappedIdentities={
							anilistId === undefined
								? []
								: (mappedIdentitiesById.get(anilistId) ?? [])
						}
						metadata={
							anilistId === undefined
								? null
								: (metadataById.get(anilistId) ?? null)
						}
						routePending={routePending}
						onOpenMediaModal={mediaModal.open}
						tooltipContainer={null}
					/>,
					target.container,
					target.key,
				);
			})}
			{mediaModal.launch ? (
				<MediaModal
					key={mediaModal.launch.key}
					state={mediaModal.launch.state}
					onClose={mediaModal.launch.close}
					container={portalContainer}
				/>
			) : null}
		</>
	);
}
