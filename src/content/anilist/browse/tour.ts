import type { CardControls } from "@/features/tour/targets";
import type { GuideStep } from "@/features/tour/step";

export function browseSteps(
	container: HTMLElement,
	controls: CardControls,
): GuideStep[] {
	const select = container.querySelector<HTMLElement>('[data-tour="select"]');
	const season = container.querySelector<HTMLElement>(
		'[aria-label="Add season"]',
	);
	const review = container.querySelector<HTMLButtonElement>(
		'[data-tour="review"]',
	);
	const steps: GuideStep[] = [];
	const action = review ? "select" : "hide";
	const card = [...controls.keys()].find(
		(button) =>
			controls.get(button) === action &&
			button.getBoundingClientRect().height > 0,
	);
	const restore = [...controls.keys()].find(
		(button) => controls.get(button) === "restore",
	);
	if (!review && restore)
		steps.push({
			target: restore,
			title: "Restore a title",
			content: "Choose Restore to put this title back in your results.",
		});
	if (review && !review.disabled) {
		steps.push({
			target: review,
			title: "Review your selection",
			content:
				"Open the review to check matches and remove titles before adding anything.",
		});
	} else if (card && (!restore || review)) {
		steps.push(
			review
				? {
						target: card,
						title: "Pick a title",
						content:
							"Check any card. Select loaded includes all the titles loaded so far.",
					}
				: {
						target: card,
						title: "Hide a title",
						content:
							"Hover over a card to hide it on this device. Undo hide brings it back, or use Show hidden and Restore.",
					},
		);
	}
	if (select && !review)
		steps.push({
			target: select,
			title: "Choose several titles",
			content: "Click Select to show checkboxes on the cards.",
		});
	if (season && !review)
		steps.push({
			target: season,
			title: "Review a season",
			content:
				"Pick a season and year. Add season opens a review, even for titles you haven’t scrolled to.",
		});
	return steps;
}

export function bulkSteps(dialog: HTMLElement): GuideStep[] {
	const target = dialog.querySelector<HTMLElement>('[aria-label^="Include "]');
	return target
		? [
				{
					target,
					title: "Check the list",
					content:
						"Uncheck titles to leave them out. Check each match and the final count before confirming.",
				},
			]
		: [];
}
