/** React Query hooks for Seerr connection checks, media status, and requests. */
// src/queries/seerr.ts

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getProviderConnectionScope } from "@/providers/settings/provider-connection.validation";
import type { SeerrConnection } from "@/providers/seerr/types";
import { getAni2arrApi } from "@/rpc";
import type {
	GetSeerrMediaDetailsInput,
	GetSeerrMediaDetailsOutput,
	GetSeerrPublicSettingsOutput,
	GetSeerrLinkedAniListEntriesInput,
	GetSeerrLinkedAniListEntriesOutput,
	GetSeerrMediaStatusInput,
	GetSeerrMediaStatusOutput,
	GetSeerrTargetInput,
	RequestInSeerrInput,
	RequestInSeerrOutput,
	SearchSeerrMediaOutput,
	SeerrConnectionCheckOutput,
	SeerrRequestTarget,
	SetManualSeerrTargetInput,
	ClearManualSeerrTargetInput,
} from "@/rpc/types";
import { ErrorCode, type ExtensionError } from "@/shared/errors/error.types";
import { createError, normalizeError } from "@/shared/errors/error-utils";
import {
	normalizeSeerrMediaStatusRequest,
	normalizeSeerrSearchRequest,
	normalizeSeerrTargetRequest,
	queryKeys,
} from "./query-keys";
import {
	invalidateAfterMappingsRevision,
	invalidateAfterSeerrRequest,
} from "./invalidation";
import { getOrCreateSeerrRequestOrigin } from "./query-client";

const NON_RETRYABLE_SEERR_ERRORS = new Set<ErrorCode>([
	ErrorCode.SEERR_AUTH_REQUIRED,
	ErrorCode.SEERR_ACCOUNT_CHANGED,
	ErrorCode.SEERR_SESSION_UNAVAILABLE,
	ErrorCode.SEERR_CSRF_REQUIRED,
	ErrorCode.SEERR_PERMISSION_DENIED,
	ErrorCode.SEERR_QUOTA_EXCEEDED,
]);

function shouldRetrySeerrQuery(
	failureCount: number,
	error: ExtensionError,
): boolean {
	return (
		failureCount < 1 &&
		error.details?.status !== 404 &&
		!NON_RETRYABLE_SEERR_ERRORS.has(error.code)
	);
}

export const useConfiguredSeerrConnectionCheck = (options: {
	configuredConnection?: SeerrConnection | null;
	enabled?: boolean;
}) =>
	useQuery<SeerrConnectionCheckOutput, ExtensionError>({
		queryKey: queryKeys.seerrConnection(
			options.configuredConnection
				? `${options.configuredConnection.auth.mode}:${getProviderConnectionScope(
						options.configuredConnection,
					)}`
				: "configured",
		),
		queryFn: () => getAni2arrApi().checkConfiguredSeerrConnection(),
		enabled: (options.enabled ?? true) && Boolean(options.configuredConnection),
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		refetchOnMount: "always",
		retry: 0,
	});

export const useSeerrMediaStatus = (options: {
	requestInput: GetSeerrMediaStatusInput | RequestInSeerrInput | null;
	enabled?: boolean;
}) => {
	const request =
		options.requestInput === null
			? null
			: normalizeSeerrMediaStatusRequest(options.requestInput);

	return useQuery<GetSeerrMediaStatusOutput, ExtensionError>({
		queryKey: queryKeys.seerrMediaStatus(request),
		queryFn: async () => {
			if (request === null) {
				throw new Error(
					"Seerr request input is required to check media status.",
				);
			}

			return getAni2arrApi().getSeerrMediaStatus(request);
		},
		enabled: (options.enabled ?? true) && request !== null,
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
		retry: shouldRetrySeerrQuery,
	});
};

export const useSeerrTarget = (
	input: GetSeerrTargetInput | null,
	options?: { enabled?: boolean },
) => {
	const request = input === null ? null : normalizeSeerrTargetRequest(input);
	return useQuery<SeerrRequestTarget | null, ExtensionError>({
		queryKey:
			request === null
				? [...queryKeys.seerrTargetsRoot(), "single", null]
				: queryKeys.seerrTarget(request),
		queryFn: async () => {
			if (request === null) throw new Error("Seerr target input is required.");
			return getAni2arrApi().getSeerrTarget(request);
		},
		enabled: (options?.enabled ?? true) && request !== null,
		staleTime: 10 * 60 * 1000,
		gcTime: 60 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
};

export const useSeerrMediaDetails = (options: {
	input: GetSeerrMediaDetailsInput | null;
	enabled?: boolean;
}) =>
	useQuery<GetSeerrMediaDetailsOutput, ExtensionError>({
		queryKey: queryKeys.seerrMediaDetails(options.input),
		queryFn: async () => {
			if (options.input === null) {
				throw new Error("Seerr media details input is required.");
			}

			return getAni2arrApi().getSeerrMediaDetails(options.input);
		},
		enabled: (options.enabled ?? true) && options.input !== null,
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		retry: shouldRetrySeerrQuery,
	});

export const useSeerrPublicSettings = (options?: { enabled?: boolean }) =>
	useQuery<GetSeerrPublicSettingsOutput, ExtensionError>({
		queryKey: queryKeys.seerrPublicSettings(),
		queryFn: () => getAni2arrApi().getSeerrPublicSettings(),
		enabled: options?.enabled ?? true,
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		retry: shouldRetrySeerrQuery,
	});

export const useSeerrLinkedAniListEntries = (options: {
	input: GetSeerrLinkedAniListEntriesInput | null;
	enabled?: boolean;
}) =>
	useQuery<GetSeerrLinkedAniListEntriesOutput, ExtensionError>({
		queryKey: queryKeys.seerrLinkedAniListEntries(options.input),
		queryFn: async () => {
			if (options.input === null) {
				throw new Error("Seerr linked AniList input is required.");
			}

			return getAni2arrApi().getSeerrLinkedAniListEntries(options.input);
		},
		enabled: (options.enabled ?? true) && options.input !== null,
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		retry: shouldRetrySeerrQuery,
	});

export const useSeerrSearch = (options: {
	query: string;
	enabled?: boolean;
}) => {
	const request = normalizeSeerrSearchRequest(options);

	return useQuery<SearchSeerrMediaOutput, ExtensionError>({
		queryKey: queryKeys.seerrSearch(request),
		queryFn: () => getAni2arrApi().searchSeerrMedia(request),
		enabled: (options.enabled ?? true) && request.query.length > 0,
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		retry: shouldRetrySeerrQuery,
	});
};

// Successful target writes publish the same revision as Arr mapping writes.
export const useSetManualSeerrTarget = () => {
	const queryClient = useQueryClient();

	return useMutation<{ ok: true }, ExtensionError, SetManualSeerrTargetInput>({
		mutationFn: (input) => getAni2arrApi().setManualSeerrTarget(input),
		onError: () => invalidateAfterMappingsRevision(queryClient),
	});
};

export const useClearManualSeerrTarget = () => {
	const queryClient = useQueryClient();

	return useMutation<{ ok: true }, ExtensionError, ClearManualSeerrTargetInput>(
		{
			mutationFn: (input) => getAni2arrApi().clearManualSeerrTarget(input),
			onError: () => invalidateAfterMappingsRevision(queryClient),
		},
	);
};

export const useRequestInSeerr = () => {
	const queryClient = useQueryClient();

	return useMutation<RequestInSeerrOutput, ExtensionError, RequestInSeerrInput>(
		{
			retry: false,
			networkMode: "always",
			mutationFn: async (input) => {
				try {
					const receipt = await getAni2arrApi().requestInSeerr(
						input,
						getOrCreateSeerrRequestOrigin(queryClient),
					);
					if (receipt) return receipt;
				} catch (error) {
					const failure = normalizeError(error);
					if (
						failure.code !== ErrorCode.UNKNOWN_ERROR &&
						failure.code !== ErrorCode.NETWORK_ERROR
					)
						throw failure;
				}
				// Losing the background reply does not mean the POST failed.
				throw createError(
					ErrorCode.API_ERROR,
					"No reliable Seerr request reply.",
					"The request may have gone through. Check Seerr before trying again.",
					{ seerrRequest: "uncertain" },
				);
			},
			onError: async (error, variables) => {
				if (error.details?.seerrRequest) {
					await invalidateAfterSeerrRequest(queryClient, variables);
				}
			},
			onSuccess: (_request, variables) => {
				// A successful request may have finished on the previous connection.
				return invalidateAfterSeerrRequest(queryClient, variables);
			},
		},
	);
};
