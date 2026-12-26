import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const amo = "https://addons.mozilla.org/api/v5/addons/addon/ani2arr/";
const firefoxId = "infectiousstupidity@proton.me";
const chromeId = "eabpmdcepaidljblhlojckmkmnhdlfcc";

function report(message) {
	console.log(message);
	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}

async function get(url, headers) {
	const response = await fetch(url, {
		headers,
		signal: AbortSignal.timeout(30_000),
	});
	assert.ok(response.ok, `${url}: HTTP ${response.status}`);
	return response;
}

export function chromeStatus(item, version) {
	assert.equal(item.itemId, chromeId);
	assert.ok(!item.takenDown, "Chrome item taken down");
	const live = item.publishedItemRevisionStatus;
	const submitted = item.submittedItemRevisionStatus;
	const versions =
		live?.state === "PUBLISHED"
			? live.distributionChannels.map((c) => c.crxVersion)
			: [];
	return {
		versions,
		published: versions.includes(version),
		submission: submitted?.state,
		uploading: item.lastAsyncUploadState === "IN_PROGRESS",
	};
}

async function checkChrome(version, verify) {
	const publisher = process.env.CHROME_PUBLISHER_ID;
	const token = process.env.CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN;
	assert.ok(publisher && token, "Missing Chrome publisher ID or access token");
	const response = await get(
		`https://chromewebstore.googleapis.com/v2/publishers/${encodeURIComponent(publisher)}/items/${chromeId}:fetchStatus`,
		{ Authorization: `Bearer ${token}` },
	);
	const status = chromeStatus(await response.json(), version);
	report(
		`Chrome: public ${status.versions.join(", ")}; submission ${status.submission ?? "none"}.`,
	);
	if (verify) {
		if (status.published) return;
		assert.ok(
			status.submission === "PENDING_REVIEW",
			`Chrome ${version} is not published. Check the dashboard.`,
		);
		return report(`Chrome ${version} is not live yet.`);
	}
	assert.ok(
		!status.uploading &&
			!["PENDING_REVIEW", "STAGED"].includes(status.submission),
		"Resolve existing Chrome upload or review first",
	);
	assert.ok(
		status.versions.length > 0,
		"Expected an existing published Chrome listing",
	);
	return status.versions;
}

async function verifyFirefox(version) {
	const response = await fetch(`${amo}versions/${version}/`, {
		signal: AbortSignal.timeout(30_000),
	});
	if (response.status === 404)
		return report(
			`Firefox ${version} is not public yet. Check AMO for pending review or rejection.`,
		);
	assert.ok(response.ok, `AMO HTTP ${response.status}`);
	const entry = await response.json();
	assert.equal(entry.version, version);
	const { file } = entry;
	assert.equal(file.status, "public");
	assert.equal(new URL(file.url).origin, "https://addons.mozilla.org");
	const download = await get(file.url);
	const bytes = Buffer.from(await download.arrayBuffer());
	const hash = createHash("sha256").update(bytes).digest("hex");
	assert.equal(file.hash, `sha256:${hash}`);
	const path = `ani2arr-${version}.xpi`;
	writeFileSync(path, bytes);
	const manifest = JSON.parse(
		execFileSync("unzip", ["-p", path, "manifest.json"], { encoding: "utf8" }),
	);
	assert.equal(manifest.version, version);
	assert.equal(manifest.browser_specific_settings.gecko.id, firefoxId);
	writeFileSync(`${path}.sha256`, `${hash}  ${path}\n`);
	report(
		`Firefox ${version} is public. Verified Mozilla's XPI digest and manifest.`,
	);
}

export function submissionArgs(browser, mode, version, env) {
	assert.ok(["chrome", "firefox"].includes(browser));
	assert.ok(["check", "submit"].includes(mode));
	const stem = `.output/release/ani2arr-${version}`;
	const args =
		browser === "firefox"
			? [
					"--firefox-channel",
					"listed",
					"--firefox-extension-id",
					firefoxId,
					"--firefox-zip",
					`${stem}-firefox.zip`,
					"--firefox-sources-zip",
					`${stem}-sources.zip`,
					"--firefox-amo-metadata-file",
					".output/release/store/firefox-version.json",
				]
			: [
					"--chrome-api-version",
					"v2",
					"--chrome-extension-id",
					chromeId,
					"--chrome-zip",
					`${stem}-chrome.zip`,
				];
	if (mode === "check") return ["--dry-run", ...args];
	assert.equal(env.GITHUB_EVENT_NAME, "push");
	assert.equal(env.GITHUB_REF_PROTECTED, "true");
	assert.equal(env.GITHUB_REF, `refs/tags/v${version}`);
	return args;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [browser, mode, target] = process.argv.slice(2);
	if (mode === "verify") {
		assert.match(target, /^\d+\.\d+\.\d+$/);
		if (browser === "firefox") await verifyFirefox(target);
		else if (browser === "chrome") await checkChrome(target, true);
		else throw new Error("Unknown store");
	} else {
		const { version } = JSON.parse(readFileSync("package.json", "utf8"));
		const args = submissionArgs(browser, mode, version, process.env);
		let published;
		let listing;
		if (browser === "firefox") {
			// Scheduled XPI verification runs without npm dependencies.
			const { planFirefox } = await import("./release-amo.mjs");
			const desired = JSON.parse(
				readFileSync(".output/release/store/firefox-listing.json", "utf8"),
			);
			listing = await planFirefox(amo, firefoxId, desired);
			report(listing.summary);
			published = [listing.version];
		} else {
			published = await checkChrome(version, false);
		}
		for (const previous of published) {
			assert.ok(
				version.localeCompare(previous, "en", { numeric: true }) > 0,
				`${browser}: ${version} must be newer than ${previous}`,
			);
		}
		// WXT's installed publish-extension alias does not load the extension config.
		execFileSync("pnpm", ["exec", "wxt-publish-extension", ...args], {
			stdio: "inherit",
		});
		report(
			`${browser} ${version}: ${mode === "check" ? "dry run passed, nothing uploaded" : "submitted for review, publication not yet verified"}.`,
		);
		if (mode === "submit" && listing) {
			await listing.apply();
			report("Firefox listing synchronized.");
		}
	}
}
