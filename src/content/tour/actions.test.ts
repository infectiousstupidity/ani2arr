// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { actionSteps } from "./actions";
import type { CardRole, CardStatus } from "@/features/tour/targets";

it("never presents an immediate add as a safe review action, even if the host changes card markup", () => {
	const card = document.createElement("fieldset");
	card.className = "a2a-card-overlay";
	const add = document.createElement("button");
	add.dataset.a2aPrimary = "Seerr";
	add.dataset.quickAdd = "false";
	vi.spyOn(add, "getBoundingClientRect").mockReturnValue(
		new DOMRect(20, 20, 60, 32),
	);
	add.className = "a2a-card-overlay__action--advanced";
	const click = vi.fn();
	add.addEventListener("click", click);
	const options = document.createElement("button");
	card.append(add, options);
	const controls = new Map<HTMLElement, CardStatus | CardRole>([
		[add, { provider: "Sonarr", state: "can-add", quickAdd: true }],
		[options, "advanced"],
	]);
	const steps = actionSteps(document.createElement("div"), controls);
	expect(steps.map((step) => step.target)).toEqual([add, options]);
	expect(steps[0]?.content).toContain("Sonarr");
	expect(steps[0]?.content).toContain("immediately");
	expect(click).not.toHaveBeenCalled();
});
