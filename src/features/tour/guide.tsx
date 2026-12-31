import { useEffect, useRef } from "react";
import { EVENTS, Joyride, type TooltipRenderProps } from "react-joyride";
import Button from "@/shared/ui/primitives/button";
import type { GuideStep } from "./step";

interface GuideProps {
	steps: GuideStep[];
	container: HTMLElement;
	onClose(): void;
	extra?: React.ReactNode;
}

function highlight(target: HTMLElement) {
	target.dataset.a2aGuide = "";
	return () => {
		delete target.dataset.a2aGuide;
	};
}

function Coach({
	step,
	controls,
	index,
	size,
	isLastStep,
}: TooltipRenderProps) {
	const { advanceOn, extra } = step.data as Pick<GuideStep, "advanceOn"> &
		Pick<GuideProps, "extra">;
	const primary = useRef<HTMLButtonElement>(null);
	const target = step.target;
	useEffect(() => {
		if (!(target instanceof HTMLElement)) return;
		const clear = highlight(target);
		const owner = target.getRootNode();
		const active =
			owner instanceof ShadowRoot
				? owner.activeElement
				: document.activeElement;
		if (!active || active === document.body)
			primary.current?.focus({ preventScroll: true });
		const rect = target.getBoundingClientRect();
		if (rect.top < 50 || rect.bottom > window.innerHeight - 12) {
			target.scrollIntoView({
				block: "center",
				inline: "nearest",
				behavior: "instant",
			});
		}
		const next = () => controls.next();
		const events = advanceOn === "engage" ? ["pointerenter", "focusin"] : [];
		for (const event of events) target.addEventListener(event, next);
		return () => {
			clear();
			for (const event of events) target.removeEventListener(event, next);
		};
	}, [advanceOn, controls, target]);
	return (
		<section
			aria-label="ani2arr"
			className="w-[min(306px,calc(100vw-24px))] rounded-xl border border-border-primary bg-bg-primary p-4 text-left text-sm leading-5 text-text-primary shadow-xl shadow-black/25"
		>
			<div aria-live="polite" aria-atomic="true">
				<div className="mb-1 flex items-center justify-between text-xs font-medium text-text-secondary">
					<span className="inline-flex items-center gap-1.5">
						<span
							aria-hidden
							className="size-2 rounded-full bg-accent-primary"
						/>
						ani2arr
					</span>
					<span>
						{index + 1} / {size}
					</span>
				</div>
				<h2 className="mb-1 text-base font-semibold">{step.title}</h2>
				<p>{step.content}</p>
			</div>
			{index === 0 && extra}
			<div className="mt-3 flex gap-1">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="mr-auto -ml-2"
					onClick={() => controls.skip()}
				>
					Skip
				</Button>
				{index > 0 && (
					<Button
						type="button"
						size="sm"
						variant="secondary"
						onClick={() => controls.prev()}
					>
						Back
					</Button>
				)}
				<Button
					type="button"
					size="sm"
					ref={primary}
					className="font-semibold text-[#0b1622]"
					onClick={() => controls.next()}
				>
					{isLastStep ? "Done" : "Next"}
				</Button>
			</div>
		</section>
	);
}

function NoLoader() {
	return null;
}

export function Guide({ steps, container, onClose, extra }: GuideProps) {
	useEffect(() => {
		function dismiss(event: KeyboardEvent) {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (
				container.getRootNode() instanceof ShadowRoot &&
				container.parentElement?.querySelector(
					'[role="listbox"], [role="menu"]',
				)
			)
				return;
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
		globalThis.addEventListener("keydown", dismiss, true);
		return () => globalThis.removeEventListener("keydown", dismiss, true);
	}, [container, onClose]);
	return (
		<Joyride
			run
			continuous
			portalElement={container}
			steps={steps.map(({ advanceOn, ...step }) => ({
				...step,
				data: { advanceOn, extra },
			}))}
			tooltipComponent={Coach}
			loaderComponent={NoLoader}
			options={{
				skipBeacon: true,
				skipScroll: true,
				hideOverlay: true,
				disableFocusTrap: true,
				dismissKeyAction: false,
				arrowColor: "var(--accent-primary)",
				arrowBase: 18,
				arrowSize: 9,
				offset: 6,
				spotlightPadding: 3,
				zIndex: 2_147_483_645,
				targetWaitTimeout: 0,
			}}
			floatingOptions={{
				strategy: "fixed",
				shiftOptions: { boundary: [], crossAxis: true },
			}}
			onEvent={({ type }) => {
				if (type === EVENTS.TOUR_END || type === EVENTS.TARGET_NOT_FOUND)
					onClose();
			}}
		/>
	);
}
