import { describe, expect, it } from "vitest";
import { buildRadarrEditPathPreview } from "./provider-path-preview";

describe("Radarr edit path preview", () => {
	it("preserves the exact current path and shows nested Windows moves", () => {
		const path = "C:\\Movies\\Anime\\Example Movie\\";
		const existingMedia = {
			path,
			rootFolderPath: String.raw`C:\Movies`,
			folderName: path,
		};
		const sameRoot = buildRadarrEditPathPreview({
			existingMedia,
			selectedRootFolderPath: "c:/movies/",
		});
		expect(sameRoot.selectedPreviewPath).toBe(path);
		expect(sameRoot.willMove).toBe(false);

		const selectedRootFolderPath = String.raw`D:\Movies`;
		const destination = String.raw`D:\Movies\Anime\Example Movie`;
		const changedRoot = buildRadarrEditPathPreview({
			existingMedia,
			selectedRootFolderPath,
		});
		expect(changedRoot.selectedPreviewPath).toBe(destination);
		expect(changedRoot.willMove).toBe(true);
		expect(changedRoot.getRootFolderDisplayPath?.(selectedRootFolderPath)).toBe(
			destination,
		);
		expect(changedRoot.getRootFolderDisplayPath?.(String.raw`C:\Movies`)).toBe(
			path,
		);
	});
});
