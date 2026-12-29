import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { releaseNotes } from "./release.mjs";
import { planFirefox } from "./release-amo.mjs";
import { firefoxVersion, screenshotHash } from "./release-listings.mjs";
import {
	checkChrome,
	chromeStatus,
	submissionArgs,
	verificationTargets,
	verifyFirefox,
} from "./release-stores.mjs";

test("schedule follows overlapping releases across pages through the timeout window", () => {
	const release = {
		draft: false,
		tag_name: "v2.2.0",
		published_at: "2026-01-01T00:00:00Z",
		assets: [{ name: "SHA256SUMS.txt" }],
	};
	const now = Date.parse("2026-01-31T00:00:00Z");
	const pages = [
		[{ ...release, tag_name: "v2.3.0", published_at: "2026-01-30T00:00:00Z" }],
		[
			release,
			{ ...release, draft: true },
			{ ...release, assets: [] },
			{ ...release, published_at: "2025-12-31T00:00:00Z" },
		],
	];
	assert.deepEqual(verificationTargets(pages, true, now), [
		{ version: "2.3.0", overdue: false },
		{ version: "2.2.0", overdue: true },
	]);
	assert.throws(() =>
		verificationTargets({ ...release, tag_name: "bad" }, false),
	);
});

test("newer Chrome publication does not clear an overdue release", async (t) => {
	t.mock.property(process, "env", {
		CHROME_PUBLISHER_ID: "test",
		CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN: "sample",
		OVERDUE: "true",
	});
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({
			itemId: "eabpmdcepaidljblhlojckmkmnhdlfcc",
			publishedItemRevisionStatus: {
				state: "PUBLISHED",
				distributionChannels: [{ crxVersion: "2.3.0" }],
			},
		}),
	);
	await checkChrome("2.3.0", true);
	await assert.rejects(checkChrome("2.2.0", true), /timeout/);
});

test("Firefox verifies only public metadata and fails overdue 404s", async (t) => {
	const amo = "https://addons.mozilla.org/api/v5/addons/addon/ani2arr/";
	let response = Response.json({
		version: "2.2.0",
		file: { status: "public", url: "https://addons.mozilla.org/download" },
	});
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url === amo)
			return Response.json({ guid: "infectiousstupidity@proton.me" });
		assert.equal(url, `${amo}versions/2.2.0/`);
		return response;
	});
	await verifyFirefox("2.2.0");
	response = new Response(null, { status: 404 });
	await verifyFirefox("2.2.0");
	t.mock.property(process, "env", { OVERDUE: "true" });
	await assert.rejects(verifyFirefox("2.2.0"), /timeout/);
});

const badge = 'alt="Release 2.2.0" src="/badge/Release-v2.2.0-gray"';
const entry = "## v2.2.0 - New\n\nReleased: 2026-12-20\n";

test("publish the dated section only and reject mismatched metadata", () => {
	assert.equal(
		releaseNotes("2.2.0", "v2.2.0", `${entry}\n## v2.1.0 - Old`, badge),
		entry,
	);
	assert.throws(() => releaseNotes("2.2.0", "v2.2.1", entry, badge));
	assert.throws(() => releaseNotes("2.2.0", "v2.2.0", entry, "old badge"));
	assert.throws(() =>
		releaseNotes("2.2.0", "v2.2.0", "## v2.1.0 - Old", badge),
	);
	const draft = entry.replace("2026-12-20", "Unreleased");
	assert.equal(releaseNotes("2.2.0", undefined, draft, badge), draft);
	assert.throws(() => releaseNotes("2.2.0", "v2.2.0", draft, badge));
});

test("no live submission on dispatch, unprotected tags, wrong versions or unknown modes", () => {
	const env = {
		GITHUB_EVENT_NAME: "push",
		GITHUB_REF_PROTECTED: "true",
		GITHUB_REF: "refs/tags/v2.2.0",
	};
	for (const browser of ["firefox", "chrome"]) {
		const check = submissionArgs(browser, "check", "2.2.0", env);
		assert.ok(check.includes("--dry-run"));
		const live = submissionArgs(browser, "submit", "2.2.0", env);
		assert.ok(!live.includes("--dry-run"));
		for (const args of [check, live]) {
			assert.equal(
				args.includes("--firefox-amo-metadata-file"),
				browser === "firefox",
			);
			assert.equal(
				args.includes(".output/release/store/firefox-version.json"),
				browser === "firefox",
			);
		}
		assert.deepEqual(
			live.filter((arg) => arg.endsWith(".zip")),
			browser === "firefox"
				? [
						".output/release/ani2arr-2.2.0-firefox.zip",
						".output/release/ani2arr-2.2.0-sources.zip",
					]
				: [".output/release/ani2arr-2.2.0-chrome.zip"],
		);
		assert.throws(() => submissionArgs(browser, "typo", "2.2.0", env));
		assert.throws(() => submissionArgs(browser, "submit", "2.2.1", env));
		assert.throws(() =>
			submissionArgs(browser, "submit", "2.2.0", {
				...env,
				GITHUB_EVENT_NAME: "workflow_dispatch",
			}),
		);
		assert.throws(() =>
			submissionArgs(browser, "submit", "2.2.0", {
				...env,
				GITHUB_REF_PROTECTED: "false",
			}),
		);
	}
});

test("only the current release's highlights are public on AMO; never truncate an upgrade warning", () => {
	const long = "Important changes. ".repeat(180);
	const notes = releaseNotes(
		"2.2.0",
		"v2.2.0",
		`${entry}\n### Highlights\n\nNew features.\n\n### Added\n${long}\n## v2.1.0 - Old`,
		badge,
	);
	assert.deepEqual(firefoxVersion(notes, "Build help"), {
		version: {
			release_notes: { "en-US": "New features." },
			approval_notes: "Build help",
		},
	});
	assert.equal(
		firefoxVersion(`${entry}\nBug fix.`, "Build help").version.release_notes[
			"en-US"
		],
		"Bug fix.",
	);
	assert.throws(
		() => firefoxVersion(`${entry}\n${long}`, "Build help"),
		/Highlights/,
	);
	assert.throws(() => firefoxVersion(notes, long), /reviewer notes/);
	assert.throws(() => firefoxVersion(entry, "Build help"));
});

const amo = "https://addons.mozilla.org/api/v5/addons/addon/ani2arr/";

async function gallery(t) {
	t.mock.property(process, "env", {
		FIREFOX_JWT_ISSUER: "test",
		FIREFOX_JWT_SECRET: "x".repeat(64),
	});
	const image = readFileSync("docs/images/browse-page.png");
	const caption = "Browse";
	const remote = {
		id: 42,
		position: 0,
		caption: { "en-US": caption },
		image_url: "https://addons.mozilla.org/user-media/previews/full/42.png",
	};
	const addon = {
		guid: "test",
		default_locale: "en-US",
		channels: ["listed"],
		current_version: { version: "2.1.0" },
		summary: { "en-US": "Summary" },
		description: { "en-US": "Description" },
		previews: [remote],
	};
	const desired = {
		summary: "Summary",
		description: "Description",
		previews: [
			{ file: "browse-page.png", hash: await screenshotHash(image), caption },
		],
	};
	const writes = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(init.redirect, "error");
		if (String(url) === remote.image_url || String(url).endsWith("/43.png")) {
			assert.equal(init.headers, undefined);
			return new Response(
				String(url) === remote.image_url
					? image
					: readFileSync("docs/images/anichart.png"),
			);
		}
		assert.match(init.headers.Authorization, /^JWT /);
		if (init.method === "GET") {
			assert.ok(url === `${amo}?show_source=true` || url === amo);
			return Response.json(addon);
		}
		writes.push([init.method, url, init.body]);
		return new Response(null, { status: init.method === "POST" ? 503 : 204 });
	});
	return { addon, desired, remote, writes };
}

test("Firefox rehearsal is read-only and caption changes reuse the live image", async (t) => {
	const { desired, writes } = await gallery(t);
	const unchanged = await planFirefox(amo, "test", desired);
	await unchanged.apply();
	assert.deepEqual(writes, []);
	desired.description = "Updated";
	desired.previews[0].caption = "New caption";
	const plan = await planFirefox(amo, "test", desired);
	assert.deepEqual(writes, []);
	await plan.apply();
	assert.deepEqual(writes, [
		["PATCH", amo, JSON.stringify({ description: { "en-US": "Updated" } })],
		[
			"PATCH",
			`${amo}previews/42/`,
			JSON.stringify({ caption: { "en-US": "New caption" } }),
		],
	]);
});

test("no deletion for unknown images, wrong releases, manual edits or failed replacements", async (t) => {
	const { desired, remote, writes } = await gallery(t);
	const old = desired.previews;
	desired.previews = [
		{
			file: "anichart.png",
			hash: await screenshotHash(readFileSync("docs/images/anichart.png")),
			caption: "AniChart",
		},
	];
	await assert.rejects(planFirefox(amo, "test", desired), /Unmanaged/);
	desired.previous = { tag: "v2.0.0", previews: old };
	await assert.rejects(planFirefox(amo, "test", desired), /Unmanaged/);
	desired.previous.tag = "v2.1.0";
	remote.caption.fr = "Parcourir";
	await assert.rejects(planFirefox(amo, "test", desired), /Unmanaged/);
	delete remote.caption.fr;
	const plan = await planFirefox(amo, "test", desired);
	await assert.rejects(plan.apply(), /503/);
	assert.deepEqual(
		writes.map(([method]) => method),
		["POST"],
	);
});

test("retire only the same managed image, rechecking for edits after submission", async (t) => {
	const { addon, desired, writes } = await gallery(t);
	const old = {
		id: 43,
		position: 1,
		caption: { "en-US": "Chart" },
		image_url: "https://addons.mozilla.org/user-media/previews/full/43.png",
	};
	addon.previews.push(old);
	desired.previous = {
		tag: "v2.1.0",
		previews: [
			{
				hash: await screenshotHash(readFileSync("docs/images/anichart.png")),
				caption: "Chart",
			},
		],
	};
	const plan = await planFirefox(amo, "test", desired);
	old.caption.fr = "Graphique";
	await assert.rejects(plan.apply(), /changed during submission/);
	assert.deepEqual(writes, []);
	delete old.caption.fr;
	const reviewed = await planFirefox(amo, "test", desired);
	await reviewed.apply();
	assert.deepEqual(writes, [["DELETE", amo + "previews/43/", undefined]]);
});

test("a Chrome review or a tester rollout is not public availability of this version", () => {
	const item = {
		itemId: "eabpmdcepaidljblhlojckmkmnhdlfcc",
		publishedItemRevisionStatus: {
			state: "PUBLISHED",
			distributionChannels: [{ crxVersion: "2.1.0" }],
		},
		submittedItemRevisionStatus: {
			state: "PENDING_REVIEW",
			distributionChannels: [{ crxVersion: "2.2.0" }],
		},
	};
	assert.equal(chromeStatus(item, "2.2.0").published, false);
	assert.equal(chromeStatus(item, "2.1.0").published, true);
	item.publishedItemRevisionStatus.state = "PUBLISHED_TO_TESTERS";
	assert.equal(chromeStatus(item, "2.1.0").published, false);
});
