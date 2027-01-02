/** Options-page advanced settings for diagnostics, privacy details, and full reset. */
// src/options-page/pages/advanced-page.tsx

import { useState } from "react";
import { Bug, RotateCcw, ShieldCheck, TriangleAlert } from "lucide-react";
import { usePublicOptions, useUpdatePublicOptions } from "@/queries/options";
import { getUserErrorMessage } from "@/shared/errors/error-utils";
import Button from "@/shared/ui/primitives/button";
import ConfirmDialog from "@/shared/ui/primitives/confirm-dialog";
import { Switch } from "@/shared/ui/primitives/switch";
import { cn } from "@/shared/utils/cn";
import { SettingsRow, SettingsSection } from "../components/settings-section";
import type { useResetExtensionState } from "../hooks/use-reset-extension-state";

export const AdvancedPage = ({
	reset,
}: {
	reset: ReturnType<typeof useResetExtensionState>;
}) => {
	const { data: publicOptions } = usePublicOptions();
	const saveOptions = useUpdatePublicOptions();
	const [showResetDialog, setShowResetDialog] = useState(false);
	const { resetExtensionState, isResetting, resetError, resetSuccess } = reset;
	const debugLogging =
		saveOptions.isPending && saveOptions.variables.type === "debugLogging"
			? saveOptions.variables.value
			: (publicOptions?.debugLogging ?? false);

	const resetStatus =
		resetError ??
		(resetSuccess
			? "Settings, mappings, and cached data were reset. Configured provider and cookie permissions were removed or already absent."
			: null);
	const diagnosticsStatus = saveOptions.error
		? getUserErrorMessage(
				saveOptions.error,
				"Failed to save diagnostics setting.",
			)
		: null;

	const updateDebugLogging = (checked: boolean): void => {
		if (!publicOptions || saveOptions.isPending || checked === debugLogging)
			return;
		saveOptions.mutate({ type: "debugLogging", value: checked });
	};

	return (
		<div className="space-y-10">
			<SettingsSection
				title="Privacy & permissions"
				description="How ani2arr stores settings, requests host access, and talks to external services."
				icon={<ShieldCheck className="h-4 w-4" />}
				divider="none"
			>
				<div className="rounded-lg border border-border-primary/40 bg-bg-tertiary/10 p-4 text-sm leading-relaxed text-text-secondary md:p-5">
					<p>
						ani2arr does not use a developer-operated backend or analytics
						service. Provider URLs, API keys, Seerr connection mode, the last
						verified Seerr account, and extension settings are stored locally in
						the browser.
					</p>
					<ul className="mt-4 list-disc space-y-2 pl-5 text-xs leading-5">
						<li>
							For titles you hide in AniList search, ani2arr saves only the
							AniList ID and a short title in this browser. Restore individual
							titles in UI &amp; Actions or reset all settings to clear the
							list.
						</li>
						<li>
							Only the configured provider scheme and host are requested at
							runtime.
						</li>
						<li>
							Host permissions cannot be limited to subfolders, and Firefox
							cannot limit them by port.
						</li>
						<li>
							Provider API keys are sent only to their configured provider URLs.
							HTTP provider URLs send API keys in cleartext; use HTTPS outside
							trusted localhost or LAN setups.
						</li>
						<li>
							Seerr session cookies remain browser-managed; ani2arr does not
							store or expose their values.
						</li>
						<li>
							Optional cookie permission is requested only after a CSRF
							rejection and an explicit user click; ani2arr then reads only the
							configured Seerr host&apos;s XSRF-TOKEN.
						</li>
						<li>
							On AniList, AniChart, and MyAnimeList, ani2arr can show library
							status, matched titles, saved defaults, root folders, quality
							profiles, tags, and search results.
						</li>
						<li>
							ani2arr sends AniList IDs to AniList GraphQL and MyAnimeList IDs
							to Jikan for metadata. It downloads public AniBridge mappings from
							GitHub.
						</li>
					</ul>
					<p className="mt-4 text-xs">
						Full policy text is available in the repository PRIVACY.md file.
					</p>
				</div>
			</SettingsSection>

			<SettingsSection
				title="Diagnostics"
				icon={<Bug className="h-4 w-4" />}
				divider="top"
			>
				<SettingsRow
					id="advanced-debug-logging"
					label="Debug logging"
					description="Enable verbose console output for troubleshooting."
					inlineOnMobile={true}
				>
					<Switch
						id="advanced-debug-logging"
						checked={debugLogging}
						disabled={!publicOptions}
						aria-disabled={saveOptions.isPending || !publicOptions}
						className="aria-disabled:cursor-wait"
						onCheckedChange={updateDebugLogging}
					/>
				</SettingsRow>
				{diagnosticsStatus ? (
					<p className="text-sm font-semibold text-error" role="alert">
						{diagnosticsStatus} Try toggling debug logging again.
					</p>
				) : null}
			</SettingsSection>

			<SettingsSection
				title="Danger zone"
				description="Reset ani2arr local state when you need a clean extension setup."
				icon={<TriangleAlert className="h-4 w-4" />}
				divider="top"
			>
				<div className="flex flex-col gap-4 rounded-lg border border-error/20 bg-error/5 p-4 sm:flex-row sm:items-center sm:justify-between">
					<div className="min-w-0">
						<p className="mt-1 text-xs leading-relaxed text-text-secondary">
							Clears local settings, hidden anime, mappings, and cached data,
							and attempts to remove provider and cookie permissions. Provider
							libraries and browser sign-ins are not affected.
						</p>
						<div
							role="status"
							aria-live="polite"
							className={cn(
								"mt-2 min-h-4 text-xs font-medium",
								resetError ? "text-error" : "text-success",
							)}
						>
							{resetStatus}
						</div>
					</div>
					<Button
						type="button"
						variant="destructive"
						onClick={() => setShowResetDialog(true)}
						disabled={isResetting}
						className="shrink-0"
					>
						<RotateCcw className="mr-2 h-4 w-4" />
						{isResetting ? "Resetting..." : "Reset all settings"}
					</Button>
				</div>
			</SettingsSection>

			<ConfirmDialog
				open={showResetDialog}
				onOpenChange={setShowResetDialog}
				title="Reset all settings?"
				description="This clears local settings, hidden anime, mappings, and cached data, and attempts to remove provider and cookie permissions. Provider libraries and browser sign-ins are not affected."
				confirmText="Reset"
				cancelText="Cancel"
				onCancel={() => setShowResetDialog(false)}
				onConfirm={() => {
					void resetExtensionState();
				}}
			/>
		</div>
	);
};
