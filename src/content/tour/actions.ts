import type {
	CardControls,
	CardStatus,
	CardRole,
} from "@/features/tour/targets";
import type { GuideStep } from "@/features/tour/step";

const primarySelector = "button[data-a2a-primary]";

function chooseCard(controls: CardControls): HTMLElement | null {
	let visible: HTMLElement | null = null;
	let fallback: HTMLElement | null = null;
	for (const control of controls.keys()) {
		if (Object.hasOwn(control.dataset, "a2aGuide"))
			return control.closest(".a2a-card-overlay");
	}
	for (const [primary, status] of controls) {
		if (typeof status === "string" || !(primary instanceof HTMLButtonElement))
			continue;
		const card = primary.closest<HTMLElement>(".a2a-card-overlay");
		if (!card) continue;
		const { width, height, top, left, bottom, right } =
			primary.getBoundingClientRect();
		if (!width || !height || getComputedStyle(primary).visibility === "hidden")
			continue;
		fallback ??= card;
		if (
			bottom <= 0 ||
			right <= 0 ||
			top >= window.innerHeight ||
			left >= window.innerWidth
		)
			continue;
		if (!primary.disabled && status.state !== "unconfigured") return card;
		visible ??= card;
	}
	return visible ?? fallback;
}

function actionDescription(
	provider: string,
	state: string | undefined,
	quickAdd: boolean,
): string {
	if (quickAdd) {
		return `Add to ${provider} uses your defaults immediately. Open options to review first.`;
	}

	if (state === "unconfigured")
		return `Open Configure to connect ${provider}. This button belongs to ani2arr, not the site.`;
	if (state === "checking")
		return `The spinner means ani2arr is checking ${provider}. Wait for the result.`;
	if (state === "unmapped")
		return `Find the right ${provider} match for this title.`;
	if (provider === "Seerr") {
		return "Open Seerr to review. Requested means it’s in the queue. Available means it’s ready to watch.";
	}
	if (state === "adding")
		return `${provider} is adding this title. Its status will appear here.`;
	if (state === "error")
		return `The status is uncertain. Check ${provider} before trying to add this title.`;
	if (state === "in-library") {
		return `Already in ${provider}. Open the button to edit this title’s settings.`;
	}
	if (state === "unknown")
		return `Find the right ${provider} match for this title.`;
	return `The … means you’ll review ${provider} options first. Without it, Add uses your defaults immediately.`;
}

function cardTitle(status?: CardStatus | null) {
	if (!status || status.provider === "Seerr") return;
	if (status.state === "in-library") return "Check mark · In your library";
	if (status.state === "unmapped") return "Wrench · No automatic match";
	if (status.state === "error" || status.state === "unknown")
		return "Warning · Status unknown";
	if (status.state === "can-add")
		return status.quickAdd
			? "Plus · One-click add"
			: "Plus · Review before adding";
	return;
}

function primaryStep(
	target: HTMLElement,
	status?: CardStatus | null,
): GuideStep {
	const provider = status?.provider ?? target.dataset.a2aPrimary ?? "Seerr";
	const quickAdd = status?.quickAdd ?? target.dataset.quickAdd === "true";
	const title = `${provider} · ${quickAdd ? "One-click add" : "Status"}`;
	const content = actionDescription(
		provider,
		status?.state ?? target.dataset.state,
		quickAdd,
	);
	if (
		target.matches(".a2a-card-overlay__quick:enabled") &&
		target.closest("fieldset")?.querySelector(".a2a-card-overlay__action")
	) {
		return {
			target,
			title: cardTitle(status) ?? title,
			content: `Hover or focus for more actions. ${content}`,
			placement: "right",
			advanceOn: "engage",
		};
	}
	return { target, title, content, placement: "right" };
}

function secondaryActions(
	container: HTMLElement,
	root: HTMLElement,
	controls: CardControls,
) {
	const entries = [...controls];
	const find = (role: CardRole) =>
		entries.find(
			([element, kind]) => kind === role && root.contains(element),
		)?.[0];
	const menu =
		container.querySelector<HTMLElement>(
			'[data-testid="a2a-actions-dropdown"]',
		) ?? find("menu");
	const options = find("advanced") ?? find("configure");
	const seerr =
		container.querySelector<HTMLElement>('[data-a2a-primary="Seerr"]') ??
		find("seerr");
	const match = find("fix");
	const external =
		container.querySelector<HTMLElement>('button[aria-label^="Open in "]') ??
		find("external");
	return { menu, options, seerr, match, external };
}

export function actionSteps(
	container: HTMLElement,
	controls: CardControls,
): GuideStep[] {
	const root = container.querySelector(primarySelector)
		? container
		: chooseCard(controls);
	const primary = root?.querySelector<HTMLElement>(primarySelector);
	if (!root || !primary) return [];
	const status = controls.get(primary);
	if (typeof status === "string" || (!status && !container.contains(primary)))
		return [];
	const steps = [primaryStep(primary, status)];
	const provider = status?.provider ?? primary.dataset.a2aPrimary;
	const { menu, options, seerr, match, external } = secondaryActions(
		container,
		root,
		controls,
	);
	if (menu) {
		steps.push({
			target: menu,
			title: `${provider} actions`,
			content:
				provider === "Seerr"
					? "This menu links to the title in Seerr."
					: `Open the arrow for ${provider} options or to correct the automatic match.`,
			placement: "right",
		});
	} else if (options) {
		steps.push({
			target: options,
			title: "Direct library options",
			content:
				controls.get(options) === "configure"
					? "Connect this provider in settings to add titles directly."
					: "Open options to check the match, folder and quality before saving.",
			placement: "right",
		});
	}
	if (seerr && seerr !== primary) {
		steps.push(
			container.contains(seerr)
				? primaryStep(seerr)
				: {
						target: seerr,
						title: "Seerr requests",
						content:
							"Open Seerr to check progress or review a request. Requested doesn’t mean available yet.",
						placement: "right",
					},
		);
	} else if (match) {
		steps.push({
			target: match,
			title: "Check the match",
			content: `ani2arr matches titles automatically. Open search here if the ${provider} entry is wrong.`,
			placement: "right",
		});
	} else if (external) {
		steps.push({
			target: external,
			title: `Open in ${provider}`,
			content: `This shortcut opens the matched title directly in ${provider}.`,
		});
	}
	return steps;
}
