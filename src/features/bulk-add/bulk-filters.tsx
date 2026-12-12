import { useState } from "react";
import type { BulkEvidence } from "@/rpc/bulk";
import type { AnimeFormat } from "@/shared/types/anime-format";
import Button from "@/shared/ui/primitives/button";

function filterOptions<T extends string | number>(
	label: string,
	values: T[],
	selected: Set<T>,
	onChange: (next: Set<T>) => void,
) {
	return (
		<fieldset className="min-w-0">
			<legend className="font-semibold">{label}</legend>
			<div className="flex max-h-20 flex-wrap gap-x-3 gap-y-1 overflow-y-auto p-1">
				{values.length === 0 && <span>Unknown for all titles</span>}
				{values.map((value) => (
					<label key={value} className="flex cursor-pointer items-center gap-1">
						<input
							type="checkbox"
							className="accent-accent-primary"
							value={value}
							checked={selected.has(value)}
							onChange={(event) => {
								const next = new Set(selected);
								if (event.target.checked) next.add(value);
								else next.delete(value);
								onChange(next);
							}}
						/>
						{String(value).replace("_", " ")}
					</label>
				))}
			</div>
		</fieldset>
	);
}

export function useBulkFilters<T extends BulkEvidence>(rows: readonly T[]) {
	const [formats, setFormats] = useState(new Set<AnimeFormat>());
	const [years, setYears] = useState(new Set<number>());
	// A refresh can remove the last row with a selected value. Keep it clearable.
	const availableFormats = new Set(formats);
	const availableYears = new Set(years);
	const matches: T[] = [];
	const unverified: T[] = [];
	for (const row of rows) {
		const { format, seasonYear } = row;
		if (format !== null) availableFormats.add(format);
		if (seasonYear !== null) availableYears.add(seasonYear);
		if (
			(formats.size > 0 && format === null) ||
			(years.size > 0 && seasonYear === null)
		) {
			unverified.push(row);
		} else if (
			(formats.size === 0 || (format !== null && formats.has(format))) &&
			(years.size === 0 || (seasonYear !== null && years.has(seasonYear)))
		) {
			matches.push(row);
		}
	}
	const inactive = formats.size === 0 && years.size === 0;
	const controls = (
		<div className="grid shrink-0 items-start gap-2 pb-3 text-xs md:grid-cols-[1fr_1fr_auto]">
			{filterOptions(
				"Format",
				[...availableFormats].toSorted(),
				formats,
				setFormats,
			)}
			{filterOptions(
				"AniList season year",
				[...availableYears].toSorted((a, b) => b - a),
				years,
				setYears,
			)}
			<Button
				size="sm"
				variant="outline"
				aria-disabled={inactive}
				className="aria-disabled:cursor-default aria-disabled:opacity-50"
				onClick={() => {
					if (inactive) return;
					setFormats(new Set());
					setYears(new Set());
				}}
			>
				Clear filters
			</Button>
		</div>
	);
	return {
		controls,
		matches,
		unverified,
		filteredCount: rows.length - matches.length - unverified.length,
	};
}
