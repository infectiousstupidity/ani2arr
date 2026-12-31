export interface GuideStep {
	target: HTMLElement;
	title: string;
	content: string;
	placement?: "top" | "bottom" | "left" | "right";
	advanceOn?: "engage";
}
