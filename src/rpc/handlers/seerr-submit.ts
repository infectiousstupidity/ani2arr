import { captureResetGuard, seerrClient } from "@/background/api-services";
import { captureAutomaticMappingGuard } from "@/mapping/auto.store";
import { watchBulkChanges } from "./bulk-sources";
import { requireSeerrConnection } from "@/background/provider-config";
import {
	getPreviewAccount,
	readPreviewCoverage,
	previewEligibility,
} from "@/providers/seerr/preview";
import { buildSeerrRequestPayload } from "@/providers/seerr/request";
import { bumpSeerrRequestRevision } from "@/rpc/revision-signals";
import type {
	SeerrOperation,
	SeerrPreview,
	SeerrPreviewRow,
	SeerrResult,
} from "@/rpc/seerr-preview";
import { requireTmdbId, requireMediaType } from "./mapping-validation";
import { reviewSeerrSources, resolveRows } from "./seerr-preview";

const review: SeerrResult = {
	status: "review",
	stop: true,
	message:
		"Selection, coverage, quota or account could not be verified. Review again.",
};
const uncertain: SeerrResult = {
	status: "uncertain",
	stop: true,
	message: "Could not confirm the outcome. Check Seerr before trying again.",
};
const active = new Set<string>();
function same(a: number[], b: number[]) {
	return (
		Array.isArray(a) &&
		a.length === b.length &&
		new Set(a).size === a.length &&
		b.every((n) => a.includes(n))
	);
}
function sameMappings(op: SeerrOperation, rows: SeerrPreviewRow[]) {
	return (
		rows.length === op.sources.length &&
		rows.length > 0 &&
		rows.every((row, i) => {
			const source = op.sources[i]!;
			return (
				row.status !== "blocked" &&
				row.anilistId === source.anilistId &&
				row.mediaType === op.mediaType &&
				row.tmdbId === op.tmdbId &&
				same(source.seasons, row.seasons ?? [])
			);
		})
	);
}
function checkPlan(
	op: SeerrOperation,
	{ destination, remaining, rows }: SeerrPreview,
): SeerrResult | undefined {
	if (
		!destination ||
		destination.revision !== op.destination.revision ||
		!remaining ||
		!sameMappings(op, rows)
	)
		return review;
	if (rows.every((r) => r.status === "existing"))
		return {
			status: "covered",
			stop: true,
			message: "Already covered in Seerr. Review remaining titles.",
		};
	for (const type of ["movie", "tv"] as const) {
		const charge = op.budget[type];
		if (
			!Number.isSafeInteger(charge) ||
			charge < 0 ||
			(remaining[type] !== null && charge > remaining[type])
		)
			return review;
	}
	const union = [...new Set(rows.flatMap((row) => row.missing ?? []))];
	if (
		!same(op.seasons, union) ||
		op.budget[op.mediaType] < (op.mediaType === "movie" ? 1 : union.length)
	)
		return review;
	for (const [i, row] of rows.entries()) {
		if (
			row.status !== "ready" ||
			!same(op.sources[i]!.missing, row.missing ?? []) ||
			(row.required && !same(op.seasons, row.required))
		)
			return review;
	}
	return undefined;
}

async function confirmCoverage(
	op: SeerrOperation,
	seasons: number[],
	connection: Awaited<ReturnType<typeof requireSeerrConnection>>,
) {
	const { mediaType, tmdbId } = op;
	const raw = await seerrClient.getPreviewData(
		mediaType + "/" + tmdbId,
		connection,
	);
	const user = await getPreviewAccount(seerrClient, connection);
	const coverage = readPreviewCoverage(raw, mediaType, tmdbId, user.id);
	return (
		previewEligibility(coverage, seasons, {
			partialRequestsEnabled: true,
			enableSpecialEpisodes: true,
		}).status === "existing"
	);
}

async function execute(
	op: SeerrOperation,
	origin: string,
	unchanged: () => boolean,
): Promise<SeerrResult> {
	const mappingsCurrent = captureAutomaticMappingGuard();
	const isCurrent = captureResetGuard();
	const mediaType = requireMediaType(op.mediaType);
	const tmdbId = requireTmdbId(op.tmdbId);
	const { connection, preview, policy } = await reviewSeerrSources(op.sources);
	if (!connection || !policy) return review;
	const blocked = checkPlan(op, preview);
	if (blocked) return blocked;
	const payload = buildSeerrRequestPayload(
		mediaType === "movie"
			? { mediaType, tmdbId }
			: { mediaType, tmdbId, seasons: op.seasons },
	);
	let dispatched = false;
	try {
		const receipt = await seerrClient.requestMedia(
			payload,
			connection,
			async (signal) => {
				const user = await getPreviewAccount(seerrClient, connection);
				const rows = await resolveRows(op.sources);
				const current = await requireSeerrConnection();
				if (
					!isCurrent() ||
					!unchanged() ||
					!mappingsCurrent() ||
					user.permissions !== policy.permissions ||
					current.auth.mode !== "session" ||
					current.url !== connection.url ||
					current.account?.id !== connection.account?.id ||
					!sameMappings(op, rows)
				)
					throw new Error("Review changed");
				signal.throwIfAborted();
				dispatched = true;
			},
		);
		const created = receipt.seasons?.map((s) => s.seasonNumber) ?? [];
		const omitted = op.seasons.filter((n) => !created.includes(n));
		const result: SeerrResult = {
			status: receipt.status === 1 ? "pending" : "approved",
			requestId: receipt.id,
			created,
		};
		if (omitted.length > 0) {
			if (!(await confirmCoverage(op, omitted, connection).catch(() => false)))
				return {
					...result,
					...uncertain,
					message:
						"Only some seasons were created. Verify the others in Seerr.",
				};
			result.covered = omitted;
		}
		return result;
	} catch (error) {
		if (!dispatched) return review;
		const { status } =
			(error as { details?: { status?: number } })?.details ?? {};
		if (status === 202 || status === 409) {
			if (await confirmCoverage(op, op.seasons, connection).catch(() => false))
				return {
					status: "covered",
					stop: true,
					message: "Seerr already covers this request.",
				};
			return review;
		}
		if (status && [400, 401, 403, 422, 429].includes(status))
			return {
				status: "failed",
				stop: true,
				message:
					"Seerr rejected the request (" +
					status +
					"). Check permissions and quota.",
			};
		return uncertain;
	} finally {
		if (dispatched)
			await bumpSeerrRequestRevision({ mediaType, tmdbId, origin }).catch(
				() => {},
			);
	}
}

// Concurrent tabs never queue a stale confirmation behind an outstanding POST.
export async function submitSeerrTarget(
	operation: SeerrOperation,
	origin: string,
): Promise<SeerrResult> {
	const key = operation.mediaType + ":" + operation.tmdbId;
	if (active.has(key)) return review;
	const guard = watchBulkChanges();
	active.add(key);
	try {
		return await execute(operation, origin, guard.current);
	} catch {
		return review;
	} finally {
		guard.dispose();
		active.delete(key);
	}
}
