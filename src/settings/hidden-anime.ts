import { storage } from "wxt/utils/storage";
import { isAniListId, parseAniListId, type AniListId } from "@/anilist/types";

const hiddenAnime =
	storage.defineItem<Record<number, string>>("local:hiddenAnime");
const MAX_TITLE_LENGTH = 160;
let writes = Promise.resolve();

function validateHiddenAnime(stored: Record<number, string> | null) {
	if (stored === null) return {};
	if (typeof stored !== "object" || Array.isArray(stored)) {
		throw new TypeError("Invalid hidden anime settings.");
	}
	for (const [key, title] of Object.entries(stored)) {
		const id = Number(key);
		if (
			!isAniListId(id) ||
			!Number.isSafeInteger(id) ||
			String(id) !== key ||
			typeof title !== "string" ||
			!title.trim() ||
			(title.length > MAX_TITLE_LENGTH && [...title].length > MAX_TITLE_LENGTH)
		) {
			throw new Error("Invalid hidden anime entry.");
		}
	}
	return stored;
}

async function readHiddenAnime(): Promise<Record<number, string>> {
	return validateHiddenAnime(await hiddenAnime.getValue());
}

export async function getHiddenAnime(): Promise<Record<number, string>> {
	// Don't return a stale background check if a hide arrived during the read.
	for (;;) {
		const pending = writes;
		await pending;
		const snapshot = await readHiddenAnime();
		if (pending === writes) return snapshot;
	}
}

export function watchHiddenAnime(
	onChange: (newlyHidden: readonly AniListId[] | null) => void,
): () => void {
	return hiddenAnime.watch((value, previous) => {
		let newlyHidden: AniListId[];
		try {
			const current = validateHiddenAnime(value);
			const before = validateHiddenAnime(previous);
			newlyHidden = Object.keys(current)
				.filter((key) => !Object.hasOwn(before, key))
				.map((key) => parseAniListId(Number(key)));
		} catch {
			// Still trigger the query read so corrupt storage surfaces as an error.
			onChange(null);
			return;
		}
		onChange(newlyHidden);
	});
}

function enqueueWrite(write: () => Promise<void>): Promise<void> {
	const next = writes.then(write);
	writes = next.catch(() => {});
	return next;
}

export function setAnimeHidden({
	anilistId,
	title,
}: {
	anilistId: AniListId;
	title: string | null;
}): Promise<void> {
	return enqueueWrite(async () => {
		if (!isAniListId(anilistId) || !Number.isSafeInteger(anilistId)) {
			throw new Error("Invalid AniList ID.");
		}
		if (title !== null && (typeof title !== "string" || !title.trim())) {
			throw new Error("Invalid hidden anime title.");
		}
		const current = await readHiddenAnime();
		const next =
			title === null
				? null
				: [...title.trim()].slice(0, MAX_TITLE_LENGTH).join("");
		if ((current[anilistId] ?? null) === next) return;
		const updated = { ...current };
		if (next === null) delete updated[anilistId];
		else updated[anilistId] = next;
		await hiddenAnime.setValue(updated);
	});
}

export function resetHiddenAnime(): Promise<void> {
	return enqueueWrite(() => hiddenAnime.removeValue());
}
