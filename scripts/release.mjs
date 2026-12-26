import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prepareListings } from "./release-listings.mjs";

export function releaseNotes(version, tag, changelog, readme) {
	assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
	assert.ok(
		readme.includes(`alt="Release ${version}"`) &&
			readme.includes(`/badge/Release-v${version}-`),
		"Update the README release badge",
	);
	const notes = changelog.split(/^## /m, 2)[1]?.trim();
	assert.ok(
		notes?.startsWith(`v${version} - `),
		"Expected this version first in CHANGELOG.md",
	);
	if (tag !== undefined) {
		assert.equal(tag, `v${version}`, "Tag must match package.json");
		assert.match(
			notes,
			/^Released: \d{4}-\d{2}-\d{2}$/m,
			"Date the release before tagging",
		);
	}
	return `## ${notes}\n`;
}

// Build in an empty directory: the checkout's node_modules and generated files
// must not be needed to reproduce the Firefox package from the AMO sources.
function checkSources(sources, firefox) {
	const root = mkdtempSync(path.join(tmpdir(), "ani2arr-review-"));
	try {
		const cwd = path.join(root, "src");
		const expected = path.join(root, "expected");
		execFileSync("unzip", ["-q", sources, "-d", cwd]);
		execFileSync("unzip", ["-q", firefox, "-d", expected]);
		assert.ok(
			readFileSync(path.join(cwd, "SOURCE_CODE_REVIEW.md"), "utf8").includes(
				"pnpm run build",
			),
		);
		execFileSync("pnpm", ["install", "--frozen-lockfile"], {
			cwd,
			stdio: "inherit",
		});
		execFileSync("pnpm", ["run", "build"], { cwd, stdio: "inherit" });
		execFileSync(
			"diff",
			["-qr", expected, path.join(cwd, ".output/firefox-mv2")],
			{
				stdio: "inherit",
			},
		);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const { version } = JSON.parse(readFileSync("package.json", "utf8"));
	const notes = releaseNotes(
		version,
		process.env.RELEASE_TAG,
		readFileSync("CHANGELOG.md", "utf8"),
		readFileSync("README.md", "utf8"),
	);
	const stem = `ani2arr-${version}`;
	const firefox = `${stem}-firefox.zip`;
	const chrome = `${stem}-chrome.zip`;
	const sources = `${stem}-sources.zip`;
	const out = path.resolve(".output");
	let summary;
	for (const [file, mv] of [
		[firefox, 2],
		[chrome, 3],
	]) {
		const manifest = JSON.parse(
			execFileSync("unzip", ["-p", path.join(out, file), "manifest.json"], {
				encoding: "utf8",
			}),
		);
		assert.equal(manifest.version, version);
		assert.equal(manifest.manifest_version, mv);
		assert.equal(manifest.description, "__MSG_extDescription__");
		const messages = JSON.parse(
			execFileSync(
				"unzip",
				["-p", path.join(out, file), "_locales/en/messages.json"],
				{ encoding: "utf8" },
			),
		);
		summary ??= messages.extDescription.message;
		assert.equal(messages.extDescription.message, summary);
		if (mv === 2)
			assert.equal(
				manifest.browser_specific_settings.gecko.id,
				"infectiousstupidity@proton.me",
			);
	}
	checkSources(path.join(out, sources), path.join(out, firefox));
	const bundle = path.join(out, "release");
	rmSync(bundle, { recursive: true, force: true });
	mkdirSync(bundle);
	const sums = [];
	for (const file of [firefox, chrome, sources]) {
		copyFileSync(path.join(out, file), path.join(bundle, file));
		const digest = createHash("sha256")
			.update(readFileSync(path.join(bundle, file)))
			.digest("hex");
		sums.push(`${digest}  ${file}`);
	}
	writeFileSync(path.join(bundle, "SHA256SUMS.txt"), `${sums.join("\n")}\n`);
	writeFileSync(path.join(bundle, "notes.md"), notes);
	await prepareListings(bundle, version, notes, summary);
	console.log("Verified v%s and reproduced the Firefox build.", version);
	console.log(sums.join("\n"));
}
