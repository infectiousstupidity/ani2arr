import { lazy, Suspense, useState } from "react";
import { browser } from "wxt/browser";
import { ExternalLink } from "lucide-react";
import type { GuideStep } from "@/features/tour/step";
import type { PageId } from "../navigation";

const Guide = lazy(async () => {
	const { Guide } = await import("@/features/tour/guide");
	return { default: Guide };
});

async function replay() {
	const { id } = await browser.tabs.create({
		url: "https://anilist.co/search/anime",
	});
	if (id === undefined) return;
	const cleanup = () => browser.tabs.onUpdated.removeListener(ready);
	function ready(tabId: number, change: { status?: string }) {
		if (tabId !== id || change.status !== "complete") return;
		cleanup();
		void browser.tabs.sendMessage(tabId, "ani2arr:tour").catch(() => {});
	}
	browser.tabs.onUpdated.addListener(ready);
	globalThis.setTimeout(cleanup, 30_000);
}

function getTips(page: PageId): GuideStep[] {
	const steps: GuideStep[] = [];
	if (page === "ui") {
		const browse = document.querySelector<HTMLElement>(
			'[aria-labelledby="ui-browse-sonarr-label"]',
		);
		const anime = document.querySelector<HTMLElement>("#ui-anime-sonarr");
		if (browse)
			steps.push({
				target: browse,
				title: i18n.t("popup.browseCards"),
				content: i18n.t("settingsHelp.browse"),
			});
		if (anime)
			steps.push({
				target: anime,
				title: i18n.t("popup.animePages"),
				content: i18n.t("settingsHelp.anime"),
			});
	} else {
		const url = document.querySelector<HTMLElement>(`#${page}-url`);
		const folder = document.querySelector<HTMLElement>(`#${page}-root-folder`);
		if (url)
			steps.push({
				target: url,
				title: i18n.t("settingsHelp.connections"),
				content:
					page === "seerr"
						? i18n.t("settingsHelp.seerr")
						: i18n.t("settingsHelp.connect"),
			});
		if (folder)
			steps.push({
				target: folder,
				title: i18n.t("settingsHelp.defaults"),
				content: i18n.t("settingsHelp.folder"),
			});
	}
	return steps;
}

export function SettingsHelp({ page }: { page: PageId }) {
	const [steps, setSteps] = useState<GuideStep[]>([]);
	return (
		<div className="mb-5 flex flex-wrap items-center gap-4 text-sm text-text-secondary">
			{page !== "advanced" && page !== "mappings" && (
				<button
					type="button"
					className="cursor-pointer hover:text-text-primary"
					onClick={() => setSteps(getTips(page))}
				>
					{i18n.t("settingsHelp.tips")}
				</button>
			)}
			<button
				type="button"
				className="inline-flex cursor-pointer items-center gap-1 hover:text-accent-primary"
				onClick={() => void replay()}
			>
				{i18n.t("settingsHelp.replay")}
				<ExternalLink className="h-3.5 w-3.5" aria-hidden />
			</button>
			{steps.length > 0 && (
				<Suspense fallback={null}>
					<Guide
						steps={steps}
						container={document.body}
						onClose={() => setSteps([])}
					/>
				</Suspense>
			)}
		</div>
	);
}
