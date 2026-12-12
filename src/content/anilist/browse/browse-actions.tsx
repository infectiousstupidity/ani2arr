import { EyeOff } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AniListId } from "@/anilist/types";
import { BROWSE_OVERLAY_CONTAINER_CLASS } from "@/content/browse/types";
import type { BrowseCardTarget } from "@/content/browse/use-browse-card-targets";
import { useOnHide, useSetAnimeHidden } from "@/queries/hidden-anime";
import type { BulkSource } from "@/rpc/bulk";
import Button from "@/shared/ui/primitives/button";

export interface ReviewSelection {
	sources: BulkSource[];
	destination: "library" | "seerr";
}
interface BrowseActionsProps {
	targets: readonly BrowseCardTarget[];
	hidden: Record<number, string>;
	portalContainer: HTMLElement;
	onReview: (selection: ReviewSelection) => void;
	seerrPreview?: boolean;
	inactive?: boolean;
}

function getCards(targets: readonly BrowseCardTarget[]) {
	return targets.flatMap(({ key, parsed }) => {
		const { anilistId, title, format, coverImage, mountTarget } = parsed;
		const card = mountTarget.closest<HTMLElement>(".media-card");
		if (!card || !anilistId) return [];
		const parent = card.parentElement;
		const item =
			parent?.matches(".media-card-wrap") && parent.childElementCount === 1
				? parent
				: card;
		const source: BulkSource = {
			anilistId,
			title,
			format,
			...(coverImage && { coverImage }),
		};
		return [{ key, card, item, source }];
	});
}

// AniList can populate poster URLs after the scan. Read them only on review.
function withLoadedCovers(
	selected: BulkSource[],
	targets: readonly BrowseCardTarget[],
) {
	const covers = new Map(
		targets.map(({ parsed }) => [parsed.anilistId, parsed.mountTarget]),
	);
	return selected.map((source) => {
		const coverImage = covers
			.get(source.anilistId)
			?.querySelector<HTMLImageElement>("img.image")?.src;
		return coverImage?.startsWith(
			"https://s4.anilist.co/file/anilistcdn/media/anime/cover/",
		)
			? { ...source, coverImage }
			: source;
	});
}

function useHiddenMarks(
	cards: ReturnType<typeof getCards>,
	hidden: Record<number, string>,
	revealed: boolean,
) {
	useLayoutEffect(() => {
		if (revealed) return;
		const marked: HTMLElement[] = [];
		// Leave compact slots at each grid's tail. Even a fully hidden page
		// must push the native infinite-scroll sentinel down when appended.
		const gridsWithLaterResults = new Set<HTMLElement | null>();
		for (const { item, source } of cards.toReversed()) {
			const grid = item.parentElement;
			if (hidden[source.anilistId] === undefined) {
				gridsWithLaterResults.add(grid);
				continue;
			}
			item.dataset.a2aHidden = gridsWithLaterResults.has(grid)
				? "collapsed"
				: "tail";
			marked.push(item);
		}
		return () => {
			for (const item of marked) delete item.dataset.a2aHidden;
		};
	}, [cards, hidden, revealed]);
}

function selectionSnapshot(
	cards: ReturnType<typeof getCards>,
	selection: Map<AniListId, BulkSource> | null,
	effectiveHidden: Record<number, string>,
) {
	const selected = selection
		? [...selection.values()].filter(
				(source) => effectiveHidden[source.anilistId] === undefined,
			)
		: [];
	const loaded = new Map<AniListId, BulkSource>();
	const hiddenIds = new Set<AniListId>();
	for (const { source } of cards) {
		if (effectiveHidden[source.anilistId] === undefined) {
			loaded.set(source.anilistId, source);
		} else {
			hiddenIds.add(source.anilistId);
		}
	}

	return { selected, loaded, hiddenIds };
}
export function BrowseActions({
	targets,
	hidden,
	portalContainer,
	onReview,
	seerrPreview,
	inactive = false,
}: BrowseActionsProps) {
	const cards = useMemo(() => getCards(targets), [targets]);
	const [revealed, setRevealed] = useState(false);
	if (
		revealed &&
		!cards.some(({ source }) => hidden[source.anilistId] !== undefined)
	)
		setRevealed(false);
	const [undo, setUndo] = useState<AniListId[]>([]);
	const [selection, setSelection] = useState<Map<AniListId, BulkSource> | null>(
		null,
	);
	const mutation = useSetAnimeHidden();
	const modeButton = useRef<HTMLButtonElement>(null);
	const reviewButton = useRef<HTMLButtonElement>(null);
	const seerrButton = useRef<HTMLButtonElement>(null);
	const reviewing = useRef<ReviewSelection["destination"] | null>(null);
	const pending = mutation.isPending ? mutation.variables : null;
	const effectiveHidden = pending?.title
		? { ...hidden, [pending.anilistId]: pending.title }
		: hidden;
	useHiddenMarks(cards, effectiveHidden, revealed);

	function deselect(anilistId: AniListId) {
		setSelection((previous) => {
			if (!previous?.has(anilistId)) return previous;
			const next = new Map(previous);
			next.delete(anilistId);
			return next;
		});
	}
	useOnHide(deselect);

	// Also prune from snapshots in case a hide predates the subscription.
	if (
		selection &&
		[...selection.keys()].some((id) => hidden[id] !== undefined)
	) {
		setSelection(
			new Map([...selection].filter(([id]) => hidden[id] === undefined)),
		);
	}

	useLayoutEffect(() => {
		if (!inactive && reviewing.current) {
			const review =
				reviewing.current === "seerr"
					? seerrButton.current
					: reviewButton.current;
			reviewing.current = null;
			if (review && !review.disabled) review.focus();
			else modeButton.current?.focus();
		}
	}, [inactive]);

	const selecting = selection !== null;
	useEffect(() => {
		if (!selecting || inactive) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			setSelection(null);
			modeButton.current?.focus();
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [selecting, inactive]);

	async function save(anilistId: AniListId, title: string | null) {
		try {
			await mutation.mutateAsync({ anilistId, title });
			if (title !== null) deselect(anilistId);
			setUndo((previous) => {
				const others = previous.filter((id) => id !== anilistId);
				return title === null ? others : [anilistId, ...others];
			});
		} catch {
			// The watcher remains authoritative on failure; announce the error below.
		}
	}

	if (inactive) return null;
	const { selected, loaded, hiddenIds } = selectionSnapshot(
		cards,
		selection,
		effectiveHidden,
	);
	function review(destination: ReviewSelection["destination"]) {
		reviewing.current = destination;
		onReview({ sources: withLoadedCovers(selected, targets), destination });
	}

	return (
		<>
			{cards.map(({ key, card, source }) => {
				const { anilistId, title } = source;
				const isHidden = hiddenIds.has(anilistId);
				if (isHidden && !revealed) return null;
				return createPortal(
					<div
						className={`${BROWSE_OVERLAY_CONTAINER_CLASS} a2a-browse-actions`}
						onClick={(event) => event.stopPropagation()}
					>
						{selection && !isHidden && (
							<input
								type="checkbox"
								aria-label={`Select ${title}`}
								checked={selection.has(anilistId)}
								onChange={(event) => {
									const next = new Map(selection);
									if (event.currentTarget.checked) next.set(anilistId, source);
									else next.delete(anilistId);
									setSelection(next);
								}}
							/>
						)}
						<button
							type="button"
							aria-label={`${isHidden ? "Restore" : "Hide"} ${title}`}
							title={
								isHidden
									? "Restore to browse"
									: "Hide from browse on this device"
							}
							disabled={mutation.isPending}
							onClick={() => void save(anilistId, isHidden ? null : title)}
						>
							{isHidden ? "Restore" : <EyeOff size={16} aria-hidden="true" />}
						</button>
					</div>,
					card,
					key,
				);
			})}
			{createPortal(
				<section
					aria-label="Ani2arr browse actions"
					className="fixed bottom-4 left-[calc(50%-36px)] z-50 flex max-h-[45vh] w-max max-w-[calc(100vw-88px)] lg:left-1/2 lg:max-w-[95vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 overflow-auto rounded-xl border border-border-primary bg-bg-primary p-2 text-sm text-text-primary shadow-lg [&_button:focus-visible]:underline"
				>
					{mutation.isError && (
						<span role="alert">Could not save hidden titles. Try again.</span>
					)}
					<div
						className="flex max-w-full gap-1 overflow-x-auto empty:hidden"
						aria-live="polite"
					>
						{undo.map(
							(id) =>
								hidden[id] !== undefined && (
									<Button
										type="button"
										key={id}
										size="sm"
										variant="secondary"
										disabled={mutation.isPending}
										onClick={() => void save(id, null)}
									>
										<span className="max-w-[180px] truncate">
											Undo hide · {hidden[id]}
										</span>
									</Button>
								),
						)}
					</div>
					{hiddenIds.size > 0 && (
						<Button
							type="button"
							size="sm"
							variant="secondary"
							aria-pressed={revealed}
							onClick={() => setRevealed(!revealed)}
						>
							{revealed ? "Conceal again" : "Show hidden"} · {hiddenIds.size}
						</Button>
					)}
					<Button
						type="button"
						ref={modeButton}
						size="sm"
						variant="secondary"
						onClick={() => setSelection(selection ? null : new Map())}
					>
						{selection ? "Cancel" : "Select"}
					</Button>
					{selection && (
						<>
							<span role="status">
								{selected.length} selected · {loaded.size} loaded
							</span>
							<Button
								type="button"
								size="sm"
								variant="secondary"
								disabled={loaded.size === 0}
								onClick={() => setSelection(new Map([...selection, ...loaded]))}
							>
								Select loaded
							</Button>
							<Button
								type="button"
								size="sm"
								variant="secondary"
								onClick={() =>
									setSelection(
										new Map([...selection].filter(([id]) => !loaded.has(id))),
									)
								}
							>
								Clear loaded
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								disabled={selected.length === 0}
								onClick={() => setSelection(new Map())}
							>
								Clear selection
							</Button>
							<Button
								type="button"
								ref={reviewButton}
								size="sm"
								disabled={selected.length === 0 || mutation.isPending}
								onClick={() => review("library")}
							>
								{seerrPreview ? "Review library adds · " : "Review "}
								{selected.length} {selected.length === 1 ? "title" : "titles"}
							</Button>
							{seerrPreview && (
								<Button
									type="button"
									ref={seerrButton}
									size="sm"
									variant="secondary"
									disabled={selected.length === 0 || mutation.isPending}
									onClick={() => review("seerr")}
								>
									Preview Seerr
								</Button>
							)}
						</>
					)}
				</section>,
				portalContainer,
			)}
		</>
	);
}
