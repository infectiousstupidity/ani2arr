import { useEffect } from "react";
import { browser } from "wxt/browser";
import { cardControls } from "@/features/tour/targets";

export function usePageTour(container: HTMLElement | null) {
	useEffect(() => {
		if (!container) return;
		let active = true;
		let stop: (() => void) | undefined;
		async function launch() {
			const { default: startTour } = await import("./start");
			if (!active || !container?.isConnected) return false;
			stop?.();
			stop = startTour(container, cardControls);
			return true;
		}
		function onMessage(message: unknown) {
			if (message === "ani2arr:tour") return launch();
			return;
		}
		browser.runtime.onMessage.addListener(onMessage);
		return () => {
			active = false;
			browser.runtime.onMessage.removeListener(onMessage);
			stop?.();
		};
	}, [container]);
}
