import { useState } from "react";
import { EyeOff } from "lucide-react";
import { parseAniListId } from "@/anilist/types";
import { useHiddenAnime, useSetAnimeHidden } from "@/queries/hidden-anime";
import Button from "@/shared/ui/primitives/button";
import { Input } from "@/shared/ui/primitives/input";
import { SettingsSection } from "../components/settings-section";

export function HiddenAnimeSection() {
	const { data, isError, refetch } = useHiddenAnime();
	const restore = useSetAnimeHidden();
	const [search, setSearch] = useState("");
	const query = search.trim().toLowerCase();
	const emptyMessage = query ? "No matching titles." : "No hidden anime.";
	const matches =
		data &&
		Object.entries(data).filter(
			([id, title]) =>
				id.includes(query) || title.toLowerCase().includes(query),
		);

	return (
		<SettingsSection
			title="Hidden anime"
			description="Restore titles hidden from AniList search in this browser. This does not change your AniList lists or provider libraries."
			icon={<EyeOff className="h-4 w-4" />}
			divider="top"
		>
			{isError && (
				<div className="flex items-center gap-3">
					<p className="text-sm text-error" role="alert">
						Could not load hidden anime.
					</p>
					<Button type="button" size="sm" onClick={() => void refetch()}>
						Retry
					</Button>
				</div>
			)}
			{!isError && !matches && <p role="status">Loading hidden anime…</p>}
			{!isError && matches && (
				<div className="space-y-3">
					<Input
						type="search"
						aria-label="Search hidden anime by title or AniList ID"
						placeholder="Search by title or AniList ID"
						className="max-w-md"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					{restore.isError && (
						<p role="alert" className="text-sm text-error">
							Could not restore AniList #{restore.variables.anilistId}. Try
							again.
						</p>
					)}
					<p role="status" className="text-sm text-text-secondary">
						{matches.length > 0 ? `${matches.length} hidden` : emptyMessage}
					</p>
					<ul className="max-h-80 divide-y divide-border-primary/50 overflow-y-auto">
						{matches.map(([id, title]) => (
							<li
								key={id}
								className="flex items-center justify-between gap-3 py-2 text-sm"
							>
								<span className="min-w-0 wrap-anywhere">
									{title}{" "}
									<span className="text-text-secondary">AniList #{id}</span>
								</span>
								<Button
									type="button"
									variant="secondary"
									size="sm"
									aria-label={`Restore ${title}, AniList #${id}`}
									disabled={restore.isPending}
									onClick={() =>
										restore.mutate({
											anilistId: parseAniListId(Number(id)),
											title: null,
										})
									}
								>
									Restore
								</Button>
							</li>
						))}
					</ul>
				</div>
			)}
		</SettingsSection>
	);
}
