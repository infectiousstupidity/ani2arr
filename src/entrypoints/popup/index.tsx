/** Popup quick settings entrypoint for provider state and UI visibility toggles. */
// src/entrypoints/popup/index.tsx

import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Settings } from "lucide-react";
import { browser } from "wxt/browser";
import { openOptionsPage } from "@/rpc/runtime-messages";
import { createExtensionQueryClient } from "@/queries/query-client";
import {
	usePublicOptions,
	usePublicOptionsQuerySync,
	useUpdatePublicOptions,
} from "@/queries/options";
import { getProviderLabel } from "@/providers/provider-labels";
import {
	RadarrIcon,
	SeerrIcon,
	SonarrIcon,
} from "@/features/provider-ui/provider-icons";
import type { UiOptions } from "@/settings/types";
import Button from "@/shared/ui/primitives/button";
import { Switch } from "@/shared/ui/primitives/switch";
import TooltipWrapper, {
	TooltipProvider,
} from "@/shared/ui/primitives/tooltip";
import "./style.css";

const extensionVersion = browser.runtime.getManifest().version;
const queryClient = createExtensionQueryClient();

const connections = [
	{ provider: "sonarr", label: getProviderLabel("sonarr"), Icon: SonarrIcon },
	{ provider: "radarr", label: getProviderLabel("radarr"), Icon: RadarrIcon },
	{ provider: "seerr", label: "Seerr", Icon: SeerrIcon },
] as const;

function ProviderRow({
	connection,
	configured,
	showControls,
	ui,
}: {
	connection: (typeof connections)[number];
	configured: boolean;
	showControls: boolean;
	ui: UiOptions;
}): React.JSX.Element {
	const { provider, label, Icon } = connection;
	const openLabel = i18n.t("popup.openProviderSettings", [label]);
	// Keep each optimistic value visible until its saved snapshot reaches the cache.
	const browseSave = useUpdatePublicOptions({ waitForSnapshot: true });
	const animeSave = useUpdatePublicOptions({ waitForSnapshot: true });
	const browse = ui.browseCards[provider];
	const patch =
		browseSave.isPending && browseSave.variables.type === "browseCard"
			? browseSave.variables.patch
			: undefined;
	const enabled = patch?.enabled ?? browse.enabled;
	const checked =
		animeSave.isPending && animeSave.variables.type === "animePage"
			? animeSave.variables.enabled
			: ui.animePages[provider].enabled;
	const error = browseSave.error ?? animeSave.error;
	return (
		<>
			<tr className="h-[63px] border-t border-border-primary/50">
				<th scope="row" className="text-left font-normal">
					<button
						type="button"
						className="flex min-h-11 cursor-pointer items-center gap-2 text-left text-[11.5px] leading-4 hover:text-accent-primary"
						title={openLabel}
						aria-label={openLabel}
						aria-describedby={`${provider}-status`}
						onClick={() => openOptionsPage({ sectionId: provider })}
					>
						<Icon className="size-4.5 text-text-secondary" />
						<span>
							<span className="flex items-center gap-1.5 text-sm font-semibold">
								{label}
								<ExternalLink className="size-3 text-text-secondary" />
							</span>
							<span
								id={`${provider}-status`}
								className={
									configured ? "text-success-foreground" : "text-text-secondary"
								}
							>
								{configured
									? i18n.t("popup.configured")
									: i18n.t("popup.notConfigured")}
							</span>
						</span>
					</button>
				</th>
				{showControls && (
					<>
						<td>
							{/* Firefox auto-sizes toolbar popups on DOM changes, dismissing Radix Select on resize. */}
							<div className="relative mx-auto w-25.5">
								<select
									aria-label={`${label} ${i18n.t("popup.browseCards")}`}
									className="h-8.5 w-full cursor-pointer appearance-none rounded-md border border-border-primary bg-bg-tertiary/50 pl-2.5 pr-7 text-[13px] text-text-primary hover:border-text-secondary focus-visible:border-accent-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-primary disabled:cursor-wait disabled:opacity-100"
									value={
										enabled ? (patch?.visibility ?? browse.visibility) : "off"
									}
									disabled={browseSave.isPending}
									onChange={(event) => {
										const value = event.currentTarget.value;
										browseSave.mutate({
											type: "browseCard",
											provider,
											patch:
												value === "always" || value === "hover"
													? { enabled: true, visibility: value }
													: { enabled: false },
										});
									}}
								>
									<option value="off">{i18n.t("popup.off")}</option>
									<option value="always">{i18n.t("popup.always")}</option>
									<option value="hover">{i18n.t("popup.onHover")}</option>
								</select>
								<ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 opacity-50" />
							</div>
						</td>
						<td>
							<Switch
								aria-label={`${label} ${i18n.t("popup.animePages")}`}
								checked={checked}
								className="disabled:cursor-wait disabled:opacity-100"
								disabled={animeSave.isPending}
								onCheckedChange={(enabled) =>
									animeSave.mutate({ type: "animePage", provider, enabled })
								}
							/>
						</td>
					</>
				)}
			</tr>
			{error && (
				<tr>
					<td colSpan={3} className="wrap-anywhere pb-2 text-xs text-error">
						<span role="alert">
							{error.message ?? i18n.t("popup.saveError")}
						</span>
					</td>
				</tr>
			)}
		</>
	);
}

export function QuickSettings(): React.JSX.Element {
	usePublicOptionsQuerySync();

	const publicOptionsQuery = usePublicOptions();
	const publicSettings = publicOptionsQuery.data;

	if (!publicSettings) {
		if (publicOptionsQuery.isError) {
			return (
				<div className="flex w-90 flex-col items-center justify-center gap-3 pb-4 pt-14 text-sm text-text-secondary">
					<p role="alert">{i18n.t("options.loadError")}</p>
					<button
						type="button"
						className="cursor-pointer text-accent-primary underline"
						onClick={() => void publicOptionsQuery.refetch()}
					>
						{i18n.t("options.retry")}
					</button>
				</div>
			);
		}
		return (
			<div className="flex w-90 justify-center pb-4 pt-14 text-sm text-text-secondary">
				{i18n.t("popup.loading")}
			</div>
		);
	}

	const { providers, seerr, ui } = publicSettings;
	const configured = {
		sonarr: providers.sonarr.isConfigured,
		radarr: providers.radarr.isConfigured,
		seerr: seerr.isConfigured,
	};
	const showControls = Object.values(configured).some(Boolean);
	const browseCards = i18n.t("popup.browseCards");
	const animePages = i18n.t("popup.animePages");
	const settingsLabel = i18n.t("popup.openFullSettingsPage");

	return (
		<TooltipProvider>
			<header className="flex h-14 items-center gap-2 border-b border-border-primary/70 bg-bg-tertiary/30 pl-3.5 pr-2">
				<img
					src="/icons/48.png"
					alt={i18n.t("popup.logoAlt")}
					className="size-7 rounded-full"
				/>
				<strong className="text-lg tracking-tight">ani2arr</strong>
				<span className="text-[11px] text-text-secondary">
					v{extensionVersion}
				</span>
				<Button
					className="ml-auto"
					variant="ghost"
					size="icon"
					aria-label={settingsLabel}
					title={settingsLabel}
					onClick={() => openOptionsPage()}
				>
					<Settings className="size-5" />
				</Button>
			</header>
			<main className="px-[15px] pb-[5px]">
				<table
					className="w-full table-fixed text-center"
					aria-label={i18n.t("popup.quickSettings")}
				>
					<thead className="text-xs text-text-secondary">
						<tr>
							<th scope="col" className="h-10 w-32.5 text-left font-medium">
								{i18n.t("popup.provider")}
							</th>
							{showControls && (
								<>
									<th scope="col" className="w-28 font-medium">
										<TooltipWrapper
											align="start"
											content={i18n.t("popup.browseCardsDescription")}
										>
											<button type="button">{browseCards}</button>
										</TooltipWrapper>
									</th>
									<th scope="col" className="font-medium">
										<TooltipWrapper
											align="end"
											content={i18n.t("popup.animePagesDescription")}
										>
											<button type="button">{animePages}</button>
										</TooltipWrapper>
									</th>
								</>
							)}
						</tr>
					</thead>
					<tbody>
						{connections.map((connection) => (
							<ProviderRow
								key={connection.provider}
								connection={connection}
								configured={configured[connection.provider]}
								showControls={showControls}
								ui={ui}
							/>
						))}
					</tbody>
				</table>
				{!showControls && (
					<section className="border-t border-border-primary py-4 text-center">
						<p className="text-sm font-semibold">
							{i18n.t("popup.noProviderConfigured")}
						</p>
						<p className="mt-1 text-xs text-text-secondary">
							{i18n.t("popup.noProviderConfiguredDescription")}
						</p>
					</section>
				)}
			</main>
		</TooltipProvider>
	);
}

const rootElement = document.querySelector("#popup-root");

if (rootElement) {
	const root = createRoot(rootElement);

	root.render(
		<React.StrictMode>
			<QueryClientProvider client={queryClient}>
				<QuickSettings />
			</QueryClientProvider>
		</React.StrictMode>,
	);

	if (import.meta.hot) {
		import.meta.hot.dispose(() => {
			root.unmount();
		});
	}
}
