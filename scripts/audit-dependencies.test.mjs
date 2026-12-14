import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyAudit } from "./audit-dependencies.mjs";

function report(...severities) {
	const vulnerabilities = {
		info: 0,
		low: 0,
		moderate: 0,
		high: 0,
		critical: 0,
	};
	const advisories = {};
	for (const [index, severity] of severities.entries()) {
		advisories[index] = { severity };
		vulnerabilities[severity]++;
	}
	return {
		advisories,
		metadata: { totalDependencies: 10, vulnerabilities },
	};
}

test("clean audit succeeds", () => {
	assert.equal(verifyAudit(report(), 0).get("high"), 0);
});

test("all non-blocking severities are retained", () => {
	const counts = verifyAudit(report("info", "low", "moderate", "low"), 1);
	assert.equal(counts.get("info"), 1);
	assert.equal(counts.get("low"), 2);
	assert.equal(counts.get("moderate"), 1);
});

for (const severity of ["high", "critical"]) {
	test(`${severity} blocks`, () => {
		assert.throws(() => verifyAudit(report(severity), 1), /High or critical/);
	});
}

test("registry errors and incomplete or empty reports block", () => {
	for (const invalid of [
		null,
		{},
		{ ...report(), error: { code: "ERR_PNPM_AUDIT_BAD_RESPONSE" } },
		{ ...report(), metadata: {} },
	]) {
		assert.throws(() => verifyAudit(invalid, 0));
	}
});

test("unknown severity and count mismatches block", () => {
	assert.throws(() => verifyAudit(report("unknown"), 1));
	const inconsistent = report("low");
	inconsistent.metadata.vulnerabilities.low = 0;
	assert.throws(() => verifyAudit(inconsistent, 1));
});

test("invalid exit statuses block even with a plausible report", () => {
	for (const status of [1, 2, null]) {
		assert.throws(() => verifyAudit(report(), status));
	}
	assert.throws(() => verifyAudit(report("low"), 0));
});
