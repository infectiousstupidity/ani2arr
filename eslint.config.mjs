/** Root ESLint flat config for project lint rules and plugin setup. */
// eslint.config.mjs
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import pluginReact from "eslint-plugin-react";
import { defineConfig } from "eslint/config";
import autoImports from "./.wxt/eslint-auto-imports.mjs";
import reactYouMightNotNeedAnEffect from "eslint-plugin-react-you-might-not-need-an-effect";
import reactHooks from "eslint-plugin-react-hooks";
import eslintPluginUnicorn from "eslint-plugin-unicorn";
import { importX } from "eslint-plugin-import-x";
import { reactRefresh } from "eslint-plugin-react-refresh";
import nounsanitized from "eslint-plugin-no-unsanitized";

export default defineConfig([
	autoImports,
	{
		files: ["**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
		plugins: { js },
		extends: ["js/recommended"],
	},
	{
		files: ["**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
		languageOptions: { globals: globals.browser },
	},
	{
		files: ["**/*.mjs", "vite.*.config.mjs"],
		languageOptions: { globals: { ...globals.node } },
	},

	// TypeScript + React base
	importX.flatConfigs.recommended,
	importX.flatConfigs.typescript,
	tseslint.configs.recommended,
	pluginReact.configs.flat.recommended,
	pluginReact.configs.flat["jsx-runtime"],
	reactYouMightNotNeedAnEffect.configs.recommended,
	reactRefresh.configs.vite(),
	reactHooks.configs.flat["recommended-latest"],
	eslintPluginUnicorn.configs.recommended,
	nounsanitized.configs.recommended,
	{
		rules: {
			"unicorn/better-regex": "warn",
			"unicorn/prevent-abbreviations": "off",
			"unicorn/no-null": "off",
			complexity: ["error", 20],
			"max-depth": ["error", 4],
			"max-nested-callbacks": ["error", 4],
			"max-params": ["error", { max: 6 }],
		},
	},

	// Project-wide rules
	{
		settings: { react: { version: "detect" } },
		rules: {
			"react/prop-types": "off",
			"react/display-name": ["error", { ignoreTranspilerName: false }],
		},
	},

	// Tests override (Vitest + "_" ignore patterns)
	{
		files: [
			"**/*.test.{ts,tsx,js,jsx}",
			"**/__tests__/**/*.{ts,tsx,js,jsx}",
			"src/**/tests/**/*.{ts,tsx,js,jsx}",
		],
		languageOptions: { globals: { ...globals.vitest } },
		rules: {
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					argsIgnorePattern: "^_",
					varsIgnorePattern: "^_",
					caughtErrorsIgnorePattern: "^_",
				},
			],
		},
	},
]);
