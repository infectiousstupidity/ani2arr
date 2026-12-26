/** Seerr API client with session-aware transport and request identity checks. */
// src/providers/seerr/client.ts

import * as v from "valibot";
import { readProviderErrorMessage } from "@/providers/provider-error";
import type { TmdbId } from "@/providers/schemas";
import {
	sameSeerrConnection,
	validateProviderConnectionUrl,
} from "@/providers/settings/provider-connection.validation";
import { ErrorCode, type ExtensionError } from "@/shared/errors/error.types";
import { createError } from "@/shared/errors/error-utils";
import { SEERR_XSRF_HEADER_NAME } from "./csrf-token";
import {
	projectSeerrMedia,
	readSeerrMediaDetails,
	readSeerrMediaStatus,
	readSeerrPublicSettings,
	readSeerrSearchResults,
} from "./request";
import type {
	SeerrAccountSummary,
	SeerrConnection,
	SeerrMediaDetails,
	SeerrMediaStatusInput,
	SeerrMediaType,
	SeerrPublicSettings,
	SeerrRequestPayload,
	SeerrSearchResult,
	SeerrStatusSummary,
} from "./types";

const REQUEST_TIMEOUT_MS = 15_000;
const MEDIA_CACHE_TTL_MS = 5 * 60 * 1000;

type SeerrRequestOptions = Omit<RequestInit, "body"> & {
	json?: unknown;
};

export class SeerrClient {
	private readonly hasUrlPermission: (url: string) => Promise<boolean>;
	private readonly getCsrfToken: (url: string) => Promise<string | null>;
	private readonly mediaCache = new Map<
		string,
		{
			promise: Promise<ReturnType<typeof projectSeerrMedia>>;
			expiresAt: number;
		}
	>();

	// Undefined means no admission filter has been installed; null blocks all reads.
	private activeConnection: SeerrConnection | null | undefined;
	private connectionGeneration = 0;

	public constructor(options: {
		hasUrlPermission: (url: string) => Promise<boolean>;
		getCsrfToken?: (url: string) => Promise<string | null>;
	}) {
		this.hasUrlPermission = options.hasUrlPermission;
		this.getCsrfToken = options.getCsrfToken ?? (async () => null);
	}

	public async getCurrentUser(
		connection: SeerrConnection,
	): Promise<SeerrAccountSummary> {
		return this.request("auth/me", connection, {}, async (response) => {
			if (!response.ok) {
				if (isAccessDenied(response) && connection.auth.mode === "session") {
					throw createSeerrAuthRequiredError();
				}
				throw await createSeerrResponseError(response, connection);
			}

			const json = await readJsonResponse(response, "auth/me");
			return readSeerrAccountSummary(json);
		});
	}

	public async validateConnection(
		connection: SeerrConnection,
	): Promise<{ account: SeerrAccountSummary }> {
		const account = await this.getCurrentUser(connection);
		if (connection.auth.mode === "session" && connection.account) {
			assertMatchingSeerrAccount(connection.account, account);
		}
		return { account };
	}

	public async requestMedia(
		payload: SeerrRequestPayload,
		connection: SeerrConnection,
		beforeSend?: (signal: AbortSignal) => Promise<void>,
	) {
		const generation = this.connectionGeneration;
		// Seerr v3.5.2 middleware/auth.ts uses user 1 for API keys without X-API-User.
		const requesterId =
			connection.auth.mode === "session"
				? await this.assertVerifiedSessionAccount(connection)
				: 1;

		try {
			return await this.request(
				"request",
				connection,
				{ method: "POST", json: payload },
				async (response) => {
					if (response.status === 202) {
						throw createError(
							ErrorCode.API_ERROR,
							"No Seerr request created.",
							"Seerr created no request. No seasons were available to request.",
							{ status: 202, seerrRequest: "not-created" },
						);
					}
					if (response.status === 409) {
						throw createError(
							ErrorCode.API_ERROR,
							"Duplicate Seerr request.",
							"A request for this title already exists in Seerr.",
							{ status: 409, seerrRequest: "conflict" },
						);
					}
					if (!response.ok) {
						// A reviewed request uses the HTTP status, never the optional error body.
						if (beforeSend)
							throw createError(
								ErrorCode.API_ERROR,
								"Seerr returned " + response.status,
								"Seerr did not confirm the request.",
								{ status: response.status },
							);
						if (
							connection.auth.mode === "session" &&
							isAccessDenied(response)
						) {
							await this.assertVerifiedSessionAccount(connection);
						}
						throw await createSeerrResponseError(response, connection);
					}
					return readCreatedRequest(response, payload, requesterId);
				},
				beforeSend,
			);
		} finally {
			// A lost reply or duplicate can also mean that cached coverage is stale.
			if (
				generation === this.connectionGeneration &&
				this.isAdmittedConnection(connection)
			) {
				const key = getMediaCacheKey(
					connection,
					payload.mediaType,
					payload.mediaId,
				);
				if (key !== null) this.mediaCache.delete(key);
			}
		}
	}

	public async getPreviewData(
		endpoint: string,
		connection: SeerrConnection,
	): Promise<unknown> {
		return this.readForConnection(connection, () =>
			this.requestJson(endpoint, connection, { cache: "no-store" }),
		);
	}

	public async searchMedia(
		query: string,
		connection: SeerrConnection,
	): Promise<SeerrSearchResult[]> {
		return this.readForConnection(connection, async () => {
			const trimmed = query.trim();
			if (!trimmed) return [];

			const qs = new URLSearchParams({ query: trimmed })
				.toString()
				.replaceAll("+", "%20")
				.replaceAll("*", "%2A");
			const json = await this.requestJson(`search?${qs}`, connection);
			return readSeerrSearchResults(json);
		});
	}

	public async getMediaDetails(
		input: Pick<SeerrMediaStatusInput, "mediaType" | "tmdbId">,
		connection: SeerrConnection,
	): Promise<SeerrMediaDetails> {
		return this.readForConnection(connection, async () => {
			const media = await this.loadMedia(input, connection);
			return readSeerrMediaDetails(media, input.mediaType);
		});
	}

	public async getMediaStatus(
		input: SeerrMediaStatusInput,
		connection: SeerrConnection,
	): Promise<SeerrStatusSummary> {
		return this.readForConnection(connection, async () => {
			const media = await this.loadMedia(input, connection);
			return readSeerrMediaStatus(media, input);
		});
	}

	public clearMediaCache(nextConnection?: SeerrConnection | null): void {
		if (nextConnection !== undefined) this.activeConnection = nextConnection;
		this.connectionGeneration += 1;
		this.mediaCache.clear();
	}

	public async getPublicSettings(
		connection: SeerrConnection,
	): Promise<SeerrPublicSettings> {
		return this.readForConnection(connection, async () => {
			const settings = await this.requestJson("settings/public", connection);
			return readSeerrPublicSettings(settings);
		});
	}

	private isAdmittedConnection(connection: SeerrConnection): boolean {
		return (
			this.activeConnection === undefined ||
			sameSeerrConnection(this.activeConnection, connection)
		);
	}

	private async readForConnection<T>(
		connection: SeerrConnection,
		read: () => Promise<T>,
	): Promise<T> {
		if (!this.isAdmittedConnection(connection)) throw createSupersededError();

		const generation = this.connectionGeneration;
		let result: T;
		try {
			result = await read();
		} catch (error) {
			// Do not expose the original failure from a superseded read.
			if (generation !== this.connectionGeneration)
				throw createSupersededError();
			throw error;
		}
		if (generation !== this.connectionGeneration) throw createSupersededError();
		return result;
	}

	private loadMedia(
		{ mediaType, tmdbId }: Pick<SeerrMediaStatusInput, "mediaType" | "tmdbId">,
		connection: SeerrConnection,
	): Promise<ReturnType<typeof projectSeerrMedia>> {
		const key = getMediaCacheKey(connection, mediaType, tmdbId);
		if (key === null) {
			return this.requestJson(`${mediaType}/${tmdbId}`, connection).then(
				projectSeerrMedia,
			);
		}
		const cached = this.mediaCache.get(key);
		if (cached && Date.now() < cached.expiresAt) return cached.promise;

		const entry = {
			// The freshness window starts when the in-flight read completes.
			expiresAt: Infinity,
			promise: this.requestJson(`${mediaType}/${tmdbId}`, connection)
				.then((value) => {
					const media = projectSeerrMedia(value);
					entry.expiresAt = Date.now() + MEDIA_CACHE_TTL_MS;
					return media;
				})
				.catch((error: unknown) => {
					if (this.mediaCache.get(key) === entry) this.mediaCache.delete(key);
					throw error;
				}),
		};
		this.mediaCache.set(key, entry);
		return entry.promise;
	}

	private async assertVerifiedSessionAccount(
		connection: SeerrConnection,
	): Promise<number> {
		if (!connection.account) throw createSeerrAuthRequiredError();
		const { account } = await this.validateConnection(connection);
		return account.id;
	}

	private async requestJson(
		endpoint: string,
		connection: SeerrConnection,
		options: SeerrRequestOptions = {},
	): Promise<unknown> {
		return this.request(endpoint, connection, options, async (response) => {
			if (!response.ok) {
				if (connection.auth.mode === "session" && isAccessDenied(response)) {
					await this.getCurrentUser(connection);
				}
				throw await createSeerrResponseError(response, connection);
			}

			return readJsonResponse(response, endpoint);
		});
	}

	private prepareRequest(
		connection: SeerrConnection,
		options: SeerrRequestOptions,
		signal: AbortSignal,
		csrfToken?: string | null,
	): RequestInit {
		const { json, ...fetchOptions } = options;
		const body = json === undefined ? undefined : JSON.stringify(json);
		const headers = new Headers(fetchOptions.headers);
		if (connection.auth.mode === "apiKey") {
			headers.set("X-Api-Key", connection.auth.apiKey);
		}
		if (csrfToken) headers.set(SEERR_XSRF_HEADER_NAME, csrfToken);
		if (body !== undefined) headers.set("Content-Type", "application/json");

		return {
			...fetchOptions,
			headers,
			credentials: connection.auth.mode === "session" ? "include" : "omit",
			redirect: "error",
			referrerPolicy: "no-referrer",
			signal,
			...(body === undefined ? {} : { body }),
		};
	}
	private async request<T>(
		endpoint: string,
		connection: SeerrConnection,
		options: SeerrRequestOptions,
		readResponse: (response: Response) => Promise<T>,
		beforeSend?: (signal: AbortSignal) => Promise<void>,
	): Promise<T> {
		assertConfiguredConnection(connection);

		if (!(await this.hasUrlPermission(connection.url))) {
			throw createError(
				ErrorCode.PERMISSION_ERROR,
				"Missing permission for configured Seerr URL.",
				"Permission for the Seerr URL is required.",
			);
		}

		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
		let sent = false;
		let responseReceived = false;

		try {
			const csrfToken =
				connection.auth.mode === "session" &&
				isStateChangingMethod(options.method)
					? await this.getCsrfToken(connection.url).catch(() => null)
					: null;
			const requestOptions = this.prepareRequest(
				connection,
				options,
				controller.signal,
				csrfToken,
			);

			if (beforeSend) await beforeSend(controller.signal);
			else controller.signal.throwIfAborted();
			sent = true;
			const response = await fetch(
				buildSeerrApiUrl(connection.url, endpoint),
				requestOptions,
			);
			responseReceived = true;
			return await readResponse(response);
		} catch (error) {
			if (
				sent &&
				options.method === "POST" &&
				(!responseReceived || controller.signal.aborted)
			) {
				throw uncertainRequestError();
			}
			if (
				connection.auth.mode === "session" &&
				(controller.signal.aborted ||
					(!responseReceived && error instanceof TypeError))
			) {
				throw createError(
					ErrorCode.SEERR_SESSION_UNAVAILABLE,
					controller.signal.aborted
						? "Seerr session request timed out."
						: "Seerr session request failed.",
					"Could not use your Seerr browser session. Check the server, network, and third-party-cookie settings, or use API-key mode when Seerr CSRF protection is disabled.",
				);
			}
			if (controller.signal.aborted) {
				throw createError(
					ErrorCode.NETWORK_ERROR,
					"Seerr request timed out.",
					"Seerr request timed out. Check the server and network.",
				);
			}
			throw error;
		} finally {
			clearTimeout(timeout);
		}
	}
}

function uncertainRequestError(status?: number): ExtensionError {
	return createError(
		ErrorCode.API_ERROR,
		"Seerr request creation could not be verified.",
		"The request may have gone through. Check Seerr before trying again.",
		{ seerrRequest: "uncertain", status },
	);
}

async function readCreatedRequest(
	response: Response,
	payload: SeerrRequestPayload,
	requesterId: number,
) {
	if (response.status !== 201) throw uncertainRequestError(response.status);
	const activeStatus = v.picklist([1, 2]); // Pending or approved, not media availability.
	const schema = v.object({
		id: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
		status: activeStatus,
		type: v.optional(v.literal(payload.mediaType)),
		media: v.object({
			mediaType: v.literal(payload.mediaType),
			tmdbId: v.literal(payload.mediaId),
		}),
		is4k: v.literal(false),
		requestedBy: v.object({ id: v.literal(requesterId) }),
		seasons: v.optional(
			v.array(
				v.object({
					seasonNumber: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
					status: v.optional(activeStatus),
				}),
			),
		),
	});
	const parsed = v.safeParse(schema, await response.json().catch(() => null));
	if (!parsed.success) throw uncertainRequestError(response.status);
	const { seasons = [], status } = parsed.output;
	if (payload.mediaType === "movie") {
		if (seasons.length > 0) throw uncertainRequestError(response.status);
		return parsed.output;
	}

	// Seerr removes previously covered seasons; "all" also excludes specials.
	const selected = payload.seasons;
	const seen = new Set<number>();
	if (!selected || seasons.length === 0)
		throw uncertainRequestError(response.status);
	for (const season of seasons) {
		const number = season.seasonNumber;
		if (
			seen.has(number) ||
			(season.status !== undefined && season.status !== status) ||
			(selected === "all" ? number === 0 : !selected.includes(number))
		) {
			throw uncertainRequestError(response.status);
		}
		seen.add(number);
	}
	return parsed.output;
}

function getMediaCacheKey(
	connection: SeerrConnection,
	mediaType: SeerrMediaType,
	tmdbId: TmdbId,
): string | null {
	const url = validateProviderConnectionUrl(connection.url);
	return url.ok
		? `${connection.auth.mode}:${url.value}:${mediaType}:${tmdbId}`
		: null;
}

function createSupersededError(): ExtensionError {
	return createError(
		ErrorCode.CONFIGURATION_ERROR,
		"Seerr read was superseded.",
		"Seerr connection changed. Please try again.",
	);
}

function assertConfiguredConnection(connection: SeerrConnection): void {
	const hasAuth =
		connection.auth.mode === "session" || connection.auth.apiKey.trim();
	if (connection.url.trim() && hasAuth) return;

	throw createError(
		ErrorCode.CONFIGURATION_ERROR,
		"Seerr connection is incomplete.",
		"Configure the Seerr connection in ani2arr options.",
	);
}

function buildSeerrApiUrl(baseUrl: string, endpoint: string): string {
	const base = baseUrl.trim().replace(/\/+$/, "");
	const path = endpoint.replace(/^\/+/, "");
	return `${base}/api/v1/${path}`;
}

function isAccessDenied(response: Response): boolean {
	return response.status === 401 || response.status === 403;
}

function isStateChangingMethod(method: string | undefined): boolean {
	const normalized = method?.toUpperCase();
	return ["POST", "PUT", "PATCH", "DELETE"].includes(normalized ?? "");
}

async function readJsonResponse(
	response: Response,
	endpoint: string,
): Promise<unknown> {
	if (response.status === 204) {
		throw createError(
			ErrorCode.API_ERROR,
			`Seerr returned no content for ${endpoint}.`,
			"Seerr returned an empty API response.",
		);
	}

	try {
		return await response.json();
	} catch {
		throw createError(
			ErrorCode.API_ERROR,
			`Seerr returned invalid JSON for ${endpoint}.`,
			"Seerr returned an invalid API response.",
		);
	}
}

function readSeerrAccountSummary(value: unknown): SeerrAccountSummary {
	if (!value || typeof value !== "object") {
		throw createInvalidAccountResponseError();
	}

	const record = value as Record<string, unknown>;
	const id = record.id;
	const displayName =
		typeof record.displayName === "string" ? record.displayName.trim() : "";
	if (
		typeof id !== "number" ||
		!Number.isSafeInteger(id) ||
		id < 1 ||
		!displayName
	) {
		throw createInvalidAccountResponseError();
	}

	const avatar = typeof record.avatar === "string" ? record.avatar.trim() : "";
	return {
		id,
		displayName,
		...(avatar ? { avatar } : {}),
	};
}

function createInvalidAccountResponseError(): ExtensionError {
	return createError(
		ErrorCode.API_ERROR,
		"Seerr auth/me did not include a valid account summary.",
		"Seerr returned an invalid account response.",
	);
}

function createSeerrAuthRequiredError(): ExtensionError {
	return createError(
		ErrorCode.SEERR_AUTH_REQUIRED,
		"Seerr browser session is not authenticated.",
		"You are not signed into this Seerr server. Open Seerr, sign in, then check again.",
	);
}

function assertMatchingSeerrAccount(
	verifiedAccount: SeerrAccountSummary,
	currentAccount: SeerrAccountSummary,
): void {
	if (currentAccount.id === verifiedAccount.id) return;

	throw createError(
		ErrorCode.SEERR_ACCOUNT_CHANGED,
		`Seerr account changed from ${verifiedAccount.id} to ${currentAccount.id}.`,
		`The Seerr account changed from ${verifiedAccount.displayName} to ${currentAccount.displayName}. Re-check this account in ani2arr options before requesting.`,
		{
			previousAccount: verifiedAccount,
			currentAccount,
		},
	);
}

async function createSeerrResponseError(
	response: Response,
	connection: SeerrConnection,
): Promise<ExtensionError> {
	const providerMessage = await readProviderErrorMessage(response, {
		url: connection.url,
		...(connection.auth.mode === "apiKey"
			? { apiKey: connection.auth.apiKey }
			: {}),
	});
	const details = {
		status: response.status,
		statusText: response.statusText,
		...(providerMessage ? { providerMessage } : {}),
	};
	const normalizedMessage = providerMessage?.toLowerCase() ?? "";

	if (
		normalizedMessage.includes("invalid csrf token") ||
		normalizedMessage.includes("xsrf") ||
		normalizedMessage.includes("csrf")
	) {
		return createError(
			ErrorCode.SEERR_CSRF_REQUIRED,
			"Seerr rejected the request because CSRF validation is required.",
			connection.auth.mode === "apiKey"
				? "Seerr CSRF protection blocks API-key request creation. Switch to browser-session authentication and enable CSRF support to create requests."
				: "Seerr requires CSRF validation for this session. Enable CSRF support to let ani2arr read only this server's XSRF token.",
			details,
		);
	}

	if (normalizedMessage.includes("quota exceeded")) {
		return createError(
			ErrorCode.SEERR_QUOTA_EXCEEDED,
			"Seerr rejected the request because the user quota was exceeded.",
			providerMessage
				? `Seerr rejected the request: ${providerMessage}`
				: "Your Seerr request quota has been exceeded.",
			details,
		);
	}

	if (
		isAccessDenied(response) &&
		(normalizedMessage.includes("permission") ||
			(connection.auth.mode === "apiKey" &&
				!normalizedMessage.includes("blocklisted")))
	) {
		return createError(
			ErrorCode.SEERR_PERMISSION_DENIED,
			`Seerr denied the request with ${response.status}.`,
			providerMessage
				? `Seerr rejected the request: ${providerMessage}`
				: "Seerr denied this request.",
			details,
		);
	}

	return createError(
		ErrorCode.API_ERROR,
		`Seerr API returned ${response.status} ${response.statusText}.`,
		providerMessage
			? `Seerr rejected the request: ${providerMessage}`
			: "Seerr returned an API error.",
		details,
	);
}
