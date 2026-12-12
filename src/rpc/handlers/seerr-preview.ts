import { parseAniListId, type AniListId } from "@/anilist/types";
import { captureResetGuard, seerrClient } from "@/background/api-services";
import { requireSeerrConnection } from "@/background/provider-config";
import { readAutomaticRecords } from "@/mapping/auto.store";
import { selectSeerrMapping } from "@/mapping/effective-mapping";
import { readManualRecords } from "@/mapping/manual.store";
import { sourceIdentityKey } from "@/mapping/source-identity";
import { readSnapshotRecords } from "@/mapping/upstream.store";
import {
	getPreviewAccount,
	getPreviewPolicy,
	previewEligibility,
	readPreviewCoverage,
} from "@/providers/seerr/preview";
import type { BulkSource } from "@/rpc/bulk";
import type { SeerrPreview, SeerrPreviewRow } from "@/rpc/seerr-preview";
import { resolveRouteForAnimeFormat } from "@/rpc/target-provider";
import { getBulkSources } from "./bulk-sources";

export async function resolveRows(
	sources: BulkSource[],
): Promise<SeerrPreviewRow[]> {
	const { sources: selected, hidden } = await getBulkSources(sources);
	if (selected.length === 0) return [];
	// Select from a single local snapshot for both selected and hidden IDs.
	const [manual, upstream, automatic] = await Promise.all([
		readManualRecords(),
		readSnapshotRecords(),
		readAutomaticRecords(),
	]);
	function records(id: AniListId) {
		const key = sourceIdentityKey({ source: "anilist", id });
		return {
			manual: manual(key) ?? null,
			direct: upstream(key) ?? null,
			canonical: null,
			automatic: automatic(key) ?? null,
		};
	}
	const hiddenTargets = new Set<string>();
	for (const id of Object.keys(hidden)) {
		const saved = records(parseAniListId(Number(id)));
		for (const type of ["movie", "tv"] as const) {
			const result = selectSeerrMapping(type, saved);
			if (result.kind === "mapped")
				hiddenTargets.add(`${type}/${result.target.tmdbId}`);
		}
	}
	return selected.map(({ anilistId, format, seasonYear }) => {
		const evidence = { anilistId, format, seasonYear };
		const blocked = { ...evidence, status: "blocked" } as const;
		if (Object.hasOwn(hidden, anilistId))
			return { ...blocked, reason: "Hidden title." };
		const mediaType = resolveRouteForAnimeFormat(format)?.seerrMediaType;
		if (!mediaType)
			return { ...blocked, reason: "Unknown or unsupported format." };
		const result = selectSeerrMapping(mediaType, {
			...records(anilistId),
			automatic: null,
		});
		if (result.kind !== "mapped")
			return {
				...blocked,
				mediaType,
				reason:
					result.kind === "conflict"
						? "Conflicting Seerr mappings."
						: "No saved Seerr match.",
			};
		const { target } = result;

		if (hiddenTargets.has(`${mediaType}/${target.tmdbId}`))
			return {
				...blocked,
				...target,
				reason: "Shares a target with a hidden title.",
			};
		if (target.mediaType === "tv" && !target.seasons?.length)
			return { ...blocked, ...target, reason: "No saved TMDB seasons." };
		return { ...evidence, ...target, status: "ready" };
	});
}

async function previewDestination(
	connection: Awaited<ReturnType<typeof requireSeerrConnection>>,
	policy: Awaited<ReturnType<typeof getPreviewPolicy>>,
) {
	if (
		connection.auth.mode !== "session" ||
		connection.account?.id !== policy.accountId
	)
		throw new Error("Verify the Seerr account.");
	const binding = JSON.stringify([
		connection.url,
		policy.accountId,
		policy.permissions,
		policy.partialRequestsEnabled,
		policy.enableSpecialEpisodes,
	]);
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(binding),
	);
	return {
		server: new URL(connection.url).origin,
		requester: connection.account.displayName + " (#" + policy.accountId + ")",
		revision: [...new Uint8Array(digest)].join("."),
	};
}
export async function getSeerrPreview(
	sources: BulkSource[],
): Promise<SeerrPreview> {
	const { preview } = await reviewSeerrSources(sources);
	return preview;
}

// Only the public preview crosses RPC. Submission retains this exact connection and policy.
export async function reviewSeerrSources(sources: BulkSource[]) {
	const isCurrent = captureResetGuard();
	const rows = await resolveRows(sources);
	if (!isCurrent()) throw new Error("Settings reset during review.");
	const targets = new Map<string, SeerrPreviewRow>();
	for (const row of rows) {
		if (row.status === "ready")
			targets.set(`${row.mediaType}/${row.tmdbId}`, row);
	}
	if (targets.size === 0) return { preview: { rows } };
	const connection = await requireSeerrConnection();
	const policy = await getPreviewPolicy(seerrClient, connection);
	const coverage = new Map<string, ReturnType<typeof readPreviewCoverage>>();
	// Bound fan-out for large selections. A failed detail affects only its own target.
	const entries = [...targets];
	for (let i = 0; i < entries.length; i += 4) {
		if (!isCurrent()) throw new Error("Settings reset during review.");
		await Promise.all(
			entries.slice(i, i + 4).map(async ([key, { mediaType, tmdbId }]) => {
				if (!mediaType || !tmdbId || !policy.allowed[mediaType]) return;
				try {
					const raw = await seerrClient.getPreviewData(key, connection);
					coverage.set(
						key,
						readPreviewCoverage(raw, mediaType, tmdbId, policy.accountId),
					);
				} catch {
					// No cached fallback.
				}
			}),
		);
	}
	const account = await getPreviewAccount(seerrClient, connection);
	if (!isCurrent() || account.permissions !== policy.permissions)
		throw new Error("Settings or Seerr permissions changed during review.");
	const preview: SeerrPreview = {
		destination: await previewDestination(connection, policy),
		remaining: policy.remaining,
		rows: rows.map((row) => {
			if (row.status !== "ready" || !row.mediaType) return row;
			const blocked = { ...row, status: "blocked" } as const;
			if (!policy.allowed[row.mediaType])
				return { ...blocked, reason: "No standard request permission." };
			const target = coverage.get(`${row.mediaType}/${row.tmdbId}`);
			if (!target)
				return { ...blocked, reason: "Could not verify Seerr coverage." };
			const result = previewEligibility(target, row.seasons ?? [], policy);
			if (result.status === "ready" && policy.remaining[row.mediaType] === 0)
				return { ...blocked, reason: "Seerr quota exhausted." };
			return { ...row, ...result };
		}),
	};
	return { preview, connection, policy };
}
