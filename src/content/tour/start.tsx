import type { CardControls } from "@/features/tour/targets";
import { createRoot } from "react-dom/client";
import { browseSteps, bulkSteps } from "@/content/anilist/browse/tour";
import { Guide } from "@/features/tour/guide";
import { mediaSteps } from "@/features/tour/media";
import type { GuideStep } from "@/features/tour/step";
import { actionSteps } from "./actions";

function sameSteps(previous: GuideStep[], steps: GuideStep[]) {
	return (
		previous.length === steps.length &&
		steps.every(
			({ target, title, content }, i) =>
				target === previous[i]?.target &&
				title === previous[i]?.title &&
				content === previous[i]?.content,
		)
	);
}

// Card portals live in the page. Dialogs and anime actions live inside the closed root.
export default function startTour(
	container: HTMLElement,
	controls: CardControls,
) {
	const mount = document.createElement("div");
	container.append(mount);
	const root = createRoot(mount);
	const url = location.href;
	let browsing = false;
	let allowToolbar = false;
	let previous: GuideStep[] = [];
	let revision = 0;
	let inDialog = false;
	let frame = 0;
	let timeout: number;
	function stop() {
		observer.disconnect();
		cancelAnimationFrame(frame);
		clearTimeout(timeout);
		clearTimeout(fallback);
		globalThis.removeEventListener("pagehide", stop);
		root.unmount();
		mount.remove();
	}
	function unavailable() {
		root.render(
			<div
				role="status"
				className="fixed bottom-4 right-4 z-50 max-w-xs rounded-xl bg-bg-primary p-4 text-sm text-text-primary shadow-lg"
			>
				No ani2arr controls here yet. Check visibility in Quick settings or try
				another title.
			</div>,
		);
		timeout = globalThis.window.setTimeout(stop, 4500);
	}
	function update() {
		if (!container.isConnected || url !== location.href) return stop();
		const dialog = [
			...container.querySelectorAll<HTMLElement>('[role="dialog"]'),
		].at(-1);
		if (!dialog && inDialog) return stop();
		inDialog = Boolean(dialog);
		const toolbar = container.querySelector('[data-tour="select"]');
		const actions = dialog || browsing ? [] : actionSteps(container, controls);
		let steps = actions;
		if (dialog) steps = [...mediaSteps(dialog), ...bulkSteps(dialog)];
		else if (allowToolbar && toolbar && actions.length === 0) {
			browsing = true;
			steps = browseSteps(container, controls);
		}
		const offerBrowse = actions.length > 0 && toolbar;
		if (sameSteps(previous, steps)) return;
		if (steps.at(0)?.target !== previous.at(0)?.target) revision++;
		previous = steps;
		clearTimeout(timeout);
		if (steps.length === 0)
			timeout = globalThis.window.setTimeout(unavailable, 5000);
		const extra = offerBrowse ? (
			<button
				type="button"
				className="mt-2 cursor-pointer font-medium underline"
				onClick={() => {
					allowToolbar = true;
					browsing = true;
					update();
				}}
			>
				Hide or select titles
			</button>
		) : null;
		root.render(
			steps.length > 0 ? (
				<Guide
					key={revision}
					container={dialog ?? mount}
					steps={steps}
					onClose={stop}
					extra={extra}
				/>
			) : null,
		);
	}
	// Card portals can arrive after the toolbar on a cold search page.
	const fallback = globalThis.window.setTimeout(() => {
		allowToolbar = true;
		update();
	}, 2500);
	const observer = new MutationObserver(() => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(update);
	});
	const options = {
		childList: true,
		subtree: true,
		attributeFilter: ["data-state", "disabled", "aria-pressed", "aria-checked"],
	};
	observer.observe(container, options);
	if (!container.querySelector("[data-a2a-primary]"))
		observer.observe(document.body, options);
	globalThis.addEventListener("pagehide", stop);
	timeout = globalThis.window.setTimeout(unavailable, 5000);
	update();
	return stop;
}
