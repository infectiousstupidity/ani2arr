// @vitest-environment happy-dom
import {
	QueryClient,
	QueryClientProvider,
	QueryObserver,
} from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { storage } from "wxt/utils/storage";
import { parseTmdbId } from "@/providers/schemas";
import { seerrHandlers } from "@/rpc/handlers/seerr.handlers";
import {
	providerConnectionRevisionItem,
	SEERR_REQUEST_REVISION_CHANGE_KEY,
} from "@/rpc/revision-signals";
import type { RequestInSeerrInput } from "@/rpc/types";
import { normalizeSeerrMediaStatusRequest, queryKeys } from "./query-keys";
import { useRequestInSeerr } from "./seerr";
import { useA2aBroadcasts } from "./use-a2a-broadcasts";

const requestMedia = vi.hoisted(() => vi.fn());

vi.mock("@/background/api-services", () => ({
	seerrClient: { requestMedia },
}));
vi.mock("@/background/provider-config", () => ({
	requireSeerrConnection: async () => ({
		url: "https://seerr.example",
		auth: { mode: "session" },
	}),
}));
vi.mock("@/rpc", () => ({ getAni2arrApi: () => seerrHandlers }));

const input = {
	mediaType: "tv",
	tmdbId: parseTmdbId(123),
	seasons: [1],
} satisfies RequestInSeerrInput;
const request = { id: 42, status: 1 };

function Receiver() {
	useA2aBroadcasts();
	return null;
}

it("refetches the requested media in both contexts without repeating the origin's refetch", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const origin = new QueryClient();
	const receiver = new QueryClient();
	const movie = { mediaType: "movie", tmdbId: input.tmdbId } as const;
	const otherId = { ...input, tmdbId: parseTmdbId(456) };
	const statusKey = (target: RequestInSeerrInput) =>
		queryKeys.seerrMediaStatus(normalizeSeerrMediaStatusRequest(target));
	const affected = [
		statusKey(input),
		statusKey({ ...input, seasons: [2] }),
		queryKeys.seerrMediaDetails(input),
	];
	const unrelated = [
		statusKey(movie),
		statusKey(otherId),
		queryKeys.seerrMediaDetails(movie),
		queryKeys.seerrMediaDetails(otherId),
	];
	let requested = false;
	requestMedia.mockImplementationOnce(async () => {
		requested = true;
		return request;
	});

	const queries = [origin, receiver].flatMap((client) =>
		[...affected, ...unrelated].map((queryKey, index) => {
			const matches = index < affected.length;
			const queryFn = vi.fn(async () =>
				requested && matches ? "pending" : "not-requested",
			);
			const observer = new QueryObserver(client, {
				queryKey,
				queryFn,
				initialData: "not-requested",
				staleTime: Infinity,
			});
			return {
				client,
				queryKey,
				queryFn,
				matches,
				unsubscribe: observer.subscribe(() => {}),
			};
		}),
	);

	let mutate: ReturnType<typeof useRequestInSeerr>["mutateAsync"] | undefined;
	function Origin() {
		useA2aBroadcasts();
		const { mutateAsync } = useRequestInSeerr();
		useEffect(() => {
			mutate = mutateAsync;
		}, [mutateAsync]);
		return null;
	}
	const root = createRoot(document.createElement("div"));
	const mountContexts = () =>
		root.render(
			<>
				<QueryClientProvider client={origin}>
					<Origin />
				</QueryClientProvider>
				<QueryClientProvider client={receiver}>
					<Receiver />
				</QueryClientProvider>
			</>,
		);
	try {
		await act(async () => mountContexts());
		await act(async () => {
			if (!mutate) throw new Error("Origin was not mounted");
			await expect(mutate(input)).resolves.toEqual(request);
		});
		await vi.waitFor(() => {
			for (const queryKey of affected) {
				expect(receiver.getQueryData(queryKey)).toBe("pending");
			}
		});
		const { [SEERR_REQUEST_REVISION_CHANGE_KEY]: revision } =
			await fakeBrowser.storage.local.get(SEERR_REQUEST_REVISION_CHANGE_KEY);
		if (revision === null || typeof revision !== "object") {
			throw new Error("Expected a stored Seerr revision");
		}
		await act(async () => {
			await fakeBrowser.storage.onChanged.trigger(
				{
					[SEERR_REQUEST_REVISION_CHANGE_KEY]: {
						oldValue: revision,
						newValue: { ...revision },
					},
				},
				"local",
			);
		});
		for (const { client, queryKey, queryFn, matches } of queries) {
			expect(queryFn).toHaveBeenCalledTimes(matches ? 1 : 0);
			expect(client.getQueryData(queryKey)).toBe(
				matches ? "pending" : "not-requested",
			);
		}
	} finally {
		await act(async () => root.unmount());
		for (const { unsubscribe } of queries) unsubscribe();
		origin.clear();
		receiver.clear();
	}
});

it("discards previous connection data and pending results in both contexts", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const activeKey = queryKeys.providerLookup("sonarr", { term: "active" });
	const inactiveKey = queryKeys.providerLookup("sonarr", { term: "inactive" });
	const unrelatedKeys = [
		queryKeys.providerLookup("radarr", { term: "active" }),
		queryKeys.seerrMediaDetails(input),
	];
	const oldRequest = Promise.withResolvers<string>();
	const newRequest = Promise.withResolvers<string>();
	const error = new Error("new connection failed");
	const contexts = ["first tab", "second tab"].map((tab) => {
		const client = new QueryClient();
		client.setQueryData(activeKey, "previous account");
		client.setQueryData(inactiveKey, "previous account");
		const queryFn = vi
			.fn(() => newRequest.promise)
			.mockImplementationOnce(() => oldRequest.promise);
		const active = new QueryObserver(client, {
			queryKey: activeKey,
			queryFn,
			staleTime: Infinity,
			retry: false,
		});
		const unrelatedQueryFn = vi.fn(async () => "unexpected refresh");
		const unsubscribe = [active.subscribe(() => {})];
		for (const queryKey of unrelatedKeys) {
			client.setQueryData(queryKey, "unrelated account");
			const observer = new QueryObserver(client, {
				queryKey,
				queryFn: unrelatedQueryFn,
				staleTime: Infinity,
			});
			unsubscribe.push(observer.subscribe(() => {}));
		}
		return { tab, client, active, queryFn, unrelatedQueryFn, unsubscribe };
	});
	const root = createRoot(document.createElement("div"));
	const mountContexts = () =>
		root.render(
			contexts.map(({ client, tab }) => (
				<QueryClientProvider client={client} key={tab}>
					<Receiver />
				</QueryClientProvider>
			)),
		);
	try {
		await act(async () => mountContexts());
		for (const { active, queryFn } of contexts) {
			void active.refetch();
			expect(queryFn).toHaveBeenCalledOnce();
			expect(active.getCurrentResult().data).toBe("previous account");
		}

		await act(async () => {
			await storage.setItems([providerConnectionRevisionItem("sonarr")]);
		});
		await vi.waitFor(() => {
			for (const { client, active, queryFn } of contexts) {
				expect(queryFn).toHaveBeenCalledTimes(2);
				expect(active.getCurrentResult()).toMatchObject({
					data: undefined,
					fetchStatus: "fetching",
				});
				expect(client.getQueryData(inactiveKey)).toBeUndefined();
			}
		});

		await act(async () => oldRequest.resolve("late previous-account response"));
		for (const { active } of contexts) {
			expect(active.getCurrentResult()).toMatchObject({
				data: undefined,
				fetchStatus: "fetching",
			});
		}

		await act(async () => newRequest.reject(error));
		await vi.waitFor(() => {
			for (const { client, active, unrelatedQueryFn } of contexts) {
				expect(active.getCurrentResult()).toMatchObject({
					status: "error",
					error,
					data: undefined,
				});
				expect(unrelatedQueryFn).not.toHaveBeenCalled();
				for (const queryKey of unrelatedKeys) {
					expect(client.getQueryData(queryKey)).toBe("unrelated account");
				}
			}
		});
	} finally {
		await act(async () => root.unmount());
		for (const { client, unsubscribe } of contexts) {
			for (const stop of unsubscribe) stop();
			client.clear();
		}
	}
});

it("does not publish a storage change when the remote request fails", async () => {
	const storageChanged = vi.fn();
	fakeBrowser.storage.onChanged.addListener(storageChanged);
	const error = new Error("remote request failed");
	requestMedia.mockRejectedValueOnce(error);

	await expect(seerrHandlers.requestInSeerr(input)).rejects.toBe(error);

	expect(storageChanged).not.toHaveBeenCalled();
	expect(await fakeBrowser.storage.local.get(null)).toEqual({});
});

it("preserves a successful remote request when the storage write fails", async () => {
	const write = vi
		.spyOn(fakeBrowser.storage.local, "set")
		.mockRejectedValueOnce(new Error("storage unavailable"));
	requestMedia.mockResolvedValueOnce(request);

	await expect(seerrHandlers.requestInSeerr(input)).resolves.toEqual(request);

	expect(write).toHaveBeenCalledOnce();
});
