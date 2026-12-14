import * as v from "valibot";
import type { SeerrClient } from "./client";
import type {
	SeerrConnection,
	SeerrMediaType,
	SeerrPublicSettings,
} from "./types";

// Seerr 3.5.2: server/lib/permissions.ts and User.getQuota().
const ADMIN = 2;
const REQUEST = 32;
const REQUEST_MOVIE = 262_144;
const REQUEST_TV = 524_288;
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const quota = v.object({
	limit: v.optional(count),
	used: count,
	remaining: v.optional(count),
	restricted: v.boolean(),
});

function allowance({
	limit,
	used,
	remaining,
	restricted,
}: v.InferOutput<typeof quota>) {
	// Unconfigured quotas omit both limit and remaining; explicit unlimited has limit 0.
	if (!limit && !used && !restricted && remaining === undefined) return null;
	if (
		!limit ||
		remaining !== Math.max(0, limit - used) ||
		restricted !== (remaining === 0)
	)
		throw new Error("Invalid Seerr quota.");
	return remaining;
}

export async function getPreviewAccount(
	client: SeerrClient,
	connection: SeerrConnection,
) {
	if (connection.auth.mode !== "session" || !connection.account)
		throw new Error("Verify your Seerr browser session.");
	const user = await client.getPreviewData("auth/me", connection);
	const schema = v.object({
		id: v.literal(connection.account.id),
		permissions: v.pipe(count, v.maxValue(2_147_483_647)),
	});
	if (!v.is(schema, user))
		throw new Error("Check your signed-in Seerr account.");
	return user;
}

export async function getPreviewPolicy(
	client: SeerrClient,
	connection: SeerrConnection,
) {
	const { id, permissions } = await getPreviewAccount(client, connection);
	const [status, settings, quotas] = await Promise.all([
		client.getPreviewData("status", connection),
		client.getPreviewData("settings/public", connection),
		client.getPreviewData(`user/${id}/quota`, connection),
	]);
	if (!v.is(v.object({ version: v.literal("3.5.2") }), status))
		throw new Error("Seerr preview requires version 3.5.2.");
	const controls = v.object({
		partialRequestsEnabled: v.boolean(),
		enableSpecialEpisodes: v.boolean(),
	});
	if (
		!v.is(controls, settings) ||
		!v.is(v.object({ movie: quota, tv: quota }), quotas)
	)
		throw new Error("Could not verify Seerr settings or quota.");
	return {
		accountId: id,
		permissions,
		allowed: {
			movie: Boolean(permissions & (ADMIN | REQUEST | REQUEST_MOVIE)),
			tv: Boolean(permissions & (ADMIN | REQUEST | REQUEST_TV)),
		},
		remaining: { movie: allowance(quotas.movie), tv: allowance(quotas.tv) },
		partialRequestsEnabled: settings.partialRequestsEnabled,
		enableSpecialEpisodes: settings.enableSpecialEpisodes,
	};
}

// Unlike the single-title summary, preview needs the original request quality,
// failed requests and the real TMDB season list, separate from library seasons.
const mediaStatus = v.picklist([1, 2, 3, 4, 5, 6, 7]);
const requestStatus = v.picklist([1, 2, 3, 4, 5]);
const request = v.object({
	type: v.picklist(["tv", "movie"]),
	status: requestStatus,
	is4k: v.boolean(),
	isAutoRequest: v.boolean(),
	requestedBy: v.object({ id: v.pipe(count, v.minValue(1)) }),
	seasons: v.array(v.object({ seasonNumber: count, status: requestStatus })),
});
const details = v.object({
	id: count,
	title: v.optional(v.string()),
	seasons: v.optional(
		v.array(v.object({ seasonNumber: count, episodeCount: count })),
	),
	mediaInfo: v.optional(
		v.object({
			mediaType: v.picklist(["tv", "movie"]),
			tmdbId: count,
			status: mediaStatus,
			seasons: v.array(v.object({ seasonNumber: count, status: mediaStatus })),
			requests: v.array(request),
		}),
	),
});

type Coverage =
	| "pending"
	| "available"
	| "missing"
	| "partial"
	| "failed"
	| "blocked";

function coverage(status: number | undefined, requests: number[]): Coverage {
	if (status === 6) return "blocked";
	if (status === 4) return "partial";
	if (status === 5) return "available";
	// FAILED still suppresses duplicate requests; DECLINED and COMPLETED do not.
	if (requests.includes(4)) return "failed";
	if (
		status === 2 ||
		status === 3 ||
		requests.includes(1) ||
		requests.includes(2)
	)
		return "pending";
	return "missing";
}

type TargetCoverage =
	| { mediaType: "movie"; movie: Coverage }
	| { mediaType: "tv"; seasons: Map<number, Coverage> };

export function readPreviewCoverage(
	value: unknown,
	mediaType: SeerrMediaType,
	tmdbId: number,
	accountId: number,
): TargetCoverage {
	const { id, title, seasons, mediaInfo: info } = v.parse(details, value);
	if (
		id !== tmdbId ||
		(info && (info.tmdbId !== id || info.mediaType !== mediaType))
	)
		throw new Error("Mismatched Seerr media.");
	const requests = info?.requests.filter((r) => !r.is4k) ?? [];
	for (const request of requests) {
		if (
			request.type !== mediaType ||
			(mediaType === "tv"
				? request.seasons.length === 0
				: request.seasons.length > 0)
		)
			throw new Error("Invalid Seerr requests.");
		// Seerr also rejects duplicates of the user's own auto-request, even for other seasons.
		if (
			request.isAutoRequest &&
			request.requestedBy.id === accountId &&
			info?.status !== 7
		)
			throw new Error("Existing auto-request.");
	}
	if (mediaType === "movie") {
		if (!title?.trim() || seasons) throw new Error("Invalid Seerr movie.");
		return {
			mediaType,
			movie: coverage(
				info?.status,
				requests.map((r) => r.status),
			),
		};
	}
	return { mediaType, seasons: readSeasonCoverage(seasons, info, requests) };
}

type Details = v.InferOutput<typeof details>;

function readSeasonCoverage(
	seasons: Details["seasons"],
	info: Details["mediaInfo"],
	requests: v.InferOutput<typeof request>[],
) {
	if (!seasons?.length || info?.status === 6)
		throw new Error("Unverified or blocked series.");
	const library = new Map(info?.seasons.map((s) => [s.seasonNumber, s.status]));
	if (
		library.size !== (info?.seasons.length ?? 0) ||
		new Set(seasons.map((s) => s.seasonNumber)).size !== seasons.length
	)
		throw new Error("Ambiguous Seerr seasons.");
	const bySeason = new Map<number, Coverage>();
	for (const { seasonNumber, episodeCount } of seasons) {
		if (!episodeCount) continue;
		const linked = requests.filter((request) =>
			request.seasons.some((s) => s.seasonNumber === seasonNumber),
		);
		// Seerr considers the parent request when suppressing duplicate seasons.
		// Contradictory evidence cannot justify a narrower whole-series selection.
		const inconsistent = linked.some((request) =>
			request.seasons.some(
				(s) => s.seasonNumber === seasonNumber && s.status !== request.status,
			),
		);
		bySeason.set(
			seasonNumber,
			inconsistent
				? "blocked"
				: coverage(
						library.get(seasonNumber),
						linked.map((r) => r.status),
					),
		);
	}
	// A series-level status is not proof of coverage for a particular season.
	if (
		info &&
		(info.status === 5 ||
			([2, 3, 4].includes(info.status) &&
				[...bySeason.values()].every((s) => s === "missing")))
	) {
		for (const [season, state] of bySeason)
			if (state === "missing") bySeason.set(season, "blocked");
	}
	return bySeason;
}

export function previewEligibility(
	target: TargetCoverage,
	seasons: number[],
	settings: SeerrPublicSettings,
) {
	const blocked = { status: "blocked" } as const;
	if (
		target.mediaType === "tv" &&
		(seasons.length === 0 || seasons.some((n) => !target.seasons.has(n)))
	)
		return { ...blocked, reason: "Mapped season not found in Seerr." };
	if (
		seasons.includes(0) &&
		(!settings.enableSpecialEpisodes || !settings.partialRequestsEnabled)
	)
		return { ...blocked, reason: "Specials are not enabled for this request." };
	const states =
		target.mediaType === "movie"
			? [target.movie]
			: seasons.map((n) => target.seasons.get(n));
	if (states.includes("failed"))
		return { ...blocked, reason: "Failed request. Check Seerr." };
	if (states.includes("partial"))
		return { ...blocked, reason: "Partially available. Check Seerr." };
	if (states.includes("blocked"))
		return { ...blocked, reason: "Blocked or unverified in Seerr." };
	if (!states.includes("missing"))
		return {
			status: "existing" as const,
			reason: states.includes("pending")
				? "Already requested or processing."
				: "Available.",
		};
	if (target.mediaType === "movie") return { status: "ready" as const };
	const missing = seasons.filter((n) => target.seasons.get(n) === "missing");
	if (settings.partialRequestsEnabled)
		return { status: "ready" as const, missing };
	const regular = [...target.seasons].filter(([n]) => n > 0);
	if (
		regular.some(([, state]) =>
			["partial", "failed", "blocked"].includes(state),
		)
	)
		return { ...blocked, reason: "Cannot verify whole-series coverage." };
	const required = regular
		.filter(([, state]) => state === "missing")
		.map(([n]) => n);
	return { status: "ready" as const, missing, required };
}
