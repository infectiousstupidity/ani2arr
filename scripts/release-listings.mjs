import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import sharp from "sharp";

function checkedText(value, max, field) {
	const text = value.trim();
	assert.ok(
		text && [...text].length <= max,
		`${field}: expected 1–${max} characters`,
	);
	return text;
}

export function firefoxVersion(notes, reviewerNotes) {
	// Long changelogs can provide a short, reviewed section. Never cut off an
	// upgrade warning mid-sentence or silently include the previous release.
	const body = notes.replace(/^## .*\n/, "").replace(/^Released: .*$/m, "");
	const highlights = body
		.split(/^### Highlights[ \t]*$/m, 2)[1]
		?.split(/^### /m, 1)[0];
	return {
		version: {
			release_notes: {
				"en-US": checkedText(
					highlights ?? body,
					3000,
					"Firefox release notes (add ### Highlights)",
				),
			},
			approval_notes: checkedText(
				reviewerNotes,
				3000,
				"Firefox reviewer notes",
			),
		},
	};
}

// AMO re-encodes the PNG and can drop an opaque alpha channel. Compare
// decoded pixels with dimensions, not file hashes, captions or positions.
export async function screenshotHash(bytes) {
	const image = sharp(bytes, { limitInputPixels: 2400 * 1800 });
	const { format, width, height, pages } = await image.metadata();
	assert.ok(
		format === "png" && !pages && width <= 2400 && height <= 1800,
		"Expected a static PNG up to 2400×1800",
	);
	const pixels = await image.ensureAlpha().raw().toBuffer();
	return createHash("sha256")
		.update(`${width}x${height}:`)
		.update(pixels)
		.digest("hex");
}

async function firefoxScreenshots(tag) {
	const read = (file) =>
		tag
			? execFileSync("git", ["show", `${tag}:${file}`], {
					maxBuffer: 20 * 1024 * 1024,
				})
			: readFileSync(file);
	const entries = JSON.parse(read("store/firefox-screenshots.json"));
	assert.ok(
		Array.isArray(entries) && entries.length > 0,
		"Refusing an empty Firefox gallery",
	);
	const previews = [];
	for (const { file, caption } of entries) {
		assert.match(file, /^[a-z0-9-]+\.png$/);
		const hash = await screenshotHash(read(`docs/images/${file}`));
		assert.ok(
			!previews.some((p) => p.hash === hash),
			`Duplicate screenshot: ${file}`,
		);
		previews.push({ file, hash, caption: checkedText(caption, 280, file) });
	}
	return previews;
}

export async function prepareListings(bundle, version, notes, summary) {
	const dir = path.join(bundle, "store");
	const chrome = path.join(dir, "chrome");
	mkdirSync(chrome, { recursive: true });
	const description = checkedText(
		readFileSync("store/description.txt", "utf8"),
		15_000,
		"Store description",
	);
	writeFileSync(path.join(chrome, "description.txt"), `${description}\n`);
	const files = readdirSync("store/chrome").toSorted();
	assert.ok(
		files.length > 0 && files.length <= 5,
		"Chrome needs 1–5 screenshots",
	);
	for (const file of files) {
		assert.match(file, /^\d\d-[a-z0-9-]+\.png$/);
		const source = path.join("store/chrome", file);
		const { width, height } = await sharp(source).metadata();
		assert.ok(
			(width === 640 && height === 400) || (width === 1280 && height === 800),
			`Wrong Chrome dimensions: ${file}`,
		);
		await screenshotHash(readFileSync(source));
		copyFileSync(source, path.join(chrome, file));
	}

	const tags = execFileSync(
		"git",
		["tag", "--merged", "HEAD", "--sort=-version:refname"],
		{ encoding: "utf8" },
	);
	const previous = tags
		.split("\n")
		.find((tag) => /^v\d+\.\d+\.\d+$/.test(tag) && tag !== `v${version}`);
	const baseline =
		previous &&
		execFileSync(
			"git",
			["ls-tree", "--name-only", previous, "store/firefox-screenshots.json"],
			{ encoding: "utf8" },
		);
	const listing = {
		summary: checkedText(summary, 132, "Manifest description"),
		description,
		previews: await firefoxScreenshots(),
		previous: baseline
			? { tag: previous, previews: await firefoxScreenshots(previous) }
			: null,
	};
	const metadata = firefoxVersion(
		notes,
		readFileSync("store/reviewer-notes.txt", "utf8"),
	);
	writeFileSync(
		path.join(dir, "firefox-version.json"),
		JSON.stringify(metadata, null, 2),
	);
	writeFileSync(
		path.join(dir, "firefox-listing.json"),
		JSON.stringify(listing, null, 2),
	);

	const changed = baseline
		? execFileSync(
				"git",
				[
					"diff",
					"--name-only",
					"--no-renames",
					previous,
					"--",
					"store/description.txt",
					"store/chrome",
				],
				{ encoding: "utf8" },
			)
		: "store/description.txt\nstore/chrome/";
	const updates = [];
	if (changed.includes("store/description.txt")) updates.push("description");
	if (changed.includes("store/chrome/")) updates.push("screenshots");
	const message =
		updates.length > 0
			? `Chrome: review **${updates.join(" and ")}** in the [developer dashboard](https://chrome.google.com/webstore/devconsole/). Use store/chrome/ from the release artifact. These fields are not uploaded by the API.`
			: `Chrome: no dashboard file changes since ${previous}.`;
	console.log(message);
	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}
