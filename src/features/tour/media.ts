import type { GuideStep } from "./step";

function setupSteps(form: HTMLFormElement): GuideStep[] {
	const labels = [...form.querySelectorAll("label")];
	const field = (name: string) =>
		labels.find((label) => label.textContent === name)?.control;
	const path = field("Path");
	const folder = path ?? field("Root Folder");
	if (!folder || folder.matches(":disabled")) return [];

	const series = form.id === "sonarr-setup-form";
	const provider = series ? "Sonarr" : "Radarr";
	const steps: GuideStep[] = [
		{
			target: folder,
			placement: "left",
			title: path
				? `Edit the path in ${provider}`
				: `Choose a root folder in ${provider}`,
			content: path
				? "This is the current path. Changing the root folder can move existing files when you save."
				: "The root folder sets where files go. Check the folder preview before adding.",
		},
	];
	const quality = field("Quality Profile");
	if (quality)
		steps.push({
			target: quality,
			title: "Quality profile",
			content:
				"Check which releases and upgrades this title can use. Changes here won’t affect your defaults.",
			placement: "left",
		});
	const title = series ? "Monitor Episodes" : "Minimum Availability";
	const target = field(title);
	if (target && !target.matches(":disabled")) {
		const monitoring = path
			? "This is a one-time change, not a list of the episodes currently monitored."
			: "Choose which episodes Sonarr monitors. Search Missing controls whether it searches for them on add.";
		steps.push({
			target,
			title,
			placement: "left",
			content: series
				? monitoring
				: "Set when Radarr should look for the movie. Monitor controls whether it keeps checking for releases.",
		});
	}
	return steps;
}

function seerrSteps(dialog: HTMLElement, target: HTMLElement): GuideStep[] {
	const season = dialog.querySelector<HTMLInputElement>(
		'input[type="checkbox"]:enabled',
	);
	const search = target.matches("input");
	const steps: GuideStep[] = [
		search
			? {
					target,
					title: "Search Seerr",
					content:
						"Search by title. Selecting a movie saves the match immediately. TV matches need a season selection first.",
				}
			: {
					target,
					title: "Check the Seerr target",
					content:
						"Wrong title? Open the search here without sending a request.",
					placement: "top",
				},
	];
	if (season) {
		steps.push({
			target: season,
			title: search ? "Match seasons" : "Request seasons",
			content: search
				? "Select the seasons that match this entry. Saving the TV target doesn’t send a request."
				: "Check the seasons you want. Requested means waiting for availability. Only the Request button sends them.",
		});
	}
	return steps;
}

export function mediaSteps(dialog: HTMLElement): GuideStep[] {
	const seerr = dialog.querySelector<HTMLElement>(
		'input[aria-label="Search Seerr database"], button[data-tour="change-seerr-target"]',
	);
	if (seerr) return seerrSteps(dialog, seerr);

	const search = dialog.querySelector<HTMLInputElement>(
		'input[aria-label="Search Sonarr database"], input[aria-label="Search Radarr database"]',
	);
	if (search) {
		const series = search.ariaLabel === "Search Sonarr database";
		const manage = dialog.querySelector<HTMLElement>(
			'button[aria-label="Open manual mapping settings"]',
		);
		const steps: GuideStep[] = [
			{
				target: search,
				title: series ? "Find a Sonarr match" : "Find a Radarr match",
				content: `Search by title or ${series ? "TVDB" : "TMDB"} ID. Selecting a result previews it without changing the mapping.`,
			},
		];
		if (manage)
			steps.push({
				target: manage,
				title: "Manage overrides",
				content:
					"Overwrite mapping saves your choice. Use the gear to review overrides, or Reset to automatic to undo one.",
			});
		return steps;
	}

	const form = dialog.querySelector<HTMLFormElement>(
		"form#sonarr-setup-form, form#radarr-setup-form",
	);
	const steps = form ? setupSteps(form) : [];
	const mapping = dialog.querySelector<HTMLElement>(
		'button[data-tour="change-mapping"]:enabled',
	);
	if (mapping) {
		steps.push({
			target: mapping,
			title: "Change mapping",
			content:
				"ani2arr matches titles automatically. Open search here to compare a different match.",
			placement: "top",
		});
	}
	return steps;
}
