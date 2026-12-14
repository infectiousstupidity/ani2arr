import { useQueryClient } from "@tanstack/react-query";
import type { SeerrOperation, SeerrResult } from "@/rpc/seerr-preview";
import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect, useRef, useState } from "react";
import type { AniListId } from "@/anilist/types";
import {
	getProviderExternalIdLabel,
	getProviderLabel,
} from "@/providers/provider-labels";
import type { Provider } from "@/providers/types";
import { useOnHide } from "@/queries/hidden-anime";
import {
	addBulkTarget,
	getBulkPreview,
	submitSeerrTarget,
} from "@/queries/bulk-add";
import type { BulkOperation, BulkResult, BulkSource } from "@/rpc/bulk";
import Button from "@/shared/ui/primitives/button";
import { SeerrPlan } from "./seerr-plan";
import { BulkPlan } from "./bulk-plan";

interface BulkReviewProps {
	destination?: "seerr" | "library";
	sources: BulkSource[];
	hidden: Record<number, string> | undefined;
	context?: string;
	navigation?: AbortSignal | undefined;
	onRetryHidden?: () => void;
	container: HTMLElement;
	onClose: () => void;
	onMatch: (source: BulkSource, provider: Provider) => void;
}

type Operation = BulkOperation | SeerrOperation;
interface Attempt {
	operation: Operation;
	sources: BulkSource[];
	result?: BulkResult | SeerrResult;
}
function startAttempts(operations: Operation[], attempts: Attempt[]) {
	// Keep other outcomes, even when only a subset of failures is retried.
	const included = new Set(
		operations.flatMap((operation) =>
			operation.sources.map((source) => source.anilistId),
		),
	);
	const next: Attempt[] = operations.map((operation) => ({
		operation,
		sources: operation.sources,
	}));
	for (const attempt of attempts) {
		const sources = attempt.sources.filter(
			(source) => !included.has(source.anilistId),
		);
		if (sources.length > 0) next.push({ ...attempt, sources });
	}
	return next;
}
function targetKey(operation: Operation) {
	return "provider" in operation
		? operation.provider + ":" + operation.externalId
		: operation.mediaType + ":" + operation.tmdbId;
}

function handledTargets(attempts: Attempt[]) {
	const closedTargets = new Set<string>();
	for (const { operation, result } of attempts) {
		if (!result || result.status === "failed" || result.status === "review")
			continue;
		const key = targetKey(operation);
		if (
			"mediaType" in operation &&
			operation.mediaType === "tv" &&
			result.status !== "uncertain"
		) {
			for (const season of operation.seasons)
				closedTargets.add(key + ":" + season);
		} else closedTargets.add(key);
	}
	return closedTargets;
}

function OperationDetails({
	operation,
	result,
}: Pick<Attempt, "operation" | "result">) {
	if ("provider" in operation)
		return (
			<p className="text-xs text-text-secondary">
				{getProviderLabel(operation.provider)} ·{" "}
				{getProviderExternalIdLabel(operation.provider)} {operation.externalId}
			</p>
		);
	return (
		<div className="text-xs text-text-secondary">
			<p>
				{operation.destination.server} · {operation.destination.requester} ·{" "}
				{operation.mediaType === "tv" ? "TV" : "Movie"} · TMDB{" "}
				{operation.tmdbId}
				{operation.seasons.length > 0 &&
					" · Reviewed seasons: " + operation.seasons.join(", ")}
			</p>
			{result && "requestId" in result && (
				<p>
					Request #{result.requestId}
					{result.created?.length
						? " · Created seasons: " + result.created.join(", ")
						: ""}
				</p>
			)}
			{result && "covered" in result && result.covered?.length ? (
				<p>Already covered: {result.covered.join(", ")}</p>
			) : null}
		</div>
	);
}

const labels = {
	added: "Added",
	pending: "Pending approval",
	approved: "Approved",
	covered: "Covered",
	existing: "Covered",
	review: "Needs review",
	failed: "Failed",
	uncertain: "Uncertain",
	remaining: "Not attempted",
};

const recovery = {
	failed: "Review failures",
	remaining: "Review remaining",
	review: "Review changes",
};
type Phase =
	| "Requesting"
	| "Adding"
	| "Stopping"
	| "Stopped"
	| "Paused"
	| "Finished";

function RunReport({
	attempts,
	phase,
	total,
	removed,
	onStop,
	onReview,
	onCovered,
}: {
	attempts: Attempt[];
	phase: Phase;
	total: number;
	removed: Set<AniListId>;
	onStop: () => void;
	onReview: (sources: BulkSource[]) => void;
	onCovered: (covered: Attempt[]) => void;
}) {
	const [checking, setChecking] = useState(false);
	const [notice, setNotice] = useState("");
	const running = ["Adding", "Requesting", "Stopping"].includes(phase);
	const seerr = attempts.some((a) => "mediaType" in a.operation);
	const finished = attempts
		.slice(0, total)
		.filter((item) => item.result).length;
	const uncertain = attempts.filter(
		(item) => item.result?.status === "uncertain",
	);
	const toCheck = uncertain
		.flatMap((item) => item.sources)
		.filter((source) => !removed.has(source.anilistId));

	async function check() {
		setChecking(true);
		try {
			const { rows, destinations } = await getBulkPreview(toCheck);
			const covered = uncertain.filter(
				({ operation }) =>
					"provider" in operation &&
					destinations.some(
						(d) =>
							d.provider === operation.provider &&
							d.revision === operation.revision,
					) &&
					rows.some(
						(row) =>
							row.provider === operation.provider &&
							row.externalId === operation.externalId &&
							row.status === "existing",
					),
			);
			onCovered(covered);
			setNotice(
				covered.length === uncertain.length
					? "Found in library. This does not prove which request added it."
					: "Coverage not confirmed for all adds. Verify manually in the original library.",
			);
		} catch {
			setNotice(
				"Could not check coverage. Verify manually in the original library.",
			);
		} finally {
			setChecking(false);
		}
	}

	return (
		<>
			<p role="status">
				{phase} · {finished} of {total} finished. {notice}
			</p>
			<progress
				className="my-3 h-2 w-full accent-accent-primary"
				aria-label="Operations finished"
				value={finished}
				max={total}
			/>
			<ul className="min-h-0 divide-y divide-border-primary overflow-y-auto overscroll-contain">
				{attempts.map(({ operation, result, sources }, index) => {
					const titles = sources
						.filter((source) => !removed.has(source.anilistId))
						.map((source) => source.title);
					return (
						<li
							className="py-3 pr-2 wrap-anywhere"
							key={targetKey(operation) + ":" + index}
						>
							{index === total && (
								<h3 className="mb-3 font-semibold">Earlier results</h3>
							)}
							<div className="flex flex-wrap justify-between gap-2">
								<strong>{titles.join(" · ") || "Hidden title"}</strong>
								<span>
									{running && index === finished
										? "In progress"
										: labels[result?.status ?? "remaining"]}
								</span>
							</div>
							{titles.length === sources.length && (
								<OperationDetails
									operation={operation}
									{...(result && { result })}
								/>
							)}
							{titles.length === sources.length && result?.message && (
								<p>{result.message}</p>
							)}
						</li>
					);
				})}
			</ul>
			<footer className="flex flex-wrap items-center justify-end gap-2 pt-4">
				{running ? (
					<>
						<p className="mr-auto">
							The current operation may finish. Closing loses this report.
						</p>
						<Button
							variant="destructive"
							disabled={phase === "Stopping"}
							onClick={onStop}
						>
							Stop remaining
						</Button>
					</>
				) : (
					<>
						{uncertain.length > 0 && seerr && (
							<p>
								Check uncertain results in Seerr. They cannot be retried here.
							</p>
						)}
						{uncertain.length > 0 && !seerr && (
							<>
								<p className="w-full">
									Verify uncertain adds in the library. They cannot be retried
									here.
								</p>
								<Button
									disabled={checking || toCheck.length === 0}
									variant="outline"
									onClick={() => void check()}
								>
									Check uncertain
								</Button>
							</>
						)}
						{(["failed", "remaining", "review"] as const).map((status) => {
							const sources = attempts
								.filter(
									(item) => (item.result?.status ?? "remaining") === status,
								)
								.flatMap((item) => item.sources)
								.filter((source) => !removed.has(source.anilistId));
							return sources.length > 0 ? (
								<Button
									key={status}
									disabled={checking}
									variant="secondary"
									onClick={() => onReview(sources)}
								>
									{recovery[status]}
								</Button>
							) : null;
						})}
					</>
				)}
			</footer>
		</>
	);
}

// Radix checks document.activeElement, which is the host in a closed shadow root.
function wrapReviewFocus(event: React.KeyboardEvent<HTMLDivElement>) {
	if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey)
		return;
	const controls = [
		...event.currentTarget.querySelectorAll<HTMLElement>(
			"button:not([disabled]), input:not([disabled]), [tabindex='0']",
		),
	];
	const first = controls[0];
	const last = controls.at(-1);
	const atStart =
		event.target === first ||
		event.target === event.currentTarget.querySelector("h2");
	if (event.shiftKey ? atStart : event.target === last) {
		event.preventDefault();
		(event.shiftKey ? last : first)?.focus();
	}
}
function currentContext() {
	return location.pathname + location.search;
}

export function BulkReview({
	destination,
	context,
	navigation,
	onRetryHidden,
	sources,
	hidden,
	container,
	onClose,
	onMatch,
}: BulkReviewProps) {
	const client = useQueryClient();
	const [scope, setScope] = useState<BulkSource[] | null>(() => [
		...new Map(sources.map((source) => [source.anilistId, source])).values(),
	]);
	const [removed, setRemoved] = useState(new Set<AniListId>());
	const newlyHidden = sources.filter(
		(source) =>
			hidden &&
			Object.hasOwn(hidden, source.anilistId) &&
			!removed.has(source.anilistId),
	);
	if (newlyHidden.length > 0)
		setRemoved(
			new Set([...removed, ...newlyHidden.map((source) => source.anilistId)]),
		);
	const [attempts, setAttempts] = useState<Attempt[]>([]);
	const [total, setTotal] = useState(0);
	const [phase, setPhase] = useState<Phase>("Finished");
	const active = useRef(false);
	const stop = useRef(false);
	useOnHide((id) => {
		stop.current = true;
		if (sources.some((s) => s.anilistId === id))
			setRemoved((prev) => new Set(prev).add(id));
	});
	const heading = useRef<HTMLHeadingElement>(null);
	// Even a title outside the selection may share a target with this plan.
	const hiddenIds = hidden && Object.keys(hidden).join(",");
	// Polling cannot observe every SPA round trip. Require a fresh user action per send on those browsers.
	const singleStep =
		typeof globalThis.navigation?.addEventListener !== "function";
	const [initialContext] = useState(() => context ?? currentContext());

	useLayoutEffect(() => {
		function leave() {
			stop.current = true;
		}
		window.addEventListener("pagehide", leave);
		globalThis.addEventListener("popstate", leave);
		return () => {
			window.removeEventListener("pagehide", leave);
			globalThis.removeEventListener("popstate", leave);
		};
	}, []);

	useLayoutEffect(
		() => () => {
			stop.current = true;
		},
		[hiddenIds],
	);
	useLayoutEffect(() => {
		heading.current?.focus();
	}, [scope, phase]);

	function close() {
		stop.current = true;
		onClose();
	}

	async function run(operations: BulkOperation[] | SeerrOperation[]) {
		if (
			active.current ||
			!hidden ||
			operations.length === 0 ||
			currentContext() !== initialContext
		)
			return;
		active.current = true;
		stop.current = false;
		setScope(null);
		setPhase(destination === "seerr" ? "Requesting" : "Adding");
		setTotal(operations.length);
		const next = startAttempts(operations, attempts);
		setAttempts([...next]);
		let outcome: Phase = "Finished";
		for (const [index, operation] of operations.entries()) {
			if (index > 0 && singleStep) {
				outcome = "Paused";
				break;
			}
			// WXT's location watcher and shell reconciliation may lag the URL change.
			if (
				stop.current ||
				navigation?.aborted ||
				currentContext() !== initialContext
			) {
				outcome = "Stopped";
				break;
			}
			const result =
				"provider" in operation
					? await addBulkTarget(operation)
					: await submitSeerrTarget(client, operation);
			next[index] = { operation, result, sources: operation.sources };
			setAttempts([...next]);
			if (
				stop.current ||
				result.stop ||
				result.status === "uncertain" ||
				result.status === "review"
			) {
				outcome = stop.current ? "Stopped" : "Paused";
				break;
			}
		}
		active.current = false;
		setPhase(outcome);
	}

	const visible = scope?.filter((source) => !removed.has(source.anilistId));
	const reviewTitle =
		destination === "seerr"
			? "Review Seerr requests"
			: "Review library additions";
	const resultsTitle =
		destination === "seerr" ? "Seerr results" : "Library results";
	const closedTargets = handledTargets(attempts);
	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open) close();
			}}
		>
			<Dialog.Portal container={container}>
				<Dialog.Overlay className="a2a-modal-overlay fixed inset-0 z-[2147483598] bg-black/60" />
				<Dialog.Content
					className="fixed inset-0 z-[2147483599] m-auto flex max-h-dvh w-full max-w-250 flex-col overflow-y-auto bg-bg-primary p-4 text-sm text-text-primary shadow-2xl md:h-[80dvh] md:rounded-2xl md:p-7 [&_button:focus-visible]:underline [&_input:focus-visible]:outline-2! [&_input:focus-visible]:outline-text-primary! [&_input:focus-visible]:-outline-offset-2!"
					onKeyDownCapture={wrapReviewFocus}
					onWheel={(event) => event.stopPropagation()}
					onTouchMove={(event) => event.stopPropagation()}
					onPointerDownOutside={(event) => event.preventDefault()}
					onOpenAutoFocus={(event) => {
						event.preventDefault();
						heading.current?.focus();
					}}
					onCloseAutoFocus={(event) => event.preventDefault()}
				>
					<header className="mb-4 flex items-center justify-between gap-2">
						<div>
							<Dialog.Title
								ref={heading}
								tabIndex={-1}
								className="text-xl font-semibold"
							>
								{scope ? reviewTitle : resultsTitle}
							</Dialog.Title>
							<Dialog.Description className="text-xs text-text-secondary">
								AniList selection ·{" "}
								{destination === "seerr"
									? "Seerr only · Approval does not mean availability"
									: "Direct adds"}
							</Dialog.Description>
						</div>
						<Button variant="outline" size="sm" onClick={close}>
							Close
						</Button>
					</header>
					{!hidden && (
						<p role="alert">
							Hidden anime unavailable. Review paused.{" "}
							{onRetryHidden && (
								<Button variant="outline" onClick={onRetryHidden}>
									Retry
								</Button>
							)}
						</p>
					)}
					{destination === "seerr" && visible && (
						<>
							<SeerrPlan
								sources={visible}
								hiddenIds={hiddenIds}
								singleStep={singleStep}
								closedTargets={closedTargets}
								onConfirm={(operations) => void run(operations)}
							/>
							{attempts.length > 0 && (
								<Button variant="outline" onClick={() => setScope(null)}>
									Back to results
								</Button>
							)}
						</>
					)}
					{destination !== "seerr" && scope && visible && (
						<BulkPlan
							sources={visible}
							hiddenCount={scope.length - visible.length}
							hiddenIds={hiddenIds}
							closedTargets={closedTargets}
							onBack={attempts.length > 0 ? () => setScope(null) : close}
							singleStep={singleStep}
							onConfirm={(operations) => void run(operations)}
							onMatch={onMatch}
						/>
					)}
					{!scope && (
						<RunReport
							attempts={attempts}
							total={total}
							phase={phase}
							removed={
								hidden
									? removed
									: new Set(sources.map((source) => source.anilistId))
							}
							onStop={() => {
								stop.current = true;
								setPhase("Stopping");
							}}
							onReview={(retry) => {
								const ids = new Set(retry.map((s) => s.anilistId));
								setScope(sources.filter((s) => ids.has(s.anilistId)));
							}}
							onCovered={(covered) =>
								setAttempts(
									attempts.map((item) =>
										covered.includes(item)
											? { ...item, result: { status: "existing" } }
											: item,
									),
								)
							}
						/>
					)}
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
