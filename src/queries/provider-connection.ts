/** React Query hook for stored Arr connection checks. */

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/queries/query-keys";
import type { Provider } from "@/providers/types";
import { getAni2arrApi } from "@/rpc";
import type { ExtensionError } from "@/shared/errors/error.types";

export const useProviderConnectionCheck = (options: {
	provider: Provider;
	enabled: boolean;
}) =>
	useQuery<{ version: string }, ExtensionError>({
		queryKey: queryKeys.providerConnection(options.provider),
		queryFn: () =>
			options.provider === "sonarr"
				? getAni2arrApi().testSonarrConnection()
				: getAni2arrApi().testRadarrConnection(),
		enabled: options.enabled,
		staleTime: 60 * 1000,
		refetchOnWindowFocus: false,
		refetchOnMount: "always",
		retry: 0,
	});
