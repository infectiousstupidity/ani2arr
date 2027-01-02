/** Popup quick settings entrypoint for provider state and UI visibility toggles. */
// src/entrypoints/popup/index.tsx

import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { ExternalLink, Settings } from "lucide-react";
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
import Button from "@/shared/ui/primitives/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/ui/primitives/select";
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

export function QuickSettings(): React.JSX.Element {
	usePublicOptionsQuerySync();

	const publicOptionsQuery = usePublicOptions();
	const saveOptions = useUpdatePublicOptions();

	const publicSettings = publicOptionsQuery.data;
	const isSaving = saveOptions.isPending;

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
				<span className="ml-auto text-xs text-text-secondary" role="status">
					{isSaving && i18n.t("popup.saving")}
				</span>
				<Button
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
						{connections.map(({ provider, label, Icon }) => {
							const browse = ui.browseCards[provider];
							const openLabel = i18n.t("popup.openProviderSettings", [label]);
							return (
								<tr
									key={provider}
									className="h-[63px] border-t border-border-primary/50"
								>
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
														configured[provider]
															? "text-success-foreground"
															: "text-text-secondary"
													}
												>
													{configured[provider]
														? i18n.t("popup.configured")
														: i18n.t("popup.notConfigured")}
												</span>
											</span>
										</button>
									</th>
									{showControls && (
										<>
											<td>
												<Select
													value={browse.enabled ? browse.visibility : "off"}
													disabled={isSaving}
													onValueChange={(value) => {
														saveOptions.mutate({
															type: "browseCard",
															provider,
															patch:
																value === "always" || value === "hover"
																	? { enabled: true, visibility: value }
																	: { enabled: false },
														});
													}}
												>
													<SelectTrigger
														aria-label={`${label} ${browseCards}`}
														className="mx-auto h-8.5 w-25.5 gap-1 bg-bg-tertiary/50 px-2.5 py-0 text-[13px] hover:border-text-secondary"
													>
														<SelectValue />
													</SelectTrigger>
													<SelectContent position="item-aligned">
														<SelectItem value="off">
															{i18n.t("popup.off")}
														</SelectItem>
														<SelectItem value="always">
															{i18n.t("popup.always")}
														</SelectItem>
														<SelectItem value="hover">
															{i18n.t("popup.onHover")}
														</SelectItem>
													</SelectContent>
												</Select>
											</td>
											<td>
												<Switch
													aria-label={`${label} ${animePages}`}
													checked={ui.animePages[provider].enabled}
													disabled={isSaving}
													onCheckedChange={(enabled) =>
														saveOptions.mutate({
															type: "animePage",
															provider,
															enabled,
														})
													}
												/>
											</td>
										</>
									)}
								</tr>
							);
						})}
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
				{saveOptions.isError && (
					<p
						role="alert"
						className="wrap-anywhere pb-2 text-center text-xs text-error"
					>
						{saveOptions.error.message ?? i18n.t("popup.saveError")}
					</p>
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
