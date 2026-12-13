/** Low-level provider path math for joining, extraction, normalization, and move checks. */

// Infer the path syntax from the server's path, not the browser host OS.
const isWindowsPath = (path: string): boolean =>
	/^(?:[a-z]:[/\\]|\\|[/\\]{2}[^/\\]+[/\\][^/\\]+)/i.test(path);

function normalizeSeparators(path: string): string {
	return isWindowsPath(path) ? path.replaceAll("\\", "/") : path;
}

function withoutTrailingSeparators(path: string): string {
	return path.replace(/\/+$/, "") || (path.startsWith("/") ? "/" : "");
}

export function normalizePathForCompare(path?: string | null): string | null {
	if (!path?.trim()) return null;

	const normalized = withoutTrailingSeparators(normalizeSeparators(path));
	return isWindowsPath(path) ? normalized.toLowerCase() : normalized;
}

export function joinRootAndFolder(
	rootFolderPath: string,
	folder: string,
): string {
	const root = withoutTrailingSeparators(normalizeSeparators(rootFolderPath));
	const windows = isWindowsPath(rootFolderPath);
	const normalizedFolder = (
		windows ? folder.replaceAll("\\", "/") : folder
	).replace(/^\/+/, "");
	const joined =
		root && normalizedFolder
			? `${root === "/" ? "" : root}/${normalizedFolder}`
			: root || normalizedFolder;

	return windows && rootFolderPath.includes("\\")
		? joined.replaceAll("/", "\\")
		: joined;
}

export function extractRelativeFolder(
	path?: string | null,
	rootFolderPath?: string | null,
): string | null {
	if (!path?.trim() || !rootFolderPath?.trim()) return null;
	const windows = isWindowsPath(rootFolderPath);
	if (isWindowsPath(path) !== windows) return null;

	const normalizedPath = withoutTrailingSeparators(normalizeSeparators(path));
	const normalizedRoot = withoutTrailingSeparators(
		normalizeSeparators(rootFolderPath),
	);
	const prefix = normalizedRoot === "/" ? "/" : `${normalizedRoot}/`;
	const actualPrefix = normalizedPath.slice(0, prefix.length);
	if (
		windows
			? actualPrefix.toLowerCase() !== prefix.toLowerCase()
			: actualPrefix !== prefix
	) {
		return null;
	}

	return normalizedPath.slice(prefix.length) || null;
}

export function extractPathLeaf(path?: string | null): string | null {
	if (!path?.trim()) return null;

	return (
		withoutTrailingSeparators(normalizeSeparators(path)).split("/").at(-1) ||
		null
	);
}

export function resolveRadarrEditPath(
	movie: { path?: string | null; rootFolderPath?: string | null },
	rootFolderPath: string,
): string | null {
	if (
		normalizePathForCompare(movie.rootFolderPath) ===
		normalizePathForCompare(rootFolderPath)
	) {
		return movie.path ?? null;
	}

	const folder =
		extractRelativeFolder(movie.path, movie.rootFolderPath) ??
		extractPathLeaf(movie.path);
	return folder ? joinRootAndFolder(rootFolderPath, folder) : null;
}

export function shouldMoveProviderFiles(
	currentPath?: string | null,
	nextPath?: string | null,
): boolean {
	const currentPathNormalized = normalizePathForCompare(currentPath);
	const nextPathNormalized = normalizePathForCompare(nextPath);

	return (
		currentPathNormalized !== null &&
		nextPathNormalized !== null &&
		currentPathNormalized !== nextPathNormalized
	);
}
