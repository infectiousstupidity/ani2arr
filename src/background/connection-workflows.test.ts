/** Tests settings commits with their background connection effects. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "wxt/browser";
import { PROVIDER_CONNECTION_REVISION_CHANGE_KEY } from "@/rpc/revision-signals";
import {
	getExtensionOptionsSnapshot,
	getPublicOptionsSnapshot,
	saveProviderConnectionSnapshot,
	saveSeerrConnectionSnapshot,
} from "@/settings/store";
import {
	commitProviderConnection,
	commitSeerrConnection,
} from "./connection-workflows";

const cleanupUnusedProviderHostPermissionMock = vi.hoisted(() => vi.fn());
const removeSeerrCsrfCookiePermissionMock = vi.hoisted(() => vi.fn());
const refreshProviderLibraryMock = vi.hoisted(() => vi.fn());
const clearSeerrMediaCacheMock = vi.hoisted(() => vi.fn());
const refreshMappingPipelineMock = vi.hoisted(() => vi.fn());
const warnMock = vi.hoisted(() => vi.fn());

const clearSeriesSnapshotCacheMock = vi.hoisted(() => vi.fn());
const clearMovieSnapshotCacheMock = vi.hoisted(() => vi.fn());

vi.mock("@/settings/provider-permissions", () => ({
	cleanupUnusedProviderHostPermission: cleanupUnusedProviderHostPermissionMock,
	removeSeerrCsrfCookiePermission: removeSeerrCsrfCookiePermissionMock,
}));

vi.mock("./api-services", () => ({
	captureResetGuard: vi.fn().mockReturnValue(() => true),
	refreshProviderLibrary: refreshProviderLibraryMock,
	sonarrLibrary: { clearSeriesSnapshotCache: clearSeriesSnapshotCacheMock },
	radarrLibrary: { clearMovieSnapshotCache: clearMovieSnapshotCacheMock },
	seerrClient: { clearMediaCache: clearSeerrMediaCacheMock },
}));

vi.mock("./mapping-refresh", () => ({
	refreshMappingPipeline: refreshMappingPipelineMock,
}));

vi.mock("@/shared/utils/logger", () => ({ logger: { warn: warnMock } }));

const SONARR = { url: "https://sonarr.example", apiKey: "sonarr-key" };
const RADARR = { url: "https://radarr.example", apiKey: "radarr-key" };

describe("connection workflows", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		refreshMappingPipelineMock.mockReset().mockResolvedValue(false);
		refreshProviderLibraryMock.mockImplementation(async () => {});
		cleanupUnusedProviderHostPermissionMock.mockImplementation(async () => {});
		removeSeerrCsrfCookiePermissionMock.mockResolvedValue(true);
	});

	it("preserves connection settings when the revision write fails and signals on retry", async () => {
		await saveProviderConnectionSnapshot("radarr", RADARR);
		const previousPrivate = await getExtensionOptionsSnapshot();
		const previousPublic = await getPublicOptionsSnapshot();
		const previousStorage = await browser.storage.local.get(null);
		expect(previousPublic.providers.sonarr.isConfigured).toBe(false);
		expect(previousPublic.providers.radarr.isConfigured).toBe(true);

		const set = browser.storage.local.set.bind(browser.storage.local);
		let rejectRevisionWrite = true;
		const write = vi
			.spyOn(browser.storage.local, "set")
			.mockImplementation(async (items) => {
				if (
					rejectRevisionWrite &&
					PROVIDER_CONNECTION_REVISION_CHANGE_KEY in items
				) {
					throw new Error(`Storage write failed for ${SONARR.apiKey}`);
				}
				await set(items);
			});

		await expect(commitProviderConnection("sonarr", SONARR)).rejects.toThrow(
			/^Could not save provider connection\.$/,
		);
		await expect(getExtensionOptionsSnapshot()).resolves.toEqual(
			previousPrivate,
		);
		await expect(getPublicOptionsSnapshot()).resolves.toEqual(previousPublic);
		await expect(browser.storage.local.get(null)).resolves.toEqual(
			previousStorage,
		);
		expect(refreshProviderLibraryMock).not.toHaveBeenCalled();
		expect(refreshMappingPipelineMock).not.toHaveBeenCalled();

		rejectRevisionWrite = false;
		write.mockClear();
		await expect(
			commitProviderConnection("sonarr", SONARR),
		).resolves.toBeUndefined();

		const savedPrivate = await getExtensionOptionsSnapshot();
		expect(savedPrivate.providers.sonarr).toEqual({
			...previousPrivate.providers.sonarr,
			...SONARR,
		});
		expect(savedPrivate.providers.radarr).toEqual(
			previousPrivate.providers.radarr,
		);
		const savedPublic = await getPublicOptionsSnapshot();
		expect(savedPublic.providers.sonarr).toEqual({
			...previousPublic.providers.sonarr,
			isConfigured: true,
		});
		expect(savedPublic.providers.radarr).toEqual(
			previousPublic.providers.radarr,
		);
		expect(clearMovieSnapshotCacheMock).not.toHaveBeenCalled();
		expect(write).toHaveBeenCalledOnce();
		await expect(
			browser.storage.local.get(PROVIDER_CONNECTION_REVISION_CHANGE_KEY),
		).resolves.toEqual({
			[PROVIDER_CONNECTION_REVISION_CHANGE_KEY]: {
				provider: "sonarr",
				id: expect.any(String),
			},
		});
	});

	it("keeps a committed Arr save successful when warming fails", async () => {
		refreshMappingPipelineMock.mockRejectedValue(new Error(SONARR.apiKey));
		refreshProviderLibraryMock.mockRejectedValue(new Error(SONARR.apiKey));

		await expect(
			commitProviderConnection("sonarr", SONARR),
		).resolves.toBeUndefined();

		const savedOptions = await getExtensionOptionsSnapshot();
		expect(savedOptions.providers.sonarr).toMatchObject(SONARR);
		expect(clearSeriesSnapshotCacheMock).toHaveBeenCalledWith(SONARR);
		await expect(
			browser.storage.local.get(PROVIDER_CONNECTION_REVISION_CHANGE_KEY),
		).resolves.toEqual({
			[PROVIDER_CONNECTION_REVISION_CHANGE_KEY]: {
				provider: "sonarr",
				id: expect.any(String),
			},
		});
		expect(
			cleanupUnusedProviderHostPermissionMock,
		).toHaveBeenCalledExactlyOnceWith(undefined, savedOptions);
		expect(refreshProviderLibraryMock).toHaveBeenCalledExactlyOnceWith(
			"sonarr",
			savedOptions,
		);
		expect(warnMock.mock.calls).toEqual([
			["Connection workflow failed: sonarr:refreshMappings"],
			["Connection workflow failed: sonarr:refreshLibrary"],
		]);
	});

	it("clears and signals a disconnect without warming or refreshing mappings", async () => {
		await saveProviderConnectionSnapshot("radarr", RADARR);

		await commitProviderConnection("radarr", null);

		const savedOptions = await getExtensionOptionsSnapshot();
		expect(savedOptions.providers.radarr).toMatchObject({
			url: "",
			apiKey: "",
		});
		expect(clearMovieSnapshotCacheMock).toHaveBeenCalledExactlyOnceWith(null);
		expect(refreshProviderLibraryMock).not.toHaveBeenCalled();
		expect(refreshMappingPipelineMock).not.toHaveBeenCalled();
		await expect(
			browser.storage.local.get(PROVIDER_CONNECTION_REVISION_CHANGE_KEY),
		).resolves.toEqual({
			[PROVIDER_CONNECTION_REVISION_CHANGE_KEY]: {
				provider: "radarr",
				id: expect.any(String),
			},
		});
		expect(
			cleanupUnusedProviderHostPermissionMock,
		).toHaveBeenCalledExactlyOnceWith(RADARR.url, savedOptions);
	});

	it("commits concurrent identical rotations once and warms without refreshing mappings", async () => {
		await saveProviderConnectionSnapshot("sonarr", SONARR);
		const rotated = { ...SONARR, apiKey: "rotated-key" };

		await Promise.all([
			commitProviderConnection("sonarr", rotated),
			commitProviderConnection("sonarr", { ...rotated }),
		]);

		const savedOptions = await getExtensionOptionsSnapshot();
		expect(savedOptions.providers.sonarr).toMatchObject(rotated);
		expect(clearSeriesSnapshotCacheMock).toHaveBeenCalledExactlyOnceWith(
			rotated,
		);
		await expect(
			browser.storage.local.get(PROVIDER_CONNECTION_REVISION_CHANGE_KEY),
		).resolves.toEqual({
			[PROVIDER_CONNECTION_REVISION_CHANGE_KEY]: {
				provider: "sonarr",
				id: expect.any(String),
			},
		});
		expect(refreshProviderLibraryMock).toHaveBeenCalledExactlyOnceWith(
			"sonarr",
			savedOptions,
		);
		expect(refreshMappingPipelineMock).not.toHaveBeenCalled();
	});

	it.each([
		{
			name: "session",
			previous: {
				url: "https://seerr.example",
				auth: { mode: "apiKey" as const, apiKey: "old-key" },
			},
			saved: {
				url: "https://seerr.example",
				auth: { mode: "session" as const },
				account: { id: 7, displayName: "Friend" },
			},
			removesCookiePermission: false,
		},
		{
			name: "API key",
			previous: {
				url: "https://seerr.example",
				auth: { mode: "session" as const },
				account: { id: 7, displayName: "Friend" },
			},
			saved: {
				url: "https://seerr.example",
				auth: { mode: "apiKey" as const, apiKey: "new-key" },
			},
			removesCookiePermission: true,
		},
		{
			name: "disconnect",
			previous: {
				url: "https://seerr.example",
				auth: { mode: "session" as const },
				account: { id: 7, displayName: "Friend" },
			},
			saved: null,
			removesCookiePermission: true,
		},
	])("handles cookie permission for $name", async (testCase) => {
		await saveSeerrConnectionSnapshot(testCase.previous);

		await commitSeerrConnection(testCase.saved);

		expect(clearSeerrMediaCacheMock).toHaveBeenCalledExactlyOnceWith(
			testCase.saved,
		);
		await expect(
			browser.storage.local.get(PROVIDER_CONNECTION_REVISION_CHANGE_KEY),
		).resolves.toEqual({
			[PROVIDER_CONNECTION_REVISION_CHANGE_KEY]: {
				provider: "seerr",
				id: expect.any(String),
			},
		});
		expect(refreshMappingPipelineMock).not.toHaveBeenCalled();
		expect(removeSeerrCsrfCookiePermissionMock).toHaveBeenCalledTimes(
			testCase.removesCookiePermission ? 1 : 0,
		);
	});
});
