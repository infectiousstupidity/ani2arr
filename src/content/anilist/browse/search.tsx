import { useMemo, useState } from "react";
import {
	BrowseOverlays,
	type BrowseOverlaysProps,
	ProviderOverlays,
} from "@/content/browse/browse-overlays";
import { useBrowseCardTargets } from "@/content/browse/use-browse-card-targets";
import { BulkReview } from "@/features/bulk-add/bulk-review";
import { MediaModal } from "@/features/media-modal";
import { useMediaModalState } from "@/features/media-modal/hooks/use-media-modal-state";
import { useHiddenAnime } from "@/queries/hidden-anime";
import { usePublicOptions } from "@/queries/options";
import { providerOverlaysEnabled } from "@/content/browse/browse-card-provider";
import { animeSearchContext } from "./adapter";
import { BrowseActions, type ReviewSelection } from "./browse-actions";

export function AniListOverlays({
	url,
	...props
}: BrowseOverlaysProps & { url: string; navigation?: AbortSignal }) {
	const context = animeSearchContext(new URL(url));
	return context ? (
		<AnimeSearch context={context} key={context} {...props} />
	) : (
		<BrowseOverlays {...props} />
	);
}

function AnimeSearch({
	adapter,
	portalContainer,
	context,
	navigation,
}: BrowseOverlaysProps & { context: string; navigation?: AbortSignal }) {
	const { data: publicOptions } = usePublicOptions();
	const { data: hidden, isError, refetch } = useHiddenAnime();
	const targets = useBrowseCardTargets(adapter, true);
	const [review, setReview] = useState<ReviewSelection | null>(null);
	const match = useMediaModalState();
	const results = useMemo(
		() => targets.filter(({ parsed }) => parsed.resultGrid),
		[targets],
	);
	const visible = useMemo(() => {
		if (!hidden || isError || !providerOverlaysEnabled(publicOptions))
			return [];
		return targets.filter(
			({ parsed }) =>
				!parsed.resultGrid ||
				parsed.anilistId === undefined ||
				!hidden[parsed.anilistId],
		);
	}, [hidden, isError, publicOptions, targets]);
	return (
		<>
			<ProviderOverlays
				adapter={adapter}
				portalContainer={portalContainer}
				publicOptions={publicOptions}
				targets={visible}
			/>
			{isError && (
				<div
					className="fixed right-4 bottom-4 rounded-lg bg-bg-primary p-3 text-text-primary"
					role="alert"
				>
					Could not load hidden anime.{" "}
					<button type="button" onClick={() => void refetch()}>
						Retry
					</button>
				</div>
			)}
			{hidden && !isError && (
				<BrowseActions
					targets={results}
					hidden={hidden}
					portalContainer={portalContainer}
					inactive={review !== null}
					onReview={setReview}
					seerrPreview={
						publicOptions?.seerr.authMode === "session" &&
						publicOptions.seerr.isConfigured &&
						publicOptions.ui.browseCards.seerr.enabled
					}
				/>
			)}
			{review && (
				<BulkReview
					navigation={navigation}
					context={context}
					onRetryHidden={() => void refetch()}
					sources={review.sources}
					destination={review.destination}
					container={portalContainer}
					hidden={isError ? undefined : hidden}
					onClose={() => setReview(null)}
					onMatch={(source, provider) =>
						match.open({
							kind: "provider",
							provider,
							initialView: "mapping",
							source: { source: "anilist", id: source.anilistId },
							openSource: "content",
							metadataHint: {
								title: source.title,
								format: source.format,
								coverImage: source.coverImage ?? null,
							},
						})
					}
				/>
			)}
			{match.launch && (
				<MediaModal
					key={match.launch.key}
					state={match.launch.state}
					onClose={match.launch.close}
					container={portalContainer}
				/>
			)}
		</>
	);
}
