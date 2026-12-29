/** Shared React Query client defaults for extension page entrypoints. */
// src/queries/query-client.ts

import { QueryClient } from "@tanstack/react-query";

const seerrRequestOrigins = new WeakMap<QueryClient, string>();

export function getOrCreateSeerrRequestOrigin(
	queryClient: QueryClient,
): string {
	let origin = seerrRequestOrigins.get(queryClient);
	if (origin === undefined) {
		origin = crypto.randomUUID();
		seerrRequestOrigins.set(queryClient, origin);
	}
	return origin;
}

type ExtensionQueryClientOptions = {
	staleTime?: number;
	retry?: boolean | number;
};

export function createExtensionQueryClient(
	options?: ExtensionQueryClientOptions,
): QueryClient {
	return new QueryClient({
		defaultOptions: {
			// RPC writes must run now or fail, never queue for a later reconnect.
			mutations: { networkMode: "always", retry: false },
			queries: {
				staleTime: options?.staleTime ?? 5 * 60 * 1000,
				gcTime: 30 * 60 * 1000,
				refetchOnWindowFocus: false,
				retry: options?.retry ?? 1,
			},
		},
	});
}
