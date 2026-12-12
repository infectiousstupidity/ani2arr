import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect, useRef, useState } from "react";
import type { AniListId } from "@/anilist/types";
import {
	getProviderExternalIdLabel,
	getProviderLabel,
} from "@/providers/provider-labels";
import type { Provider } from "@/providers/types";
import { useOnHide } from "@/queries/hidden-anime";
import { addBulkTarget, getBulkPreview } from "@/queries/bulk-add";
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

interface Attempt {
	operation: BulkOperation;
	result?: BulkResult;
}

const labels = {
	added: "Added",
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
type Phase = "Adding" | "Stopping" | "Stopped" | "Paused" | "Finished";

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
	const running = phase === "Adding" || phase === "Stopping";
	const finished = attempts
		.slice(0, total)
		.filter((item) => item.result).length;
	const uncertain = attempts.filter(
		(item) => item.result?.status === "uncertain",
	);
	const toCheck = uncertain
		.flatMap((item) => item.operation.sources)
		.filter((source) => !removed.has(source.anilistId));

	async function check() {
		setChecking(true);
		try {
			const { rows, destinations } = await getBulkPreview(toCheck);
			const covered = uncertain.filter(
				({ operation }) =>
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
				{attempts.map(({ operation, result }, index) => {
					const { provider, externalId, sources } = operation;
					const titles = sources
						.filter((source) => !removed.has(source.anilistId))
						.map((source) => source.title);
					return (
						<li
							className="py-3 pr-2 wrap-anywhere"
							key={`${provider}:${externalId}:${index}`}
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
							<p className="text-xs text-text-secondary">
								{getProviderLabel(provider)} ·{" "}
								{getProviderExternalIdLabel(provider)} {externalId}
							</p>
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
							The current add may finish. Closing loses this report.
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
						{uncertain.length > 0 && (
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
								.flatMap((item) => item.operation.sources)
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

	async function run(operations: BulkOperation[]) {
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
		setPhase("Adding");
		setTotal(operations.length);
		// Keep other outcomes, even when only a subset of failures is retried.
		const included = new Set(
			operations.flatMap((operation) =>
				operation.sources.map((source) => source.anilistId),
			),
		);
		const next: Attempt[] = operations.map((operation) => ({ operation }));
		for (const attempt of attempts) {
			const remaining = attempt.operation.sources.filter(
				(source) => !included.has(source.anilistId),
			);
			if (remaining.length > 0)
				next.push({
					...attempt,
					operation: { ...attempt.operation, sources: remaining },
				});
		}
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
			const result = await addBulkTarget(operation);
			next[index] = { operation, result };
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
	const libraryTitle = scope ? "Review library additions" : "Library results";
	const closedTargets = new Set(
		attempts
			.filter(
				({ result }) =>
					result && ["added", "existing", "uncertain"].includes(result.status),
			)
			.map(({ operation }) => `${operation.provider}:${operation.externalId}`),
	);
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
								{destination === "seerr"
									? "Preview Seerr requests"
									: libraryTitle}
							</Dialog.Title>
							<Dialog.Description className="text-xs text-text-secondary">
								AniList selection ·{" "}
								{destination === "seerr"
									? "Read only · No requests will be sent"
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
						<SeerrPlan sources={visible} hiddenIds={hiddenIds} />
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
