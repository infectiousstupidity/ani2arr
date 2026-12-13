/** Settings persistence and public/private snapshot helpers owned by settings. */

import { storage } from "wxt/utils/storage";
import * as v from "valibot";
import { createStorageReadCache } from "@/shared/storage-read-cache";
import {
	normalizeSonarrDefaults,
	stripSonarrFormStateForDefaults,
} from "@/providers/sonarr/form-state";
import {
	normalizeRadarrDefaults,
	stripRadarrFormStateForDefaults,
} from "@/providers/radarr/form-state";
import type { SeerrConnection } from "@/providers/seerr/types";
import {
	sameProviderCredentials,
	sameSeerrConnection,
} from "@/providers/settings/provider-connection.validation";
import type { Provider, ProviderCredentials } from "@/providers/types";
import { resetHiddenAnime } from "./hidden-anime";
import { normalizeProviderConnectionInput } from "./provider-config";
import {
	getSeerrConnection,
	normalizeSeerrConnectionInput,
	toSeerrConnection,
} from "./seerr-config";
import {
	LegacyProviderCredentialsSchema,
	PrivateConnectionsSchema,
	PublicOptionsSchema,
	PublicOptionsUpdateSchema,
	type PublicOptionsUpdate,
	StoredPrivateConnectionsSchema,
	createDefaultPrivateConnections,
	createDefaultProviderConnection,
	createDefaultPublicOptions,
	migrateLegacySeerrConnection,
} from "./schema";
import type {
	ExtensionOptions,
	PrivateConnections,
	PublicOptions,
} from "./types";

const PUBLIC_OPTIONS_STORAGE_KEY = "local:publicOptions";
const PRIVATE_CONNECTIONS_STORAGE_KEY = "local:privateConnections";

// LEGACY: Remove after upgrades from per-provider secret records are unsupported.
const LEGACY_CONNECTION_STORAGE_KEYS = [
	"local:sonarrSecrets",
	"local:radarrSecrets",
	"local:seerrSecrets",
] as const;

export const PUBLIC_OPTIONS_CHANGE_KEY = PUBLIC_OPTIONS_STORAGE_KEY.replace(
	/^local:/,
	"",
);

function hasConfiguredCredentials(credentials: ProviderCredentials): boolean {
	return Boolean(credentials.url.trim() && credentials.apiKey.trim());
}

function combineExtensionOptions(
	publicSettings: PublicOptions,
	privateConnections: PrivateConnections,
): ExtensionOptions {
	return {
		providers: {
			sonarr: {
				...privateConnections.sonarr,
				defaults: publicSettings.providers.sonarr.defaults,
			},
			radarr: {
				...privateConnections.radarr,
				defaults: publicSettings.providers.radarr.defaults,
			},
		},
		seerr: privateConnections.seerr,
		ui: publicSettings.ui,
		debugLogging: publicSettings.debugLogging,
	};
}

function withConnectionStatus(
	options: PublicOptions,
	connections: PrivateConnections,
): PublicOptions {
	const seerrConnection = getSeerrConnection(
		combineExtensionOptions(options, connections),
	);

	return {
		...options,
		providers: {
			sonarr: {
				...options.providers.sonarr,
				isConfigured: hasConfiguredCredentials(connections.sonarr),
			},
			radarr: {
				...options.providers.radarr,
				isConfigured: hasConfiguredCredentials(connections.radarr),
			},
		},
		seerr: {
			isConfigured: seerrConnection !== null,
			authMode: seerrConnection?.auth.mode ?? null,
		},
	};
}

const publicOptions = storage.defineItem<PublicOptions>(
	PUBLIC_OPTIONS_STORAGE_KEY,
	{
		fallback: createDefaultPublicOptions(),
		version: 1,
	},
);

const privateConnectionsStorage = storage.defineItem<PrivateConnections>(
	PRIVATE_CONNECTIONS_STORAGE_KEY,
	{
		fallback: createDefaultPrivateConnections(),
		version: 1,
	},
);

// Background reads settings several times per status RPC; decode once per change.
// Callers must not mutate the returned snapshot.
const extensionOptionsCache = createStorageReadCache<ExtensionOptions>({
	keys: {
		local: [
			PUBLIC_OPTIONS_STORAGE_KEY.replace(/^local:/, ""),
			PRIVATE_CONNECTIONS_STORAGE_KEY.replace(/^local:/, ""),
		],
	},
	load: async () => {
		const [storedPublicOptions, storedPrivateConnections] = await Promise.all([
			publicOptions.getValue(),
			privateConnectionsStorage.getValue(),
		]);
		return combineExtensionOptions(
			parsePublicOptions(storedPublicOptions),
			parsePrivateConnections(storedPrivateConnections),
		);
	},
});

function parsePublicOptions(raw: unknown): PublicOptions {
	return v.parse(PublicOptionsSchema, raw);
}

function parsePrivateConnections(raw: unknown): PrivateConnections {
	return v.parse(StoredPrivateConnectionsSchema, raw);
}

function preparePublicOptionsForStorage(options: PublicOptions): PublicOptions {
	return {
		...options,
		providers: {
			sonarr: {
				...options.providers.sonarr,
				defaults: stripSonarrFormStateForDefaults(
					options.providers.sonarr.defaults,
				),
			},
			radarr: {
				...options.providers.radarr,
				defaults: stripRadarrFormStateForDefaults(
					options.providers.radarr.defaults,
				),
			},
		},
	};
}

async function writePublicOptions(options: PublicOptions): Promise<void> {
	extensionOptionsCache.clear();
	await publicOptions.setValue(preparePublicOptionsForStorage(options));
	extensionOptionsCache.clear();
}

function hasMatchingConnectionStatus(
	left: PublicOptions,
	right: PublicOptions,
): boolean {
	return (
		left.providers.sonarr.isConfigured ===
			right.providers.sonarr.isConfigured &&
		left.providers.radarr.isConfigured ===
			right.providers.radarr.isConfigured &&
		left.seerr.isConfigured === right.seerr.isConfigured &&
		left.seerr.authMode === right.seerr.authMode
	);
}

async function syncPublicConnectionStatus(
	connections: PrivateConnections,
): Promise<void> {
	const current = parsePublicOptions(await publicOptions.getValue());
	const projected = withConnectionStatus(current, connections);
	if (!hasMatchingConnectionStatus(current, projected)) {
		await writePublicOptions(projected);
	}
}

async function writeConnectionState(
	connections: PrivateConnections,
	signal?: { key: `local:${string}`; value: unknown },
): Promise<void> {
	const current = await getPublicOptionsSnapshot();
	const projected = withConnectionStatus(current, connections);
	// Credentials, their public projection and the connection event must become
	// visible together. WXT batches these local items into one storage write.
	extensionOptionsCache.clear();
	await storage.setItems([
		{ item: privateConnectionsStorage, value: connections },
		...(hasMatchingConnectionStatus(current, projected)
			? []
			: [
					{
						item: publicOptions,
						value: preparePublicOptionsForStorage(projected),
					},
				]),
		...(signal ? [signal] : []),
	]);
	extensionOptionsCache.clear();
}

let connectionWrites: Promise<void> = Promise.resolve();

function enqueueConnectionWrite<T>(write: () => Promise<T>): Promise<T> {
	const next = connectionWrites.catch(() => {}).then(write);

	connectionWrites = next.then(
		() => {},
		() => {},
	);

	return next;
}

type CommitConnectionChange<T> = (
	previous: T,
	next: T,
	persist: (signal: {
		key: `local:${string}`;
		value: unknown;
	}) => Promise<void>,
) => Promise<void>;

async function updateConnection<K extends keyof PrivateConnections>(
	provider: K,
	connection: PrivateConnections[K],
	sameConnection: (
		left: PrivateConnections[K],
		right: PrivateConnections[K],
	) => boolean,
	workflow: {
		commitChange: CommitConnectionChange<PrivateConnections[K]> | undefined;
		isCurrent: (() => boolean) | undefined;
	},
): Promise<void> {
	const { commitChange, isCurrent } = workflow;
	await enqueueConnectionWrite(async () => {
		const current = parsePrivateConnections(
			await privateConnectionsStorage.getValue(),
		);
		if (isCurrent && !isCurrent()) {
			throw new Error("Connection save interrupted by extension reset.");
		}
		const previous = current[provider];
		const connections = { ...current, [provider]: connection };
		if (!sameConnection(previous, connection) && commitChange) {
			await commitChange(previous, connection, (signal) =>
				writeConnectionState(connections, signal),
			);
		} else if (JSON.stringify(previous) === JSON.stringify(connection)) {
			await syncPublicConnectionStatus(current);
		} else {
			// Seerr profile metadata can change without changing the account.
			await writeConnectionState(connections);
		}
	});
}

function chooseMigratedProviderConnection(
	newValue: unknown,
	legacyValue: unknown,
): ProviderCredentials {
	const next = v.parse(LegacyProviderCredentialsSchema, newValue);
	if (next.url && next.apiKey) return next;
	return v.parse(LegacyProviderCredentialsSchema, legacyValue);
}

function getConfiguredSeerrConnection(value: unknown): SeerrConnection | null {
	try {
		const normalized = normalizeSeerrConnectionInput(
			migrateLegacySeerrConnection(value),
		);
		return normalized ? toSeerrConnection(normalized) : null;
	} catch {
		return null;
	}
}

function chooseMigratedSeerrConnection(
	newValue: unknown,
	legacyValue: unknown,
): SeerrConnection {
	return (
		getConfiguredSeerrConnection(newValue) ??
		getConfiguredSeerrConnection(legacyValue) ??
		createDefaultPrivateConnections().seerr
	);
}

async function removeLegacyConnectionStorage(): Promise<void> {
	const [values, metas] = await Promise.all([
		storage.getItems([...LEGACY_CONNECTION_STORAGE_KEYS]),
		storage.getMetas([...LEGACY_CONNECTION_STORAGE_KEYS]),
	]);
	const keysToRemove = LEGACY_CONNECTION_STORAGE_KEYS.flatMap((key, index) => {
		const hasValue = values[index]?.value != null;
		const meta = metas[index]?.meta;
		const hasMeta = meta && Object.keys(meta).length > 0;
		return hasValue || hasMeta ? [{ key, options: { removeMeta: true } }] : [];
	});
	if (keysToRemove.length > 0) {
		await storage.removeItems(keysToRemove);
	}
}

export async function initializeSettingsStorage(): Promise<void> {
	await enqueueConnectionWrite(async () => {
		const [storedConnections, legacySonarr, legacyRadarr, legacySeerr] =
			await Promise.all([
				storage.getItem<unknown>(PRIVATE_CONNECTIONS_STORAGE_KEY),
				...LEGACY_CONNECTION_STORAGE_KEYS.map((key) =>
					storage.getItem<unknown>(key),
				),
			]);
		const current = parsePrivateConnections(storedConnections);
		const migrated: PrivateConnections = {
			sonarr: chooseMigratedProviderConnection(current.sonarr, legacySonarr),
			radarr: chooseMigratedProviderConnection(current.radarr, legacyRadarr),
			seerr: chooseMigratedSeerrConnection(current.seerr, legacySeerr),
		};
		const hasCompleteStoredRecord = v.safeParse(
			PrivateConnectionsSchema,
			storedConnections,
		).success;
		const migrationChangedConnections =
			migrated.sonarr.url !== current.sonarr.url ||
			migrated.sonarr.apiKey !== current.sonarr.apiKey ||
			migrated.radarr.url !== current.radarr.url ||
			migrated.radarr.apiKey !== current.radarr.apiKey ||
			JSON.stringify(migrated.seerr) !== JSON.stringify(current.seerr);

		await (!hasCompleteStoredRecord || migrationChangedConnections
			? writeConnectionState(migrated)
			: syncPublicConnectionStatus(migrated));
	});

	await removeLegacyConnectionStorage();
}

export function getExtensionOptionsSnapshot(): Promise<ExtensionOptions> {
	return extensionOptionsCache.read();
}

export async function updatePublicOptions(
	input: PublicOptionsUpdate,
): Promise<void> {
	const update = v.parse(PublicOptionsUpdateSchema, input);
	await enqueueConnectionWrite(async () => {
		const [options, storedConnections] = await Promise.all([
			getPublicOptionsSnapshot(),
			privateConnectionsStorage.getValue(),
		]);
		const connections = parsePrivateConnections(storedConnections);

		const { providers, ui } = options;
		switch (update.type) {
			case "sonarrDefaults": {
				options.providers = {
					...providers,
					sonarr: {
						...providers.sonarr,
						defaults: normalizeSonarrDefaults(update.defaults),
					},
				};
				break;
			}
			case "radarrDefaults": {
				options.providers = {
					...providers,
					radarr: {
						...providers.radarr,
						defaults: normalizeRadarrDefaults(update.defaults),
					},
				};
				break;
			}
			case "titleLanguage": {
				options.ui = { ...ui, preferredAniListTitleLanguage: update.value };
				break;
			}
			case "browseCardPrimaryStatus": {
				options.ui = {
					...ui,
					browseCards: { ...ui.browseCards, primaryStatus: update.value },
				};
				break;
			}
			case "browseCard": {
				const { provider, patch } = update;
				options.ui = {
					...ui,
					browseCards: {
						...ui.browseCards,
						[provider]: { ...ui.browseCards[provider], ...patch },
					},
				};
				break;
			}
			case "animePage": {
				options.ui = {
					...ui,
					animePages: {
						...ui.animePages,
						[update.provider]: { enabled: update.enabled },
					},
				};
				break;
			}
			case "debugLogging": {
				options.debugLogging = update.value;
				break;
			}
		}

		await writePublicOptions(withConnectionStatus(options, connections));
	});
}

export async function saveProviderConnectionSnapshot(
	provider: Provider,
	credentials: ProviderCredentials | null,
	commitChange?: CommitConnectionChange<ProviderCredentials>,
	isCurrent?: () => boolean,
): Promise<ExtensionOptions> {
	const normalized = credentials
		? normalizeProviderConnectionInput(credentials, provider)
		: null;
	const connection = normalized
		? { url: normalized.url, apiKey: normalized.apiKey }
		: createDefaultProviderConnection();
	await updateConnection(provider, connection, sameProviderCredentials, {
		commitChange,
		isCurrent,
	});
	return getExtensionOptionsSnapshot();
}

export async function saveSeerrConnectionSnapshot(
	connection: SeerrConnection | null,
	commitChange?: CommitConnectionChange<SeerrConnection>,
	isCurrent?: () => boolean,
): Promise<ExtensionOptions> {
	const normalized = connection
		? normalizeSeerrConnectionInput(connection)
		: null;
	const storedConnection = normalized
		? toSeerrConnection(normalized)
		: createDefaultPrivateConnections().seerr;
	await updateConnection("seerr", storedConnection, sameSeerrConnection, {
		commitChange,
		isCurrent,
	});
	return getExtensionOptionsSnapshot();
}

export function resetAllSettingsSnapshot(): Promise<ExtensionOptions> {
	return enqueueConnectionWrite(async () => {
		const previous = await getExtensionOptionsSnapshot();
		await writePublicOptions(createDefaultPublicOptions());
		await writeConnectionState(createDefaultPrivateConnections());
		await resetHiddenAnime();
		await removeLegacyConnectionStorage();
		return previous;
	});
}

export async function getPublicOptionsSnapshot(): Promise<PublicOptions> {
	return parsePublicOptions(await publicOptions.getValue());
}

export function watchExtensionOptionsSnapshot(
	callback: (snapshot: ExtensionOptions) => void | Promise<void>,
): () => void {
	const refresh = () => {
		// This listener can run before the cache's own change listener.
		extensionOptionsCache.clear();
		void getExtensionOptionsSnapshot().then(callback);
	};
	const unsubscribes = [
		publicOptions.watch(refresh),
		privateConnectionsStorage.watch(refresh),
	];
	return () => {
		for (const unsubscribe of unsubscribes) unsubscribe();
	};
}

export function watchPublicOptionsSnapshot(
	callback: (snapshot: PublicOptions) => void | Promise<void>,
): () => void {
	return publicOptions.watch(() => {
		void getPublicOptionsSnapshot().then(callback);
	});
}
