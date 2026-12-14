/** One-time #207 evidence capture. Run before removing the old lint stack. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ESLint } from "eslint";
import * as prettier from "prettier";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
	encoding: "utf8",
}).trim();
process.chdir(root);
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
	.split("\0")
	.filter(Boolean);
const eslint = new ESLint({ cwd: root });
const extensions = ["js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts"];
const samples = extensions.flatMap((extension) => [
	`src/lint-parity-example.${extension}`,
	`lint-parity-example.${extension}`,
]);
for (const extension of ["js", "jsx", "ts", "tsx"]) {
	samples.push(
		`src/lint-parity-example.test.${extension}`,
		`src/__tests__/lint-parity-example.${extension}`,
		`src/tests/lint-parity-example.${extension}`,
	);
}
samples.push(
	".wxt/lint-parity-example.ts",
	".output/lint-parity-example.js",
	"node_modules/lint-parity-example.js",
);

// Group by the actual effective config, not by a guessed preset name.
const groups = new Map();
const ignored = [];
for (const file of new Set([
	...tracked.filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)),
	...samples,
])) {
	const config = await eslint.calculateConfigForFile(file);
	if (!config || (await eslint.isPathIgnored(file))) {
		ignored.push(file);
		continue;
	}
	const { languageOptions = {}, plugins = {}, rules = {}, settings = {},
		linterOptions = {}, processor } = config;
	const effective = {
		rules,
		globals: languageOptions.globals,
		ecmaVersion: languageOptions.ecmaVersion,
		sourceType: languageOptions.sourceType,
		parser: languageOptions.parser?.meta?.name,
		parserOptions: languageOptions.parserOptions,
		plugins: Object.keys(plugins),
		settings,
		linterOptions,
		processor: processor?.meta?.name,
	};
	const key = JSON.stringify(effective);
	if (!groups.has(key)) groups.set(key, { effective, files: [] });
	groups.get(key).files.push(file);
}

// Preserve the existing format script's actual scope, including its exclusions.
const formatFiles = tracked.filter((file) =>
	/^src\/.*\.(?:ts|tsx|css|html|yml)$/.test(file) ||
	/^perf\/.*\.(?:ts|tsx)$/.test(file) ||
	/^scripts\/.*\.mjs$/.test(file) ||
	/^[^/]+\.(?:ts|mjs)$/.test(file) ||
	["package.json", "tsconfig.json", "pnpm-workspace.yaml"].includes(file),
);
const formatting = new Map();
for (const file of formatFiles) {
	const config = await prettier.resolveConfig(resolve(root, file), {
		editorconfig: true,
	});
	const info = await prettier.getFileInfo(file, { ignorePath: ".gitignore" });
	const effective = { config, ...info };
	const key = JSON.stringify(effective);
	if (!formatting.has(key)) formatting.set(key, { effective, files: [] });
	formatting.get(key).files.push(file);
}

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
console.log(JSON.stringify({
	revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
	node: process.version,
	eslint: ESLint.version,
	prettier: prettier.version,
	scripts: manifest.scripts,
	lintStaged: manifest["lint-staged"],
	directDependencyCounts: {
		runtime: Object.keys(manifest.dependencies ?? {}).length,
		development: Object.keys(manifest.devDependencies ?? {}).length,
	},
	lint: { groups: [...groups.values()], ignored, syntheticPaths: samples },
	format: [...formatting.values()],
}, null, 2));
