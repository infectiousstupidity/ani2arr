/** Shared RPC handlers and helpers for provider connection flows. */
// src/rpc/handlers/provider.handlers.ts

import { browser } from "wxt/browser";
import {
	radarrClient,
	seerrClient,
	sonarrClient,
} from "@/background/api-services";
import {
	getProviderConfig,
	getSeerrConfig,
	requireProviderCredentials,
} from "@/background/provider-config";
import { buildProviderOpenUrl } from "@/providers/provider-links";
import { getSeerrXsrfToken } from "@/providers/seerr/csrf-token";
import type {
	CheckSeerrSessionInput,
	OpenProviderPageInput,
	OpenProviderPageOutput,
	OpenSeerrPageInput,
	OpenSeerrPageOutput,
	ProviderConnectionTestInput,
	TestSeerrApiKeyConnectionInput,
} from "@/rpc/types";
import {
	normalizeSeerrApiKeyConnectionInput,
	normalizeSeerrUrlInput,
} from "@/settings/seerr-config";
import { createError } from "@/shared/errors/error-utils";
import { ErrorCode } from "@/shared/errors/error.types";
import { normalizeInputCredentials } from "./provider-credentials";

async function openTab(url?: string | null): Promise<{ opened: boolean }> {
	if (!url) return { opened: false };

	try {
		await browser.tabs.create({ url });
		return { opened: true };
	} catch {
		return { opened: false };
	}
}

export const providerHandlers = {
	async openProviderPage({
		provider,
		target,
	}: OpenProviderPageInput): Promise<OpenProviderPageOutput> {
		const config = await getProviderConfig(provider);
		const isDetails = target.type === "details";

		if (!config || (isDetails && !target.providerRouteSlug?.trim())) {
			return { opened: false };
		}

		return openTab(
			buildProviderOpenUrl({
				provider,
				baseUrl: config.url,
				isInLibrary: isDetails,
				...(isDetails ? { providerRouteSlug: target.providerRouteSlug } : {}),
				...("searchTerm" in target && target.searchTerm
					? { searchTerm: target.searchTerm }
					: {}),
			}),
		);
	},

	async openSeerrPage({
		mediaType,
		tmdbId,
	}: OpenSeerrPageInput): Promise<OpenSeerrPageOutput> {
		const config = await getSeerrConfig();
		const root = config?.url.trim().replace(/\/+$/, "");

		if (!root) return { opened: false };

		return openTab(
			`${root}/${mediaType === "movie" ? "movie" : "tv"}/${tmdbId}`,
		);
	},

	async testSonarrConnection(input?: ProviderConnectionTestInput) {
		return sonarrClient.testConnection(
			input
				? normalizeInputCredentials("sonarr", input.credentials)
				: await requireProviderCredentials("sonarr"),
		);
	},

	async testRadarrConnection(input?: ProviderConnectionTestInput) {
		return radarrClient.testConnection(
			input
				? normalizeInputCredentials("radarr", input.credentials)
				: await requireProviderCredentials("radarr"),
		);
	},

	checkSeerrSession({ url }: CheckSeerrSessionInput) {
		const normalizedUrl = normalizeSeerrUrlInput(url);
		if (!normalizedUrl) throw new Error("Seerr URL is required.");

		return seerrClient.validateConnection({
			url: normalizedUrl,
			auth: { mode: "session" },
		});
	},

	testSeerrApiKeyConnection(input: TestSeerrApiKeyConnectionInput) {
		const normalized = normalizeSeerrApiKeyConnectionInput(input);
		return seerrClient.validateConnection({
			url: normalized.url,
			auth: normalized.auth,
		});
	},

	async checkConfiguredSeerrConnection() {
		const connection = await getSeerrConfig();
		if (!connection) throw new Error("Seerr connection is required.");
		return seerrClient.validateConnection(connection);
	},

	async checkConfiguredSeerrCsrfSupport() {
		const connection = await getSeerrConfig();
		if (!connection || connection.auth.mode !== "session") {
			throw createError(
				ErrorCode.CONFIGURATION_ERROR,
				"A configured Seerr browser session is required for CSRF support.",
				"Connect Seerr with browser-session authentication before enabling CSRF support.",
			);
		}

		const token = await getSeerrXsrfToken(connection.url);
		if (!token) {
			throw createError(
				ErrorCode.SEERR_CSRF_REQUIRED,
				"Cookie permission is enabled, but the configured Seerr XSRF token is unavailable.",
				"Cookie access is enabled, but no Seerr XSRF token is available. Open or reload the configured Seerr server in the same browser profile, then try again. HTTPS may be required, and Firefox Containers can isolate the cookie.",
			);
		}

		return { ok: true as const };
	},
};
