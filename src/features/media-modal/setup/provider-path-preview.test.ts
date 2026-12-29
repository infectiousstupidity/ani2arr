import { describe, expect, it } from "vitest";
import {
	buildEditPathPreview,
	buildRadarrEditPathPreview,
} from "./provider-path-preview";

describe("Arr edit path preview", () => {
	it("shows only the new root until Sonarr generates the folder", () => {
		const preview = buildEditPathPreview({
			existingMedia: { path: "/series/Custom", rootFolderPath: "/series" },
			selectedRootFolderPath: "/series-4k",
		});
		expect(preview.selectedPreviewPath).toBe("/series-4k");
		expect(preview.willMove).toBe(true);
		expect(preview.generatedFolder).toBe(true);
		expect(preview.getRootFolderDisplayPath?.("/series")).toBe(
			"/series/Custom",
		);
	});

	it.each([buildRadarrEditPathPreview, buildEditPathPreview])(
		"preserves a trailing space in the configured root ($name)",
		(buildPreview) => {
			const path = "/movies /Anime/Example Movie";
			const preview = buildPreview({
				existingMedia: { path, rootFolderPath: "/movies " },
			});
			expect(preview.selectedPreviewPath).toBe(path);
			expect(preview.willMove).toBe(false);
		},
	);

	it.each([
		String.raw`//NAS\Movies\Anime\Example`,
		String.raw`/\NAS\Movies\Anime\Example`,
	])("preserves the nested suffix of mixed-separator UNC path %s", (path) => {
		const preview = buildRadarrEditPathPreview({
			existingMedia: { path, rootFolderPath: String.raw`\\NAS\Movies` },
			selectedRootFolderPath: String.raw`D:\Movies`,
		});
		expect(preview.selectedPreviewPath).toBe(
			String.raw`D:\Movies\Anime\Example`,
		);
		expect(preview.willMove).toBe(true);
	});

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
