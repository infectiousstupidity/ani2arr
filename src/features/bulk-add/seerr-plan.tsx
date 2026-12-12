import { useState } from "react";
import type { AniListId } from "@/anilist/types";
import { useSeerrPreview } from "@/queries/bulk-add";
import type { BulkSource } from "@/rpc/bulk";
import type { SeerrPreview, SeerrPreviewRow } from "@/rpc/seerr-preview";
import Button from "@/shared/ui/primitives/button";
import { useBulkFilters } from "./bulk-filters";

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
	rows,
	remaining,
}: {
	rows: SeerrPreviewRow[];
	remaining: SeerrPreview["remaining"];
}) {
	if (!remaining) return <p>Quota not checked. No matched titles to review.</p>;
	const groups = Map.groupBy(rows, (row) => row.mediaType + ":" + row.tmdbId);
	let movies = 0;
	let seasons = 0;
	const requests = [...groups].map(([key, group]) => {
		const { mediaType, tmdbId } = group[0]!;
		const missing = new Set(group.flatMap((row) => row.missing ?? []));
		const incomplete = group.some((row) =>
			row.required?.some((season) => !missing.has(season)),
		);
		if (mediaType === "movie") movies++;
		else if (!incomplete) seasons += missing.size;
		return (
			<li key={key} className="py-2">
				<strong>
					{mediaType === "movie" ? "Movie" : "TV"} · TMDB {tmdbId}
				</strong>
				{mediaType === "tv" && (
					<p>
						Missing seasons: {[...missing].toSorted((a, b) => a - b).join(", ")}
					</p>
				)}
				{incomplete && (
					<p>
						Blocked: Seerr requires the whole series. No seasons were added to
						your selection.
					</p>
				)}
			</li>
		);
	});
	return (
		<aside
			tabIndex={0}
			aria-label="Grouped requests and quota"
			className="space-y-2 rounded-xl bg-bg-secondary p-4 wrap-anywhere md:overflow-y-auto"
		>
			<h3 className="font-semibold">Standard requests · Quota estimate</h3>
			<Quota label="Movies" count={movies} remaining={remaining.movie} />
			<Quota
				label="Eligible TV seasons"
				count={seasons}
				remaining={remaining.tv}
			/>
			<ul className="divide-y divide-border-primary">{requests}</ul>
		</aside>
	);
}

export function SeerrPlan({
	sources,
	hiddenIds,
}: {
	sources: BulkSource[];
	hiddenIds: string | undefined;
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
	const titles = new Map(
		sources.map((source) => [source.anilistId, source.title]),
	);
	const selected = filters.matches.filter(
		(row) => row.status === "ready" && !excluded.has(row.anilistId),
	);
	return (
		<>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<p role="status">
					{data && (
						<>
							{selected.length} included · {filters.filteredCount} filtered out
							· {filters.unverified.length} unverified
						</>
					)}
				</p>
				<Button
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
							{filters.matches.map((row) => {
								const {
									anilistId: id,
									mediaType,
									tmdbId,
									seasons,
									status,
								} = row;
								const title = titles.get(id);
								return (
									<li key={id} className="flex items-center gap-3 py-3 pr-2">
										<input
											type="checkbox"
											className="size-4 shrink-0 accent-accent-primary"
											aria-label={"Include " + title}
											disabled={status !== "ready"}
											checked={status === "ready" && !excluded.has(id)}
											onChange={(event) => {
												const next = new Set(excluded);
												if (event.target.checked) next.delete(id);
												else next.add(id);
												setExcluded(next);
											}}
										/>
										<div className="min-w-0 wrap-anywhere">
											<strong>{title}</strong>
											{tmdbId && (
												<p className="text-xs text-text-secondary">
													{mediaType === "tv" ? "TV" : "Movie"} · TMDB {tmdbId}
													{seasons?.length
														? " · Mapped seasons: " + seasons.join(", ")
														: ""}
												</p>
											)}
											{status === "existing" && <p>Already covered in Seerr</p>}
											{row.reason && <p>{row.reason}</p>}
										</div>
									</li>
								);
							})}
							{filters.unverified.map((row) => (
								<li key={row.anilistId} className="py-3 wrap-anywhere">
									{titles.get(row.anilistId)} · Unverified filter values
								</li>
							))}
						</ul>
						<RequestSummary rows={selected} remaining={data.remaining} />
					</div>
					<p className="pt-4 text-xs text-text-secondary">
						Shared seasons count once. This is an estimate. Use individual title
						actions to match or request in Seerr.
					</p>
				</>
			)}
		</>
	);
}
