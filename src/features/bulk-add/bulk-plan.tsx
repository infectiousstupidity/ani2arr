import { useRef, useState } from "react";
import type { AniListId } from "@/anilist/types";
import {
	getProviderExternalIdLabel,
	getProviderLabel,
} from "@/providers/provider-labels";
import type { Provider } from "@/providers/types";
import { useBulkPreview } from "@/queries/bulk-add";
import type {
	BulkOperation,
	BulkPreview,
	BulkRow,
	BulkSource,
} from "@/rpc/bulk";
import { openOptionsPage } from "@/rpc/runtime-messages";
import Button from "@/shared/ui/primitives/button";
import { useBulkFilters } from "./bulk-filters";

interface PlanProps {
	sources: BulkSource[];
	hiddenCount: number;
	hiddenIds: string | undefined;
	closedTargets: Set<string>;
	onMatch: (source: BulkSource, provider: Provider) => void;
	singleStep: boolean;
	onConfirm: (operations: BulkOperation[]) => void;
	onBack: () => void;
}

function groupTitles(
	sources: Map<AniListId, BulkSource>,
	preview: BulkPreview,
	closedTargets: Set<string>,
	excluded: Set<AniListId>,
	automatic: boolean,
	search: boolean,
) {
	const groups = new Map<string, BulkOperation>();
	const counts = { included: 0, existing: 0, blocked: 0, excluded: 0 };
	const titles = preview.rows.map((row) => {
		const source = sources.get(row.anilistId)!;
		const { provider, externalId } = row;
		const destination = preview.destinations.find(
			(d) => d.provider === provider,
		);
		const key = `${provider}:${externalId}`;
		let reason = row.reason;
		let status: keyof typeof counts;
		if (row.status === "existing") {
			status = "existing";
		} else if (
			row.status !== "ready" ||
			!row.origin ||
			!provider ||
			!externalId ||
			!destination?.revision ||
			closedTargets.has(key)
		) {
			status = "blocked";
			reason ??= closedTargets.has(key)
				? "Already covered or awaiting verification in this report."
				: "Check the match and destination settings.";
		} else if (
			excluded.has(source.anilistId) ||
			(row.origin === "auto" && !automatic)
		) {
			status = "excluded";
		} else {
			status = "included";
			const operation: BulkOperation = groups.get(key) ?? {
				provider,
				externalId,
				revision: destination.revision,
				sources: [],
				search,
				allowAutomatic: false,
			};
			operation.sources.push({ ...source, origin: row.origin });
			operation.allowAutomatic ||= row.origin === "auto";
			groups.set(key, operation);
		}
		counts[status]++;
		return { source, row, key, status, reason };
	});
	return { titles, counts, groups };
}

const statusLabels = {
	included: "Included",
	excluded: "Excluded",
	existing: "In library",
	blocked: "Needs review",
};

function Mapping({
	row,
	source,
	onMatch,
}: {
	row: BulkRow;
	source: BulkSource;
	onMatch: PlanProps["onMatch"];
}) {
	const { provider, externalId } = row;
	if (!provider) return null;
	return (
		<div className="flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
			{getProviderLabel(provider)}{" "}
			{externalId && `· ${getProviderExternalIdLabel(provider)} ${externalId}`}
			{row.origin === "auto" && " · Automatic match"}
			{row.status !== "existing" && (
				<button
					className="cursor-pointer underline focus-visible:bg-bg-tertiary"
					type="button"
					aria-label={`Match ${source.title}`}
					onClick={() => onMatch(source, provider)}
				>
					Match individually
				</button>
			)}
		</div>
	);
}

function confirmationCopy(count: number, singleStep: boolean) {
	if (singleStep && count > 1)
		return {
			label: "Add first of " + count,
			note: "This browser requires separate confirmation for each addition. Review remaining items to continue.",
		};
	return {
		label: "Add " + count + (count === 1 ? " item" : " items"),
		note: "",
	};
}
export function BulkPlan({
	sources,
	hiddenCount,
	hiddenIds,
	closedTargets,
	onMatch,
	singleStep,
	onConfirm,
	onBack,
}: PlanProps) {
	const [excluded, setExcluded] = useState(new Set<AniListId>());
	const [searchFor, setSearchFor] = useState<BulkPreview | null>(null);
	const [automaticFor, setAutomaticFor] = useState<BulkPreview | null>(null);
	const refreshButton = useRef<HTMLButtonElement>(null);
	const [needsRefresh, setNeedsRefresh] = useState(false);
	const preview = useBulkPreview(sources, hiddenIds, !needsRefresh);
	const data =
		hiddenIds !== undefined &&
		!preview.isError &&
		!preview.isFetching &&
		!needsRefresh
			? preview.data
			: undefined;
	// Never carry consent over to a changed plan.
	const search = searchFor === data;
	const automatic = automaticFor === data;
	const { controls, matches, unverified, filteredCount } = useBulkFilters(
		data?.rows ?? [],
	);
	const byId = new Map(sources.map((source) => [source.anilistId, source]));
	const plan =
		data &&
		groupTitles(
			byId,
			{ ...data, rows: matches },
			closedTargets,
			excluded,
			automatic,
			search,
		);
	const count = plan?.groups.size ?? 0;
	const confirmation = confirmationCopy(count, singleStep);

	function pendingMessage() {
		if (hiddenIds === undefined)
			return "Restore access to hidden settings before continuing.";
		if (sources.length === 0) return "No visible titles to review.";
		if (needsRefresh)
			return "Refresh review after matching to check the latest targets.";
		if (preview.isError)
			return "Could not check every title. Refresh review before adding.";
		return "Checking matches and library snapshots…";
	}

	function refresh() {
		setAutomaticFor(null);
		setSearchFor(null);
		setNeedsRefresh(false);
		void preview.refetch();
	}

	function match(source: BulkSource, provider: Provider) {
		refreshButton.current?.focus();
		setNeedsRefresh(true);
		onMatch(source, provider);
	}

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-2 pb-3">
				<p role="status">
					{sources.length + hiddenCount} selected · {hiddenCount} hidden
					{filteredCount > 0 && ` · ${filteredCount} filtered out`}
					{unverified.length > 0 && ` · ${unverified.length} unverified`}
					{plan &&
						` · ${plan.counts.included} included · ${plan.counts.existing} in library · ${plan.counts.blocked} need review · ${plan.counts.excluded} excluded · ${count} to add`}
				</p>
				<Button
					size="sm"
					variant="outline"
					disabled={
						hiddenIds === undefined ||
						sources.length === 0 ||
						preview.isFetching
					}
					ref={refreshButton}
					onClick={refresh}
				>
					Refresh review
				</Button>
			</div>
			{plan && controls}
			{!plan || !data ? (
				<p className="py-6" role="status">
					{pendingMessage()}
				</p>
			) : (
				<div className="grid min-h-36 gap-4 overflow-y-auto overscroll-contain md:grid-cols-[3fr_2fr] md:overflow-hidden">
					<ul className="divide-y divide-border-primary md:overflow-y-auto">
						{plan.titles.map(({ source, row, key, status, reason }) => {
							const group = plan.groups.get(key);
							const other = group?.sources.find(
								(item) => item.anilistId !== source.anilistId,
							);
							return (
								<li
									className="flex items-center gap-3 py-3 pr-2"
									key={source.anilistId}
								>
									<input
										type="checkbox"
										className="size-4 shrink-0 accent-accent-primary"
										aria-label={`Include ${source.title}`}
										checked={status === "included"}
										disabled={
											status === "blocked" ||
											status === "existing" ||
											(row.origin === "auto" && !automatic)
										}
										onChange={(event) => {
											const next = new Set(excluded);
											if (event.target.checked) next.delete(source.anilistId);
											else next.add(source.anilistId);
											setExcluded(next);
										}}
									/>
									<div className="h-14 w-10 shrink-0 overflow-hidden rounded-md bg-bg-tertiary">
										{source.coverImage && (
											<img
												src={source.coverImage}
												referrerPolicy="no-referrer"
												alt=""
												loading="lazy"
												className="size-full object-cover"
											/>
										)}
									</div>
									<div className="min-w-0 flex-1 wrap-anywhere">
										<div className="flex flex-wrap items-baseline justify-between gap-x-2">
											<strong>{source.title}</strong>
											<span className="text-xs">{statusLabels[status]}</span>
										</div>
										<p className="text-xs text-text-secondary">
											{row.format?.replace("_", " ") ?? "Unknown format"} ·{" "}
											{row.seasonYear ?? "Unknown year"}
										</p>
										<Mapping source={source} row={row} onMatch={match} />
										{reason && <p>{reason}</p>}
										{other && (
											<p className="text-xs">
												{status === "included"
													? "Grouped with"
													: "Still included via"}{" "}
												{other.title}
											</p>
										)}
									</div>
								</li>
							);
						})}
						{unverified.map(({ anilistId, format, seasonYear }) => (
							<li key={anilistId} className="py-3 pr-2 wrap-anywhere">
								<strong>{byId.get(anilistId)!.title}</strong>
								<p className="text-xs text-text-secondary">
									Unverified · {format?.replace("_", " ") ?? "Unknown format"} ·{" "}
									{seasonYear ?? "Unknown year"} · Not included
								</p>
							</li>
						))}
						{filteredCount === sources.length && (
							<li>No titles match these filters.</li>
						)}
					</ul>
					<aside className="space-y-3 rounded-xl bg-bg-secondary p-4 wrap-anywhere md:overflow-y-auto">
						<div className="flex items-center justify-between">
							<h3 className="font-semibold">Destinations</h3>
							<Button
								variant="outline"
								size="sm"
								onClick={() => openOptionsPage()}
							>
								Settings
							</Button>
						</div>
						{data.destinations.map(({ provider, summary }) => (
							<div key={provider}>
								<strong>{getProviderLabel(provider)}</strong>
								<p>{summary}</p>
								<p className="text-xs text-text-secondary">
									{provider === "sonarr"
										? "Adds the series, not just the selected installment. Monitoring may include hidden installments."
										: "No collection monitoring for this run."}
								</p>
							</div>
						))}
						{data.rows.some(
							(row) => row.origin === "auto" && row.status === "ready",
						) && (
							<label className="block">
								<input
									type="checkbox"
									checked={automatic}
									onChange={(event) =>
										setAutomaticFor(event.target.checked ? data : null)
									}
								/>{" "}
								Include automatic matches
							</label>
						)}
						<label className="block">
							<input
								type="checkbox"
								checked={search}
								onChange={(event) =>
									setSearchFor(event.target.checked ? data : null)
								}
							/>{" "}
							Search after adding
						</label>
						<p className="text-xs text-text-secondary">
							Only missing episodes and movies on monitored items. Search off
							does not disable monitoring. Saved settings stay unchanged.
						</p>
					</aside>
				</div>
			)}
			<footer className="flex flex-wrap items-center justify-end gap-2 pt-4">
				<p className="mr-auto max-w-[480px] text-xs text-text-secondary">
					Library estimates are checked again before each add. No edits to
					existing entries. Keep this tab open. Closing stops future work, not
					an add already sent. {confirmation.note}
				</p>
				<Button variant="secondary" onClick={onBack}>
					Back
				</Button>
				<Button
					disabled={!count}
					onClick={() =>
						plan && preview.isCurrent() && onConfirm([...plan.groups.values()])
					}
				>
					{confirmation.label}
				</Button>
			</footer>
		</>
	);
}
