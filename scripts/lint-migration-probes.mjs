/** One-time #207 behavior probes. Generated source is never executed. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ESLint } from "eslint";

const candidate = process.argv[2];
if (process.argv.length > 3 || (candidate && candidate.startsWith("-"))) {
	throw new Error("Usage: node scripts/lint-migration-probes.mjs [candidate-config]");
}

const effectImport = 'import { useEffect, useState } from "react";\n';
const complexity = (branches) => `export function count(value: number) {
	let result = 0;
	${Array.from({ length: branches }, (_, i) => `if (value === ${i}) result++;`).join("\n\t")}
	return result;
}\n`;

// Each pair asserts a specific diagnostic, not merely a nonzero process status.
// Other diagnostics remain visible for manual review.
const pairs = [
	{
		name: "dom-property", ext: "ts", rule: "no-unsanitized/property",
		bad: "export function render(node: HTMLElement, value: string) { node.innerHTML = value; }",
		good: "export function render(node: HTMLElement, value: string) { node.textContent = value; }",
	},
	{
		name: "dom-method", ext: "ts", rule: "no-unsanitized/method",
		bad: 'export function render(node: HTMLElement, value: string) { node.insertAdjacentHTML("beforeend", value); }',
		good: "export function render(node: HTMLElement, value: string) { node.append(value); }",
	},
	{
		name: "hooks-order", ext: "tsx", rule: "react-hooks/rules-of-hooks",
		bad: 'import { useState } from "react"; export function View({ show }: { show: boolean }) { if (show) { useState(0); } return <div />; }',
		good: 'import { useState } from "react"; export function View({ show }: { show: boolean }) { const [count] = useState(0); return show ? <div>{count}</div> : null; }',
	},
	{
		name: "effect-deps", ext: "tsx", rule: "react-hooks/exhaustive-deps",
		bad: 'import { useEffect } from "react"; export function View({ title }: { title: string }) { useEffect(() => { document.title = title; }, []); return <div />; }',
		good: 'import { useEffect } from "react"; export function View({ title }: { title: string }) { useEffect(() => { document.title = title; }, [title]); return <div />; }',
	},
	{
		name: "compiler-state", ext: "tsx", rule: "react-hooks/set-state-in-effect",
		bad: effectImport + 'export function View({ value }: { value: number }) { const [count, setCount] = useState(0); useEffect(() => { setCount(value); }, [value]); return <div>{count}</div>; }',
		good: 'export function View({ value }: { value: number }) { return <div>{value}</div>; }',
	},
	{
		name: "derived-state", ext: "tsx", rule: "react-you-might-not-need-an-effect/no-derived-state",
		bad: effectImport + 'export function View() { const [firstName] = useState("First"); const [lastName] = useState("Last"); const [fullName, setFullName] = useState(""); useEffect(() => { setFullName(firstName + " " + lastName); }, [firstName, lastName]); return <div>{fullName}</div>; }',
		good: 'import { useState } from "react"; export function View() { const [firstName] = useState("First"); const [lastName] = useState("Last"); return <div>{firstName} {lastName}</div>; }',
	},
	{
		name: "refresh", ext: "tsx", rule: "react-refresh/only-export-components",
		bad: "export function utility() { return 1; } export function View() { return <div />; }",
		good: "export const version = 1; export function View() { return <div />; }",
	},
	{
		name: "complexity", ext: "ts", rule: "complexity",
		bad: complexity(20), good: complexity(19),
	},
	{
		name: "depth", ext: "ts", rule: "max-depth",
		bad: "export function example(value: number) { if (value > 0) { if (value > 1) { if (value > 2) { if (value > 3) { if (value > 4) { return true; } } } } } return false; }",
		good: "export function example(value: number) { if (value > 0) { if (value > 1) { if (value > 2) { if (value > 3) { return true; } } } } return false; }",
	},
	{
		name: "parameters", ext: "ts", rule: "max-params",
		bad: "export function sum(a: number, b: number, c: number, d: number, e: number, f: number, g: number) { return a + b + c + d + e + f + g; }",
		good: "export function sum(a: number, b: number, c: number, d: number, e: number, f: number) { return a + b + c + d + e + f; }",
	},
	{
		name: "callbacks", ext: "ts", rule: "max-nested-callbacks",
		bad: "export function example() { queueMicrotask(() => { queueMicrotask(() => { queueMicrotask(() => { queueMicrotask(() => { queueMicrotask(() => { document.title = 'done'; }); }); }); }); }); }",
		good: "export function example() { queueMicrotask(() => { queueMicrotask(() => { queueMicrotask(() => { queueMicrotask(() => { document.title = 'done'; }); }); }); }); }",
	},
	{
		name: "wxt-global", ext: "js", rule: "no-undef",
		bad: "export default defineMissingEntrypoint(() => {});",
		good: "export default defineBackground(() => {});",
	},
	{
		name: "compiler-immutability", ext: "tsx", rule: "react-hooks/immutability",
		bad: 'export function View({ item }: { item: { value: number } }) { item.value = 1; return <div>{item.value}</div>; }',
		good: 'export function View({ item }: { item: { value: number } }) { const next = { ...item, value: 1 }; return <div>{next.value}</div>; }',
	},
	{
		name: "regex", ext: "ts", rule: "unicorn/better-regex",
		bad: "export const digits = /[0-9]/;",
		good: "export const digits = /\\d/;",
	},
	{
		name: "alias", ext: "ts", rule: "import-x/no-unresolved",
		bad: 'import { parseAnimeFormat } from "@/missing-lint-parity-module"; export { parseAnimeFormat };',
		good: 'import { parseAnimeFormat } from "@/shared/types/anime-format"; export { parseAnimeFormat };',
	},
	{
		name: "unused", ext: "ts", rule: "@typescript-eslint/no-unused-vars",
		bad: "export function example() { const unused = 1; return 2; }",
		good: "export function example() { const used = 1; return used; }",
	},
	{
		name: "test-unused", ext: "test.ts", rule: "@typescript-eslint/no-unused-vars",
		bad: "export function example() { const unused = 1; return 2; }",
		good: "export function example() { const _unused = 1; return 2; }",
	},
];

const aliases = {
	"@typescript-eslint": "typescript",
	"react-hooks": "react",
	"react-hooks-js": "react",
	"react-refresh": "react",
	"react-refresh-js": "react",
	"import-x": "import",
	"import-x-js": "import",
	"unicorn-js": "unicorn",
};
function canonical(rule) {
	if (!rule) return null;
	const normalized = rule.replace(/^([^()]+)\(([^()]+)\)$/, "$1/$2");
	const index = normalized.indexOf("/");
	if (index < 0) return `eslint/${normalized}`;
	const prefix = normalized.slice(0, index);
	// Oxlint implements TypeScript unused-variable checking in the core rule.
	if (["@typescript-eslint/no-unused-vars", "typescript/no-unused-vars"].includes(normalized)) {
		return "eslint/no-unused-vars";
	}
	return `${aliases[prefix] ?? prefix}${normalized.slice(index)}`;
}

const directory = mkdtempSync(join(process.cwd(), "src", "lint-parity-"));
try {
	const cases = pairs.flatMap(({ name, ext, rule, bad, good }) =>
		[["bad", bad], ["good", good]].map(([kind, source]) => {
			const file = join(directory, `${name}-${kind}.${ext}`);
			writeFileSync(file, `${source}\n`, { flag: "wx" });
			return { file, kind, rule };
		}),
	);
	const eslint = new ESLint();
	const oldResults = await eslint.lintFiles(cases.map(({ file }) => file));
	const previous = new Map(oldResults.map((result) => [basename(result.filePath),
		result.messages.map((message) => ({ rule: canonical(message.ruleId),
			severity: message.severity, message: message.message, fatal: message.fatal })),
	]));
	let next;
	if (candidate) {
		const result = spawnSync("pnpm", ["exec", "oxlint", "-c", candidate,
			"--format", "json", ...cases.map(({ file }) => file)], {
			encoding: "utf8", maxBuffer: 10 * 1024 * 1024,
		});
		if (result.error) throw result.error;
		if (![0, 1].includes(result.status)) throw new Error(result.stderr);
		const report = JSON.parse(result.stdout);
		if (report.number_of_files !== cases.length || !Array.isArray(report.diagnostics)) {
			throw new Error("Oxlint did not report all probe files");
		}
		if (result.status === 0 && report.diagnostics.some((d) => d.severity === "error")) {
			throw new Error("Oxlint returned success despite error diagnostics");
		}
		next = new Map(cases.map(({ file }) => [basename(file), []]));
		for (const diagnostic of report.diagnostics) {
			const messages = next.get(basename(diagnostic.filename ?? ""));
			if (!messages || !diagnostic.code || !["error", "warning"].includes(diagnostic.severity)) {
				throw new Error(`Unexpected diagnostic: ${JSON.stringify(diagnostic)}`);
			}
			messages.push({ rule: canonical(diagnostic.code),
				severity: diagnostic.severity === "error" ? 2 : 1, message: diagnostic.message });
		}
	}
	const report = cases.map(({ file, kind, rule }) => {
		const name = basename(file);
		const before = previous.get(name);
		if (!before || before.some((message) => message.fatal || !message.rule)) {
			throw new Error(`ESLint failed to lint ${name}: ${JSON.stringify(before)}`);
		}
		const after = next?.get(name);
		const target = canonical(rule);
		const severity = (messages) => Math.max(0, ...messages.filter((message) =>
			message.rule === target).map((message) => message.severity));
		const baselineSeverity = severity(before);
		const candidateSeverity = after ? severity(after) : null;
		const baselinePassed = kind === "bad" ? baselineSeverity > 0 : baselineSeverity === 0;
		const candidatePassed = after ? candidateSeverity === baselineSeverity : null;
		return { file: name, rule, kind, baselineSeverity, candidateSeverity,
			baselinePassed, candidatePassed, before, after };
	});
	console.log(JSON.stringify(report, null, 2));
	if (report.some((item) => !item.baselinePassed || item.candidatePassed === false)) {
		process.exitCode = 1;
	}
} finally {
	rmSync(directory, { recursive: true, force: true });
}
