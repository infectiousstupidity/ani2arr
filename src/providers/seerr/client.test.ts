/** Tests for Seerr transport, identity checks, auth errors, and media caching. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTmdbId } from "@/providers/schemas";
import { ErrorCode } from "@/shared/errors/error.types";
import { SeerrClient } from "./client";
import type { SeerrConnection } from "./types";

const apiKeyConnection: SeerrConnection = {
	url: "https://seerr.example",
	auth: { mode: "apiKey", apiKey: "secret" },
};

const sessionConnection: SeerrConnection = {
	url: "https://seerr.example",
	auth: { mode: "session" },
	account: {
		id: 1,
		displayName: "Alice",
	},
};
const movieRequest = { mediaType: "movie" as const, mediaId: parseTmdbId(123) };
const createdMovie = {
	id: 10,
	status: 1,
	type: "movie",
	media: { mediaType: "movie", tmdbId: 123 },
	is4k: false,
	requestedBy: { id: 1 },
};
const createdTv = {
	...createdMovie,
	type: "tv",
	media: { mediaType: "tv", tmdbId: 123 },
	status: 2,
	seasons: [{ seasonNumber: 3, status: 2 }],
};
const fetchMock = vi.fn<typeof fetch>();

function createClient(
	hasUrlPermission = true,
	getCsrfToken: (url: string) => Promise<string | null> = async () => null,
): SeerrClient {
	return new SeerrClient({
		hasUrlPermission: async () => hasUrlPermission,
		getCsrfToken,
	});
}

function createAccountResponse(account?: {
	id: number;
	displayName: string;
}): Response {
	const value = account ?? {
		id: 1,
		displayName: "Alice",
	};
	return Response.json({
		...value,
		email: "private@example.com",
		permissions: 1024,
		avatar: "/avatar.png",
	});
}

function createErrorResponse(
	message: string,
	status = 403,
	statusText = "Forbidden",
): Response {
	return Response.json(
		{ message },
		{
			status,
			statusText,
			headers: { "Content-Type": "application/json" },
		},
	);
}

describe("SeerrClient", () => {
	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("checks session auth with browser credentials and no API-key header", async () => {
		fetchMock.mockResolvedValueOnce(createAccountResponse());

		await expect(
			createClient().getCurrentUser(sessionConnection),
		).resolves.toEqual({
			id: 1,
			displayName: "Alice",
			avatar: "/avatar.png",
		});

		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"https://seerr.example/api/v1/auth/me",
		);
		const request = fetchMock.mock.calls[0]?.[1];
		if (!request) throw new Error("Expected fetch request options.");
		expect(request.credentials).toBe("include");
		expect(request.referrerPolicy).toBe("no-referrer");
		expect(request.redirect).toBe("error");
		expect(new Headers(request.headers).has("X-Api-Key")).toBe(false);
	});

	it("keeps advanced API-key auth isolated from browser credentials", async () => {
		fetchMock.mockResolvedValueOnce(createAccountResponse());

		await createClient().getCurrentUser(apiKeyConnection);

		const request = fetchMock.mock.calls[0]?.[1];
		if (!request) throw new Error("Expected fetch request options.");
		expect(request.credentials).toBe("omit");
		expect(request.redirect).toBe("error");
		expect(new Headers(request.headers).get("X-Api-Key")).toBe("secret");
	});

	it("rejects a changed account during configured session validation", async () => {
		fetchMock.mockResolvedValueOnce(
			createAccountResponse({ id: 2, displayName: "Bob" }),
		);

		await expect(
			createClient().validateConnection(sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_ACCOUNT_CHANGED,
			userMessage:
				"The Seerr account changed from Alice to Bob. Re-check this account in ani2arr options before requesting.",
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("aborts a reviewed request if its final guard fails while preparing the POST", async () => {
		fetchMock.mockResolvedValueOnce(createAccountResponse());
		const token = vi.fn(async () => null);
		const client = createClient(true, token);
		await expect(
			client.requestMedia(movieRequest, sessionConnection, async () => {
				expect(token).toHaveBeenCalledOnce();
				throw new Error("Review changed");
			}),
		).rejects.toThrow("Review changed");
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
	it("preflights session identity before creating a request", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockResolvedValueOnce(Response.json(createdMovie, { status: 201 }));

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).resolves.toEqual(createdMovie);

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"https://seerr.example/api/v1/auth/me",
		);
		expect(fetchMock.mock.calls[1]?.[0]).toBe(
			"https://seerr.example/api/v1/request",
		);
		const request = fetchMock.mock.calls[1]?.[1];
		if (!request) throw new Error("Expected fetch request options.");
		const headers = new Headers(request.headers);
		expect(request.method).toBe("POST");
		expect(request.credentials).toBe("include");
		expect(headers.has("X-Api-Key")).toBe(false);
		expect(headers.has("X-XSRF-TOKEN")).toBe(false);
		expect(request.body).toBe('{"mediaType":"movie","mediaId":123}');
	});

	it("adds the optional XSRF token only to session state changes", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockResolvedValueOnce(Response.json(createdMovie, { status: 201 }));
		const getCsrfToken = vi.fn(async () => "xsrf-secret");

		await createClient(true, getCsrfToken).requestMedia(
			movieRequest,
			sessionConnection,
		);

		expect(getCsrfToken).toHaveBeenCalledOnce();
		expect(getCsrfToken).toHaveBeenCalledWith("https://seerr.example");
		const authRequest = fetchMock.mock.calls[0]?.[1];
		const mediaRequest = fetchMock.mock.calls[1]?.[1];
		if (!authRequest || !mediaRequest) {
			throw new Error("Expected auth and media request options.");
		}
		expect(new Headers(authRequest.headers).has("X-XSRF-TOKEN")).toBe(false);
		expect(mediaRequest.redirect).toBe("error");
		expect(new Headers(mediaRequest.headers).get("X-XSRF-TOKEN")).toBe(
			"xsrf-secret",
		);
	});

	it("does not add an identity preflight to API-key requests", async () => {
		fetchMock.mockResolvedValueOnce(
			Response.json(createdMovie, { status: 201 }),
		);
		const getCsrfToken = vi.fn(async () => "xsrf-secret");

		await createClient(true, getCsrfToken).requestMedia(
			movieRequest,
			apiKeyConnection,
		);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(getCsrfToken).not.toHaveBeenCalled();
		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"https://seerr.example/api/v1/request",
		);
	});

	it.each([
		{ id: 0 },
		{ id: 1.5 },
		{ media: null },
		{ media: { mediaType: "movie", tmdbId: 321 } },
		{ media: { mediaType: "tv", tmdbId: 123 } },
		{ type: "tv" },
		{ requestedBy: { id: 2 } },
		{ is4k: true },
		{ is4k: undefined },
		{ status: 4 },
	])("does not confirm a mismatched 201: %j", async (fields) => {
		fetchMock.mockResolvedValueOnce(
			Response.json({ ...createdMovie, ...fields }, { status: 201 }),
		);
		await expect(
			createClient().requestMedia(movieRequest, apiKeyConnection),
		).rejects.toMatchObject({
			details: { seerrRequest: "uncertain", status: 201 },
		});
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("does not credit a different requester after a successful session preflight", async () => {
		const account = { id: 9, displayName: "Bob" };
		fetchMock
			.mockResolvedValueOnce(createAccountResponse(account))
			.mockResolvedValueOnce(Response.json(createdMovie, { status: 201 }));
		await expect(
			createClient().requestMedia(movieRequest, {
				...sessionConnection,
				account,
			}),
		).rejects.toMatchObject({
			details: { seerrRequest: "uncertain" },
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it.each([{ seasons: [2, 3] }, { seasons: "all" as const }])(
		"accepts only the confirmed TV subset of $seasons",
		async ({ seasons }) => {
			fetchMock.mockResolvedValueOnce(
				Response.json(createdTv, { status: 201 }),
			);
			await expect(
				createClient().requestMedia(
					{ ...movieRequest, mediaType: "tv", seasons },
					apiKeyConnection,
				),
			).resolves.toEqual(createdTv);
		},
	);

	it.each([
		{ seasons: undefined },
		{ seasons: [] },
		{ seasons: [{ seasonNumber: 3 }, { seasonNumber: 3 }] },
		{ seasons: [{ seasonNumber: 4 }] },
		{ seasons: [{ seasonNumber: 3, status: 4 }] },
		{ seasons: [{ seasonNumber: 0 }], wholeSeries: true },
	])(
		"rejects invalid created TV coverage %j",
		async ({ seasons, wholeSeries }) => {
			fetchMock.mockResolvedValueOnce(
				Response.json({ ...createdTv, seasons }, { status: 201 }),
			);
			await expect(
				createClient().requestMedia(
					{
						...movieRequest,
						mediaType: "tv",
						seasons: wholeSeries ? "all" : [2, 3],
					},
					apiKeyConnection,
				),
			).rejects.toMatchObject({
				details: { seerrRequest: "uncertain" },
			});
		},
	);

	it.each([
		[200, "uncertain"],
		[201, "uncertain"],
		[202, "not-created"],
		[204, "uncertain"],
		[409, "conflict"],
	])(
		"refreshes cached media without replaying a POST on HTTP %i",
		async (status, outcome) => {
			fetchMock
				.mockResolvedValueOnce(Response.json({ id: 123 }))
				.mockResolvedValueOnce(
					status === 200
						? Response.json(createdMovie)
						: new Response(status === 204 ? null : "not JSON", { status }),
				)
				.mockResolvedValueOnce(
					Response.json({ id: 123, mediaInfo: { status: 2 } }),
				);
			const client = createClient();
			const input = {
				mediaType: "movie" as const,
				tmdbId: movieRequest.mediaId,
			};
			await client.getMediaStatus(input, apiKeyConnection);
			await expect(
				client.requestMedia(movieRequest, apiKeyConnection),
			).rejects.toMatchObject({
				details: { seerrRequest: outcome, status },
			});
			await expect(
				client.getMediaStatus(input, apiKeyConnection),
			).resolves.toMatchObject({ target: "pending" });
			expect(fetchMock).toHaveBeenCalledTimes(3);
		},
	);

	it("reports a lost POST reply as uncertain, without retrying or leaking the transport error", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockRejectedValueOnce(new TypeError("secret"));
		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			details: { seerrRequest: "uncertain" },
			userMessage: expect.stringContaining("Check Seerr"),
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it.each([401, 403])(
		"maps auth/me %s to a stable session-auth error",
		async (status) => {
			fetchMock.mockResolvedValueOnce(
				createErrorResponse("No session", status),
			);

			await expect(
				createClient().getCurrentUser(sessionConnection),
			).rejects.toMatchObject({
				code: ErrorCode.SEERR_AUTH_REQUIRED,
				userMessage:
					"You are not signed into this Seerr server. Open Seerr, sign in, then check again.",
			});
		},
	);

	it("blocks account changes before the request POST", async () => {
		fetchMock.mockResolvedValueOnce(
			createAccountResponse({ id: 2, displayName: "Bob" }),
		);

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_ACCOUNT_CHANGED,
			userMessage:
				"The Seerr account changed from Alice to Bob. Re-check this account in ani2arr options before requesting.",
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("blocks expired sessions before the request POST", async () => {
		fetchMock.mockResolvedValueOnce(createErrorResponse("Please sign in."));

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_AUTH_REQUIRED,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("does not mistake a blocklist policy for an API-key permission error", async () => {
		fetchMock.mockResolvedValueOnce(
			createErrorResponse("This media is blocklisted."),
		);
		await expect(
			createClient().requestMedia(movieRequest, apiKeyConnection),
		).rejects.toMatchObject({
			code: ErrorCode.API_ERROR,
			details: { status: 403, providerMessage: "This media is blocklisted." },
		});
	});

	it("preserves quota errors when the session remains valid", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockResolvedValueOnce(createErrorResponse("Movie Quota exceeded."))
			.mockResolvedValueOnce(createAccountResponse());

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_QUOTA_EXCEEDED,
			userMessage: "Seerr rejected the request: Movie Quota exceeded.",
		});
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it("preserves permission errors when the session remains valid", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockResolvedValueOnce(
				createErrorResponse(
					"You do not have permission to make movie requests.",
				),
			)
			.mockResolvedValueOnce(createAccountResponse());

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_PERMISSION_DENIED,
			userMessage:
				"Seerr rejected the request: You do not have permission to make movie requests.",
		});
	});

	it("detects CSRF rejection without requesting cookie permission", async () => {
		fetchMock
			.mockResolvedValueOnce(createAccountResponse())
			.mockResolvedValueOnce(createErrorResponse("invalid csrf token"))
			.mockResolvedValueOnce(createAccountResponse());

		await expect(
			createClient().requestMedia(movieRequest, sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_CSRF_REQUIRED,
			userMessage:
				"Seerr requires CSRF validation for this session. Enable CSRF support to let ani2arr read only this server's XSRF token.",
		});
	});

	it("directs API-key CSRF failures to browser-session authentication", async () => {
		fetchMock.mockResolvedValueOnce(createErrorResponse("invalid csrf token"));
		const getCsrfToken = vi.fn(async () => "xsrf-secret");

		await expect(
			createClient(true, getCsrfToken).requestMedia(
				movieRequest,
				apiKeyConnection,
			),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_CSRF_REQUIRED,
			userMessage:
				"Seerr CSRF protection blocks API-key request creation. Switch to browser-session authentication and enable CSRF support to create requests.",
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(getCsrfToken).not.toHaveBeenCalled();
		const request = fetchMock.mock.calls[0]?.[1];
		if (!request) throw new Error("Expected fetch request options.");
		expect(request.credentials).toBe("omit");
		expect(new Headers(request.headers).get("X-Api-Key")).toBe("secret");
	});

	it("translates passive read expiry into auth-required state", async () => {
		fetchMock
			.mockResolvedValueOnce(createErrorResponse("Forbidden"))
			.mockResolvedValueOnce(createErrorResponse("Please sign in."));

		await expect(
			createClient().getMediaStatus(
				{ mediaType: "movie", tmdbId: parseTmdbId(123) },
				sessionConnection,
			),
		).rejects.toMatchObject({
			code: ErrorCode.SEERR_AUTH_REQUIRED,
		});
	});

	it("fails before fetch when host permission is missing", async () => {
		await expect(
			createClient(false).getCurrentUser(sessionConnection),
		).rejects.toMatchObject({
			code: ErrorCode.PERMISSION_ERROR,
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("keeps provider error bodies bounded and redacted", async () => {
		const message = `Bad ${apiKeyConnection.url} key secret ${"x".repeat(5000)}`;
		fetchMock.mockResolvedValueOnce(createErrorResponse(message, 500, "Error"));

		await expect(
			createClient().getCurrentUser(apiKeyConnection),
		).rejects.toSatisfy((error: unknown) => {
			const value = error as {
				userMessage: string;
				details: { providerMessage: string };
			};
			return (
				!value.userMessage.includes("secret") &&
				!value.userMessage.includes(apiKeyConnection.url) &&
				value.details.providerMessage.length <= 240
			);
		});
	});

	it.each([
		[200, apiKeyConnection, ErrorCode.NETWORK_ERROR],
		[500, apiKeyConnection, ErrorCode.NETWORK_ERROR],
		[200, sessionConnection, ErrorCode.SEERR_SESSION_UNAVAILABLE],
		[500, sessionConnection, ErrorCode.SEERR_SESSION_UNAVAILABLE],
	])(
		"times out stalled HTTP %s bodies in $auth.mode mode",
		async (status, connection, code) => {
			vi.useFakeTimers();
			fetchMock.mockImplementation(async (_input, init) => {
				const response = new Response(null, { status });
				const read = () =>
					new Promise<never>((_resolve, reject) => {
						init?.signal?.addEventListener("abort", () =>
							reject(new DOMException("Aborted", "AbortError")),
						);
					});
				vi.spyOn(response, status === 200 ? "json" : "text").mockImplementation(
					read,
				);
				return response;
			});
			let error: unknown;
			const request = createClient()
				.getCurrentUser(connection)
				.catch((error_: unknown) => {
					error = error_;
				});
			await vi.advanceTimersByTimeAsync(14_999);
			expect(error).toBeUndefined();
			await vi.advanceTimersByTimeAsync(1);
			expect(error).toMatchObject({ code });
			await request;
			expect(vi.getTimerCount()).toBe(0);
		},
	);

	it("cleans up deadlines for success, malformed JSON, empty and HTTP error responses", async () => {
		vi.useFakeTimers();
		fetchMock.mockResolvedValueOnce(createAccountResponse());
		await expect(
			createClient().getCurrentUser(apiKeyConnection),
		).resolves.toMatchObject({ id: 1 });
		expect(vi.getTimerCount()).toBe(0);

		fetchMock.mockResolvedValueOnce(new Response("not json"));
		await expect(
			createClient().getCurrentUser(apiKeyConnection),
		).rejects.toMatchObject({
			code: ErrorCode.API_ERROR,
			userMessage: "Seerr returned an invalid API response.",
		});
		expect(vi.getTimerCount()).toBe(0);

		fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
		await expect(
			createClient().getCurrentUser(apiKeyConnection),
		).rejects.toMatchObject({
			code: ErrorCode.API_ERROR,
			userMessage: "Seerr returned an empty API response.",
		});
		expect(vi.getTimerCount()).toBe(0);

		fetchMock.mockResolvedValueOnce(createErrorResponse("Bad request", 500));
		await expect(
			createClient().getCurrentUser(apiKeyConnection),
		).rejects.toMatchObject({ code: ErrorCode.API_ERROR });
		expect(vi.getTimerCount()).toBe(0);
	});

	it("preserves the 15-second timeout for session transport", async () => {
		vi.useFakeTimers();
		fetchMock.mockImplementation(
			(_input, init) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => {
						reject(new DOMException("Aborted", "AbortError"));
					});
				}),
		);

		const request = createClient().getCurrentUser(sessionConnection);
		const rejection = expect(request).rejects.toMatchObject({
			code: ErrorCode.SEERR_SESSION_UNAVAILABLE,
			message: "Seerr session request timed out.",
		});
		await vi.advanceTimersByTimeAsync(15_000);

		await rejection;
	});

	it("shares an in-flight media read between status and details", async () => {
		const response = Promise.withResolvers<Response>();
		fetchMock.mockReturnValueOnce(response.promise);
		const client = createClient();
		const input = { mediaType: "movie" as const, tmdbId: parseTmdbId(123) };

		const status = client.getMediaStatus(input, apiKeyConnection);
		const details = client.getMediaDetails(input, apiKeyConnection);
		await Promise.resolve();
		expect(fetchMock).toHaveBeenCalledOnce();

		response.resolve(
			Response.json({ id: 123, title: "Movie", mediaInfo: { status: 5 } }),
		);

		await expect(Promise.all([status, details])).resolves.toEqual([
			{ target: "available", overall: "available" },
			{ ...input, title: "Movie", status: "available" },
		]);
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it.each(["success", "failure"])(
		"isolates a pending media %s across a same-URL API-key rotation",
		async (outcome) => {
			const oldResponse = Promise.withResolvers<Response>();
			const newResponse = Promise.withResolvers<Response>();
			fetchMock
				.mockReturnValueOnce(oldResponse.promise)
				.mockReturnValueOnce(newResponse.promise);
			const client = createClient();
			const input = {
				mediaType: "movie" as const,
				tmdbId: movieRequest.mediaId,
			};
			const next = {
				...apiKeyConnection,
				auth: { mode: "apiKey", apiKey: "next-key" },
			} satisfies SeerrConnection;
			const oldRead = client.getMediaStatus(input, apiKeyConnection);
			const superseded = {
				code: ErrorCode.CONFIGURATION_ERROR,
				message: "Seerr read was superseded.",
				details: {},
			};
			const oldRejection = expect(oldRead).rejects.toMatchObject(superseded);
			await Promise.resolve();
			expect(fetchMock).toHaveBeenCalledOnce();

			client.clearMediaCache(next);
			client.clearMediaCache(); // An ordinary clear must not reopen admission.
			const newRead = client.getMediaDetails(input, next);
			await expect(
				client.getMediaDetails(input, apiKeyConnection),
			).rejects.toMatchObject(superseded);
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(
				new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("X-Api-Key"),
			).toBe("next-key");

			oldResponse.resolve(
				outcome === "success"
					? Response.json({ id: 123, title: "Old movie" })
					: createErrorResponse("Old private provider response", 500),
			);
			await oldRejection;
			const sharedRead = client.getMediaStatus(input, next);
			newResponse.resolve(
				Response.json({
					id: 123,
					title: "New movie",
					mediaInfo: { status: 5 },
				}),
			);
			await expect(newRead).resolves.toMatchObject({
				title: "New movie",
				status: "available",
			});
			await expect(sharedRead).resolves.toEqual({
				target: "available",
				overall: "available",
			});
			expect(fetchMock).toHaveBeenCalledTimes(2);
		},
	);

	it.each(["search", "settings", "preview"] as const)(
		"supersedes pending %s reads without blocking explicit draft validation",
		async (kind) => {
			const response = Promise.withResolvers<Response>();
			fetchMock
				.mockReturnValueOnce(response.promise)
				.mockResolvedValueOnce(createAccountResponse());
			const client = createClient();
			const read = () => {
				if (kind === "search")
					return client.searchMedia("movie", apiKeyConnection);
				if (kind === "preview")
					return client.getPreviewData("user/1/quota", apiKeyConnection);
				return client.getPublicSettings(apiKeyConnection);
			};
			const pending = read();
			const superseded = { message: "Seerr read was superseded.", details: {} };
			const rejection = expect(pending).rejects.toMatchObject(superseded);
			await Promise.resolve();
			expect(fetchMock).toHaveBeenCalledOnce();

			if (kind === "preview")
				expect(fetchMock.mock.calls[0]?.[1]?.cache).toBe("no-store");
			client.clearMediaCache(null);
			await expect(read()).rejects.toMatchObject(superseded);
			expect(fetchMock).toHaveBeenCalledOnce();
			response.resolve(
				Response.json({ results: [], partialRequestsEnabled: false }),
			);
			await rejection;
			await expect(
				client.validateConnection(apiKeyConnection),
			).resolves.toMatchObject({ account: { id: 1 } });
		},
	);

	it("returns the old POST's success without deleting the new connection's media", async () => {
		const postResponse = Promise.withResolvers<Response>();
		fetchMock
			.mockReturnValueOnce(postResponse.promise)
			.mockResolvedValueOnce(Response.json({ id: 123, title: "New movie" }));
		const client = createClient();
		const input = { mediaType: "movie" as const, tmdbId: movieRequest.mediaId };
		const next = {
			...apiKeyConnection,
			auth: { mode: "apiKey", apiKey: "next-key" },
		} satisfies SeerrConnection;
		const post = client.requestMedia(movieRequest, apiKeyConnection);
		await Promise.resolve();
		expect(fetchMock).toHaveBeenCalledOnce();

		client.clearMediaCache(next);
		await expect(client.getMediaDetails(input, next)).resolves.toMatchObject({
			title: "New movie",
		});
		postResponse.resolve(Response.json(createdMovie, { status: 201 }));
		await expect(post).resolves.toEqual(createdMovie);
		await expect(client.getMediaDetails(input, next)).resolves.toMatchObject({
			title: "New movie",
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("reuses media within the five-minute TTL", async () => {
		vi.useFakeTimers();
		fetchMock.mockResolvedValueOnce(
			Response.json({ id: 123, mediaInfo: { status: 5 } }),
		);
		const client = createClient();
		const input = { mediaType: "movie" as const, tmdbId: parseTmdbId(123) };

		await client.getMediaStatus(input, apiKeyConnection);
		await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1);

		await expect(
			client.getMediaStatus(input, apiKeyConnection),
		).resolves.toEqual({
			target: "available",
			overall: "available",
		});
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("fetches fresh media after the five-minute TTL", async () => {
		vi.useFakeTimers();
		fetchMock
			.mockResolvedValueOnce(Response.json({ id: 123 }))
			.mockResolvedValueOnce(
				Response.json({ id: 123, mediaInfo: { status: 5 } }),
			);
		const client = createClient();
		const input = { mediaType: "movie" as const, tmdbId: parseTmdbId(123) };

		await client.getMediaStatus(input, apiKeyConnection);
		await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1);

		await expect(
			client.getMediaStatus(input, apiKeyConnection),
		).resolves.toEqual({
			target: "available",
			overall: "available",
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("drops the cached media after a successful request", async () => {
		fetchMock
			.mockResolvedValueOnce(Response.json({ id: 123 }))
			.mockResolvedValueOnce(Response.json(createdMovie, { status: 201 }))
			.mockResolvedValueOnce(
				Response.json({ id: 123, mediaInfo: { status: 2 } }),
			);
		const client = createClient();
		const input = { mediaType: "movie" as const, tmdbId: movieRequest.mediaId };

		await client.getMediaStatus(input, apiKeyConnection);
		await client.requestMedia(movieRequest, apiKeyConnection);

		await expect(
			client.getMediaStatus(input, apiKeyConnection),
		).resolves.toEqual({
			target: "pending",
			overall: "pending",
		});
		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(fetchMock.mock.calls[2]?.[0]).toBe(
			"https://seerr.example/api/v1/movie/123",
		);
	});

	it("derives different season targets from one TV media read", async () => {
		fetchMock.mockResolvedValueOnce(
			Response.json({
				id: 456,
				seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }],
				mediaInfo: {
					status: 4,
					seasons: [{ seasonNumber: 1, status: 5 }],
					requests: [{ status: 1, seasons: [{ seasonNumber: 2 }] }],
				},
			}),
		);
		const client = createClient();
		const input = { mediaType: "tv" as const, tmdbId: parseTmdbId(456) };

		await expect(
			client.getMediaStatus({ ...input, seasons: [1] }, apiKeyConnection),
		).resolves.toEqual({ target: "available", overall: "partial" });
		await expect(
			client.getMediaStatus({ ...input, seasons: [2] }, apiKeyConnection),
		).resolves.toEqual({ target: "pending", overall: "partial" });
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it("reads status, search results, and base-path-safe endpoints", async () => {
		const basePathConnection: SeerrConnection = {
			...apiKeyConnection,
			url: "https://seerr.example/base",
		};
		fetchMock
			.mockResolvedValueOnce(Response.json({ mediaInfo: { status: 5 } }))
			.mockResolvedValueOnce(Response.json({ results: [] }));

		await expect(
			createClient().getMediaStatus(
				{ mediaType: "movie", tmdbId: parseTmdbId(123) },
				basePathConnection,
			),
		).resolves.toEqual({ target: "available", overall: "available" });
		await expect(
			createClient().searchMedia("one piece", basePathConnection),
		).resolves.toEqual([]);

		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"https://seerr.example/base/api/v1/movie/123",
		);
		expect(fetchMock.mock.calls[1]?.[0]).toBe(
			"https://seerr.example/base/api/v1/search?query=one%20piece",
		);
	});
});
