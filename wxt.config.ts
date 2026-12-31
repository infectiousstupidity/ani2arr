// wxt.config.ts

import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type WxtViteConfig } from "wxt";

export default defineConfig({
	webExt: {
		openDevtools: true,
		binaries: { firefox: "firefoxdeveloperedition" },
		chromiumArgs: ["--auto-open-devtools-for-tabs"],
	},
	dev: {
		server: {
			port: 3334,
		},
	},
	srcDir: "src",
	// Content scripts are IIFEs: a normal import() would inline Joyride on every page.
	hooks: {
		"vite:build:extendConfig"([entry], config) {
			if (entry?.name === "tour" && config.build?.lib) {
				config.build.lib.formats = ["es"];
			}
			if (entry?.type === "content-script") {
				config.plugins?.push({
					name: "ani2arr:tour-module",
					enforce: "pre",
					transform(code, id) {
						if (!id.endsWith("/content/tour/use-page-tour.ts")) return;
						return code.replace(
							'import("./start")',
							'import(/* @vite-ignore */ browser.runtime.getURL("/tour.js"))',
						);
					},
				});
			}
		},
	},

	modules: [
		"@wxt-dev/auto-icons",
		"@wxt-dev/webextension-polyfill",
		"@wxt-dev/i18n/module",
	],

	vite: () =>
		({
			plugins: [
				react(),
				babel({
					presets: [reactCompilerPreset()],
				}),
				tailwindcss(),
				{
					name: "ignore",
					config: () => ({
						server: {
							watch: {
								ignored: ["**/docs/**", "**/scripts/**"],
							},
						},
					}),
				},
			],
			dev: { sourcemap: { css: true } },
			build: {
				sourcemap: (() => {
					const sm = process.env.GENERATE_SOURCEMAP;
					if (sm === "true") return true;
					if (sm === "hidden") return "hidden";
					if (sm === "inline") return "inline";
					return false;
				})(),
			},
		}) as WxtViteConfig,

	manifest: ({ manifestVersion }) => {
		const backgroundFetchHosts = [
			"https://graphql.anilist.co/*",
			"https://api.jikan.moe/*",
			"https://github.com/anibridge/anibridge-mappings/releases/download/v3/mappings.min.json",
			"https://release-assets.githubusercontent.com/*",
		];

		const basePermissions = ["storage", "alarms"];

		const mv3Permissions = {
			permissions: basePermissions,
			host_permissions: backgroundFetchHosts,
			optional_permissions: ["cookies"],
			optional_host_permissions: ["http://*/*", "https://*/*"],
		};

		const mv2Permissions = {
			permissions: [...basePermissions, ...backgroundFetchHosts],
			optional_permissions: ["cookies", "http://*/*", "https://*/*"],
		};

		return {
			name: "__MSG_extName__",
			web_accessible_resources:
				manifestVersion === 3
					? [
							{
								resources: ["tour.js"],
								matches: [
									"https://anilist.co/*",
									"https://anichart.net/*",
									"https://www.anichart.net/*",
									"https://myanimelist.net/*",
								],
							},
						]
					: ["tour.js"],
			description: "__MSG_extDescription__",
			default_locale: "en",
			...(manifestVersion === 3 ? mv3Permissions : mv2Permissions),
			options_ui: {
				page: "options/index.html",
				open_in_tab: true,
			},
			browser_specific_settings: {
				gecko: {
					id: "infectiousstupidity@proton.me",
					strict_min_version: "142.0",
					data_collection_permissions: {
						required: ["authenticationInfo", "websiteContent"],
					},
				},
			},
		};
	},
});
