/** Options-page controls for browse-card and anime-page UI enablement and visibility settings. */
// src/options-page/pages/ui-page.tsx

import type { ComponentType } from "react";
import {
	AppWindow,
	Check,
	ChevronDown,
	ExternalLink,
	Heart,
	Languages,
	LayoutGrid,
	Send,
} from "lucide-react";
import {
	ANILIST_TITLE_LANGUAGES,
	type AniListTitleLanguage,
} from "@/anilist/title";
import { usePublicOptions, useUpdatePublicOptions } from "@/queries/options";
import type {
	BadgeVisibility,
	BrowseCardPrimaryStatus,
	PublicOptions,
} from "@/settings/types";
import { getUserErrorMessage } from "@/shared/errors/error-utils";
import { Label } from "@/shared/ui/primitives/label";
import { Switch } from "@/shared/ui/primitives/switch";
import { cn } from "@/shared/utils/cn";
import { RadarrIcon, SonarrIcon } from "@/features/provider-ui/provider-icons";
import { SettingsSection } from "../components/settings-section";
import { HiddenAnimeSection } from "./hidden-anime-section";

type BrowseCardMode = BadgeVisibility | "hidden";
type BrowseCardProvider = keyof Omit<
	PublicOptions["ui"]["browseCards"],
	"primaryStatus"
>;
type BrowseCardSettings =
	PublicOptions["ui"]["browseCards"][BrowseCardProvider];
type AnimePageProvider = keyof PublicOptions["ui"]["animePages"];
type IconComponent = ComponentType<{ className?: string }>;

interface SegmentedButtonsProps<T extends string> {
	ariaLabel?: string;
	ariaLabelledBy?: string;
	className?: string;
	pending: boolean;
	onChange: (value: T) => void;
	options: readonly { label: string; value: T }[];
	value: T;
}

const BROWSE_CARD_MODE_OPTIONS: readonly {
	label: string;
	value: BrowseCardMode;
}[] = [
	{ label: "Always", value: "always" },
	{ label: "On hover", value: "hover" },
	{ label: "Hidden", value: "hidden" },
];

const BROWSE_CARD_PRIMARY_OPTIONS: readonly {
	label: string;
	value: BrowseCardPrimaryStatus;
}[] = [
	{ label: "Arr", value: "arr" },
	{ label: "Seerr", value: "seerr" },
];

const TITLE_LANGUAGE_LABELS: Record<AniListTitleLanguage, string> = {
	english: "English",
	romaji: "Romaji",
	native: "Native",
};

const TITLE_LANGUAGE_OPTIONS = ANILIST_TITLE_LANGUAGES.map((language) => ({
	label: TITLE_LANGUAGE_LABELS[language],
	value: language,
}));

const UI_PROVIDER_CONTROLS = [
	{ provider: "sonarr", label: "Sonarr", Icon: SonarrIcon },
	{ provider: "radarr", label: "Radarr", Icon: RadarrIcon },
	{ provider: "seerr", label: "Seerr", Icon: Send },
] as const;

const SEGMENTED_ITEM_CLASS =
	"min-h-10 cursor-pointer rounded-sm px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary";

function SaveError({ error, setting }: { error: unknown; setting: string }) {
	if (!error) return null;
	return (
		<p className="text-sm font-semibold text-error" role="alert">
			{getUserErrorMessage(error, "Could not save this change.")} Try changing{" "}
			{setting} again.
		</p>
	);
}

function SegmentedButtons<T extends string>(
	props: SegmentedButtonsProps<T>,
): React.JSX.Element {
	const {
		ariaLabel,
		ariaLabelledBy,
		className,
		pending,
		onChange,
		options,
		value,
	} = props;

	return (
		<div
			role="radiogroup"
			aria-label={ariaLabel}
			aria-labelledby={ariaLabelledBy}
			className={cn(
				"grid rounded-md border border-border-primary bg-bg-secondary p-1",
				options.length === 2 ? "grid-cols-2" : "grid-cols-3",
				className,
			)}
		>
			{options.map((option) => {
				const selected = option.value === value;

				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						aria-disabled={pending}
						className={cn(
							SEGMENTED_ITEM_CLASS,
							selected
								? "bg-accent-primary text-white"
								: "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary",
							pending && "cursor-wait",
						)}
						onClick={() => {
							if (!pending && !selected) onChange(option.value);
						}}
					>
						{option.label}
					</button>
				);
			})}
		</div>
	);
}

function BrowseCardModeControl(props: {
	provider: BrowseCardProvider;
	label: string;
	Icon: IconComponent;
	browse: BrowseCardSettings;
}): React.JSX.Element {
	const { provider, label, Icon, browse } = props;
	const labelId = `ui-browse-${provider}-label`;
	const save = useUpdatePublicOptions();
	const patch =
		save.isPending && save.variables.type === "browseCard"
			? save.variables.patch
			: undefined;
	const enabled = patch?.enabled ?? browse.enabled;

	return (
		<div className="flex min-h-30 min-w-0 flex-col justify-center gap-4">
			<div className="flex min-w-0 items-center gap-2.5 text-text-primary">
				<Icon className="h-5 w-5 shrink-0" />
				<Label
					id={labelId}
					className="mb-0 inline truncate text-sm font-semibold"
				>
					Show on {label} browse cards?
				</Label>
			</div>
			<SegmentedButtons
				value={enabled ? (patch?.visibility ?? browse.visibility) : "hidden"}
				onChange={(mode) =>
					save.mutate({
						type: "browseCard",
						provider,
						patch:
							mode === "hidden"
								? { enabled: false }
								: { enabled: true, visibility: mode },
					})
				}
				options={BROWSE_CARD_MODE_OPTIONS}
				ariaLabelledBy={labelId}
				pending={save.isPending}
			/>
			<SaveError error={save.error} setting={`${label} browse cards`} />
		</div>
	);
}

function AnimePageSwitch(props: {
	provider: AnimePageProvider;
	label: string;
	Icon: IconComponent;
	enabled: boolean;
}): React.JSX.Element {
	const { provider, label, Icon } = props;
	const id = `ui-anime-${provider}`;
	const save = useUpdatePublicOptions();
	const checked =
		save.isPending && save.variables.type === "animePage"
			? save.variables.enabled
			: props.enabled;

	return (
		<div className="flex min-h-23 flex-col justify-center rounded-lg border border-border-primary/40 bg-bg-tertiary/10 p-4">
			<div className="flex min-h-11 w-full items-center justify-between gap-4">
				<div className="flex min-w-0 items-center gap-2.5 text-text-primary">
					<Icon className="h-5 w-5 shrink-0" />
					<Label
						htmlFor={id}
						className="mb-0 inline cursor-pointer text-sm font-semibold"
					>
						Show on {label} anime pages
					</Label>
				</div>
				<Switch
					id={id}
					className="aria-disabled:cursor-wait"
					checked={checked}
					aria-disabled={save.isPending}
					onCheckedChange={(enabled) => {
						if (save.isPending || enabled === checked) return;
						save.mutate({ type: "animePage", provider, enabled });
					}}
				/>
			</div>
			<SaveError error={save.error} setting={`${label} anime pages`} />
		</div>
	);
}

export const UiPage = (): React.JSX.Element | null => {
	const { data: publicOptions } = usePublicOptions();
	const titleSave = useUpdatePublicOptions();
	const primarySave = useUpdatePublicOptions();
	const uiOptions = publicOptions?.ui;
	if (!uiOptions) return null;

	const titleLanguage =
		titleSave.isPending && titleSave.variables.type === "titleLanguage"
			? titleSave.variables.value
			: uiOptions.preferredAniListTitleLanguage;
	const primaryStatus =
		primarySave.isPending &&
		primarySave.variables.type === "browseCardPrimaryStatus"
			? primarySave.variables.value
			: uiOptions.browseCards.primaryStatus;

	return (
		<div className="space-y-10">
			<SettingsSection
				title="AniList display title language"
				description="Choose the AniList title language used in the media modal."
				icon={<Languages className="h-4 w-4" />}
				divider="none"
			>
				<SegmentedButtons
					value={titleLanguage}
					onChange={(value) =>
						titleSave.mutate({ type: "titleLanguage", value })
					}
					options={TITLE_LANGUAGE_OPTIONS}
					ariaLabel="Preferred AniList title language"
					className="w-full max-w-md"
					pending={titleSave.isPending}
				/>
				<SaveError error={titleSave.error} setting="the title language" />
			</SettingsSection>

			<SettingsSection
				title="AniList and AniChart browse cards"
				description="Enable browse and search card injection per provider, choose the primary status, then choose whether enabled cards stay visible or only appear on hover."
				icon={<LayoutGrid className="h-4 w-4" />}
				divider="top"
			>
				<div className="space-y-6">
					<div className="max-w-md space-y-2">
						<Label
							id="ui-browse-primary-status-label"
							className="mb-0 inline text-sm font-semibold text-text-primary"
						>
							Primary browse-card status
						</Label>
						<p className="text-sm text-text-secondary">
							Choose which provider owns the visible browse-card button when
							both Arr and Seerr can handle the title.
						</p>
						<SegmentedButtons
							value={primaryStatus}
							onChange={(value) =>
								primarySave.mutate({ type: "browseCardPrimaryStatus", value })
							}
							options={BROWSE_CARD_PRIMARY_OPTIONS}
							ariaLabelledBy="ui-browse-primary-status-label"
							className="w-full"
							pending={primarySave.isPending}
						/>
						<SaveError
							error={primarySave.error}
							setting="the primary browse-card status"
						/>
					</div>

					<div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[auto_repeat(3,minmax(0,1fr))] lg:gap-6">
						<div className="flex h-30 items-start justify-center lg:w-20 lg:justify-start">
							<div
								aria-hidden="true"
								className="relative aspect-2/3 h-full shrink-0 overflow-hidden rounded-md shadow-sm"
							>
								<img
									src="https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg"
									alt=""
									draggable={false}
									className="h-full w-full select-none object-cover"
								/>
								<div className="absolute -bottom-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#151f2e] bg-[#43d477]">
									<Check className="h-3.5 w-3.5 stroke-3 text-white" />
								</div>
							</div>
						</div>

						{UI_PROVIDER_CONTROLS.map(({ provider, label, Icon }) => (
							<BrowseCardModeControl
								key={provider}
								provider={provider}
								label={label}
								Icon={Icon}
								browse={uiOptions.browseCards[provider]}
							/>
						))}
					</div>
				</div>
			</SettingsSection>

			<HiddenAnimeSection />

			<SettingsSection
				title="AniList anime pages"
				description="Enable/disable the action bar above AniList's native page buttons for each provider."
				icon={<AppWindow className="h-4 w-4" />}
				divider="top"
			>
				<div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
					<div className="flex min-h-23 items-center justify-center rounded-lg border border-border-primary/40 bg-bg-tertiary/10 p-4 lg:w-56 lg:justify-start">
						<div
							aria-hidden="true"
							className="flex shrink-0 select-none flex-col gap-2"
						>
							<div className="flex h-8 w-45 gap-1.5">
								<div className="flex flex-1 items-center justify-between rounded bg-[#2b2d42] px-3 shadow-sm">
									<span className="text-[11px] font-semibold text-[#8ba0b2]">
										In Provider
									</span>
									<ChevronDown className="h-3.5 w-3.5 text-white opacity-80" />
								</div>
								<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#3db4f2] shadow-sm">
									<ExternalLink className="h-3.5 w-3.5 text-white opacity-90" />
								</div>
							</div>
							<div className="flex h-8 w-45 gap-1.5 opacity-70">
								<div className="flex flex-1 items-center justify-between rounded bg-[#3db4f2] px-3 shadow-sm">
									<span className="text-[11px] font-semibold text-white">
										Add to List
									</span>
									<ChevronDown className="h-3.5 w-3.5 text-white opacity-80" />
								</div>
								<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#e13357] shadow-sm">
									<Heart className="h-3.5 w-3.5 fill-current text-white" />
								</div>
							</div>
						</div>
					</div>

					{UI_PROVIDER_CONTROLS.map(({ provider, label, Icon }) => (
						<AnimePageSwitch
							key={provider}
							provider={provider}
							label={label}
							Icon={Icon}
							enabled={uiOptions.animePages[provider].enabled}
						/>
					))}
				</div>
			</SettingsSection>
		</div>
	);
};
