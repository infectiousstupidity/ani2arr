/** Coordinates full extension reset from the options page and refreshes local UI state. */
// src/options-page/hooks/use-reset-extension-state.ts

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getAni2arrApi } from "@/rpc";
import { resetAfterExtensionReset } from "@/queries/invalidation";
import { queryKeys } from "@/queries/query-keys";
import { getUserErrorMessage } from "@/shared/errors/error-utils";
import {
	createDefaultExtensionOptions,
	createDefaultPublicOptions,
} from "@/settings/schema";

export function useResetExtensionState() {
	const queryClient = useQueryClient();
	const [isResetting, setIsResetting] = useState(false);
	const [resetError, setResetError] = useState<string | null>(null);
	const [resetSuccess, setResetSuccess] = useState(false);

	const resetExtensionState = useCallback(async () => {
		setIsResetting(true);
		setResetError(null);
		setResetSuccess(false);

		try {
			const { permissionsCleared } =
				await getAni2arrApi().resetExtensionState();

			const extensionOptions = createDefaultExtensionOptions();
			const publicOptions = createDefaultPublicOptions();

			const refresh = resetAfterExtensionReset(queryClient);
			queryClient.setQueryData(queryKeys.options(), extensionOptions);
			queryClient.setQueryData(queryKeys.publicOptions(), publicOptions);
			await refresh;

			if (!permissionsCleared) {
				setResetError(
					"Local settings, mappings, and cached data were reset, but not all extension permissions could be removed. Review ani2arr’s permissions in your browser settings.",
				);
				return false;
			}
			setResetSuccess(true);
			return true;
		} catch (error) {
			setResetError(
				getUserErrorMessage(error, "Failed to reset extension state."),
			);
			return false;
		} finally {
			setIsResetting(false);
		}
	}, [queryClient]);

	return {
		resetExtensionState,
		isResetting,
		resetError,
		resetSuccess,
	};
}
