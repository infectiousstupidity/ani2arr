import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// pnpm's JSON report includes every severity at the info threshold. Treat
// transport, schema, count and exit-status errors as failures, not clean scans.
export function verifyAudit(report, status) {
	if (
		!report ||
		report.error ||
		!report.advisories ||
		Array.isArray(report.advisories) ||
		typeof report.advisories !== "object" ||
		!Number.isInteger(report.metadata?.totalDependencies) ||
		report.metadata.totalDependencies <= 0
	) {
		throw new Error("Missing or invalid dependency audit report");
	}
	const counts = new Map(
		["info", "low", "moderate", "high", "critical"].map((severity) => [
			severity,
			0,
		]),
	);
	const advisories = Object.values(report.advisories);
	for (const advisory of advisories) {
		const severity = advisory?.severity;
		if (!counts.has(severity)) {
			throw new Error("Missing or unknown advisory severity");
		}
		counts.set(severity, counts.get(severity) + 1);
	}
	const summary = report.metadata.vulnerabilities;
	if (
		!summary ||
		Object.keys(summary).length !== counts.size ||
		[...counts].some(([severity, count]) => summary[severity] !== count)
	) {
		throw new Error("Invalid audit severity summary");
	}
	if (status !== (advisories.length ? 1 : 0)) {
		throw new Error("Unexpected audit exit status or report");
	}
	if (counts.get("high") || counts.get("critical")) {
		throw new Error("High or critical dependency advisories reported");
	}
	return counts;
}

function audit(args) {
	if (args.length && (args.length !== 1 || args[0] !== "--prod")) {
		throw new Error("Usage: pnpm run audit or pnpm run audit:prod");
	}
	const pnpm = process.env.npm_execpath;
	if (!pnpm) {
		throw new Error("Run this check through the pnpm script");
	}
	const auditArgs = ["audit", "--audit-level", "info", "--json", ...args];
	const isScript = /\.[cm]?js$/i.test(pnpm);
	const result = spawnSync(
		isScript ? process.execPath : pnpm,
		isScript ? [pnpm, ...auditArgs] : auditArgs,
		{ encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
	);
	if (result.stdout) process.stdout.write(result.stdout);
	if (result.stderr) process.stderr.write(result.stderr);
	if (result.error) throw result.error;
	if (result.signal) throw new Error(`Audit interrupted: ${result.signal}`);
	const counts = verifyAudit(JSON.parse(result.stdout), result.status);
	console.log("Advisory counts:", Object.fromEntries(counts));
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		audit(process.argv.slice(2));
	} catch (error) {
		console.error(error);
		process.exitCode = 1;
	}
}
