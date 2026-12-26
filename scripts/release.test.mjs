import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseNotes } from "./release.mjs";
import { chromeStatus, submissionArgs } from "./release-stores.mjs";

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
