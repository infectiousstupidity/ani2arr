import { useState } from "react";
import type { AniListId } from "@/anilist/types";
import { useSeerrPreview } from "@/queries/bulk-add";
import type { BulkSource } from "@/rpc/bulk";
import type { SeerrOperation, SeerrPreview } from "@/rpc/seerr-preview";
import Button from "@/shared/ui/primitives/button";
import { useBulkFilters } from "./bulk-filters";

function planRequests(
	{ rows, destination, remaining }: SeerrPreview,
	byId: Map<AniListId, BulkSource>,
	closedTargets: Set<string>,
	excluded: Set<AniListId>,
) {
	const titles = rows.map((row) => {
		const { mediaType, tmdbId, seasons = [], missing = [] } = row;
		const source = byId.get(row.anilistId)!;
		const key = `${mediaType}:${tmdbId}`;
		const closed =
			closedTargets.has(key) ||
			missing.some((season) => closedTargets.has(key + ":" + season));
		const ready =
			row.status === "ready" &&
			!closed &&
			tmdbId &&
			((mediaType === "movie" &&
				seasons.length === 0 &&
				missing.length === 0) ||
				(mediaType === "tv" &&
					missing.length > 0 &&
					missing.every((n) => seasons.includes(n))));
		const contribution =
			ready && !excluded.has(row.anilistId)
				? {
						key,
						mediaType,
						tmdbId,
						required: row.required,
						source: { ...source, seasons, missing },
					}
				: null;
		let reason = row.reason;
		if (closed) reason = "Already handled in this report. Check Seerr.";
		else if (!ready && row.status !== "existing")
			reason ??= "Unverified target or season mapping.";
		return { row, title: source.title, reason, ready, contribution };
	});
	const selected = titles.flatMap(({ contribution }) => contribution ?? []);
	const groups = Map.groupBy(selected, (item) => item.key);
	let movie = 0;
	let tv = 0;
	const requests = [...groups].map(([key, group]) => {
		const { mediaType, tmdbId } = group[0]!;
		const sources = group.map((item) => item.source);
		const missing = new Set(sources.flatMap((source) => source.missing));
		const incomplete = group.find(
			({ required }) =>
				required &&
				(required.length !== missing.size ||
					required.some((season) => !missing.has(season))),
		)?.required;
		const seasons = [...missing].toSorted((a, b) => a - b);
		if (mediaType === "movie") movie++;
		else if (!incomplete) tv += seasons.length;
		return { key, mediaType, tmdbId, sources, seasons, incomplete };
	});
	const canRequestAll =
		destination?.server &&
		destination.requester &&
		destination.revision &&
		remaining &&
		(remaining.movie === null || movie <= remaining.movie) &&
		(remaining.tv === null || tv <= remaining.tv) &&
		!requests.some((request) => request.incomplete);
	const outstanding = { movie, tv };
	const operations: SeerrOperation[] = canRequestAll
		? requests.map(({ mediaType, tmdbId, sources, seasons }) => {
				const budget = { ...outstanding };
				if (mediaType === "movie") outstanding.movie--;
				else outstanding.tv -= seasons.length;
				return { destination, mediaType, tmdbId, sources, seasons, budget };
			})
		: [];
	return { titles, included: selected.length, requests, movie, tv, operations };
}

function Quota({
	label,
	count,
	remaining,
}: {
	label: string;
	count: number;
	remaining: number | null;
}) {
	return (
		<p>
			{label}: {count} selected · {remaining ?? "Unlimited"} remaining
			{remaining !== null && count > remaining && (
				<strong className="block">Over quota. Exclude titles to fit.</strong>
			)}
		</p>
	);
}

function RequestSummary({
	preview: { destination, remaining },
	plan,
	firstOnly,
}: {
	preview: SeerrPreview;
	plan: ReturnType<typeof planRequests>;
	firstOnly: boolean;
}) {
	return (
		<aside
			tabIndex={0}
			aria-label="Grouped requests and quota"
			className="space-y-2 rounded-xl bg-bg-secondary p-4 wrap-anywhere md:overflow-y-auto"
		>
			<h3 className="font-semibold">Standard requests · Quota estimate</h3>
			{destination ? (
				<p>
					Seerr: {destination.server}
					<br />
					Verified requester: {destination.requester}
				</p>
			) : (
				<p>Destination and requester not verified.</p>
			)}
			{remaining ? (
				<>
					<Quota
						label="Movies"
						count={plan.movie}
						remaining={remaining.movie}
					/>
					<Quota
						label="Eligible TV seasons"
						count={plan.tv}
						remaining={remaining.tv}
					/>
				</>
			) : (
				<p>Quota not checked.</p>
			)}
			<ul className="divide-y divide-border-primary">
				{plan.requests.map(
					({ key, mediaType, tmdbId, sources, seasons, incomplete }, index) => (
						<li key={key} className="py-2">
							<strong>
								{firstOnly && index === 0 && "First request · "}
								{mediaType === "movie" ? "Movie" : "TV"} · TMDB {tmdbId}
							</strong>
							<p>{sources.map((source) => source.title).join(" · ")}</p>
							{mediaType === "tv" && (
								<p>Missing seasons: {seasons.join(", ")}</p>
							)}
							{incomplete && (
								<p>
									Blocked: Seerr requires the whole series (seasons{" "}
									{incomplete.join(", ")}). No seasons were added to your
									selection.
								</p>
							)}
						</li>
					),
				)}
			</ul>
		</aside>
	);
}

export function SeerrPlan({
	sources,
	hiddenIds,
	closedTargets,
	singleStep,
	onConfirm,
}: {
	sources: BulkSource[];
	hiddenIds: string | undefined;
	closedTargets: Set<string>;
	singleStep: boolean;
	onConfirm: (operations: SeerrOperation[]) => void;
}) {
	const [excluded, setExcluded] = useState(new Set<AniListId>());
	const preview = useSeerrPreview(sources, hiddenIds);
	const data =
		hiddenIds !== undefined && !preview.isFetching && !preview.isError
			? preview.data
			: undefined;
	const filters = useBulkFilters(data?.rows ?? []);
	if (sources.length === 0)
		return <p role="status">No visible titles left to review.</p>;
	if (hiddenIds === undefined) return null;
	const byId = new Map(sources.map((source) => [source.anilistId, source]));
	const plan = planRequests(
		{ ...data, rows: filters.matches },
		byId,
		closedTargets,
		excluded,
	);
	const count = plan.requests.length;
	const firstOnly = singleStep && count > 1;

	function confirm() {
		if (plan.operations.length > 0 && preview.isCurrent())
			onConfirm(plan.operations);
	}

	return (
		<>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<p role="status">
					{data && (
						<>
							{plan.included} included · {plan.titles.length - plan.included}{" "}
							excluded · {filters.filteredCount} filtered out ·{" "}
							{filters.unverified.length} unverified
						</>
					)}
				</p>
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={preview.isFetching}
					onClick={() => void preview.refetch()}
				>
					Refresh preview
				</Button>
			</div>
			{preview.isError && (
				<p role="alert">
					Could not verify Seerr. Check that you’re signed in to Seerr 3.5.2
					with the configured account, then refresh.
				</p>
			)}
			{preview.isFetching && (
				<p role="status">Checking Seerr coverage and quota…</p>
			)}
			{data && (
				<>
					{filters.controls}
					<div className="grid min-h-36 gap-4 overflow-y-auto overscroll-contain md:grid-cols-[3fr_2fr] md:overflow-hidden">
						<ul
							tabIndex={0}
							aria-label="Seerr titles"
							className="divide-y divide-border-primary md:overflow-y-auto"
						>
							{plan.titles.map((item) => {
								const { row, title, reason, ready, contribution } = item;
								const {
									anilistId: id,
									mediaType,
									tmdbId,
									seasons,
									status,
								} = row;
								return (
									<li key={id} className="flex items-center gap-3 py-3 pr-2">
										<input
											type="checkbox"
											className="size-4 shrink-0 accent-accent-primary"
											aria-label={"Include " + title}
											disabled={!ready}
											checked={contribution !== null}
											onChange={(event) => {
												const next = new Set(excluded);
												if (event.target.checked) next.delete(id);
												else next.add(id);
												setExcluded(next);
											}}
										/>
										<div className="min-w-0 wrap-anywhere">
											<strong>{title}</strong>
											{tmdbId && mediaType && (
												<p className="text-xs text-text-secondary">
													{mediaType === "tv" ? "TV" : "Movie"} · TMDB {tmdbId}
													{seasons?.length
														? " · Mapped seasons: " + seasons.join(", ")
														: ""}
												</p>
											)}
											{status === "existing" && <p>Already covered in Seerr</p>}
											{reason && <p>{reason}</p>}
										</div>
									</li>
								);
							})}
							{filters.unverified.map((row) => (
								<li key={row.anilistId} className="py-3 wrap-anywhere">
									{byId.get(row.anilistId)!.title} · Unverified filter values
								</li>
							))}
						</ul>
						<RequestSummary preview={data} plan={plan} firstOnly={firstOnly} />
					</div>
					<footer className="flex flex-wrap items-center justify-end gap-2 pt-4">
						<p className="mr-auto max-w-[480px] text-xs text-text-secondary">
							Shared seasons count once. Coverage and quota are checked before
							each request. Closing stops future requests, not a request already
							sent.{" "}
							{firstOnly &&
								"This browser requires separate confirmation for each request."}
						</p>
						<Button
							type="button"
							disabled={plan.operations.length === 0}
							onClick={confirm}
						>
							{firstOnly
								? `Request first of ${count}`
								: `Request ${count} ${count === 1 ? "item" : "items"}`}
						</Button>
					</footer>
				</>
			)}
		</>
	);
}
