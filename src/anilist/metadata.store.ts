/** Shipped AniList metadata bundle import and lookup store. */

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { browser } from "wxt/browser";
import { parseMetadataBundle } from "@/anilist/client";
import type {
	AniListId,
	AniListMetadata,
	AniListMetadataBundle,
	AniListMetadataChunkRef,
} from "@/anilist/types";
import { logError, normalizeError } from "@/shared/errors/error-utils";

const BAKED_METADATA_DB_NAME = "a2a-anilist-baked-metadata-db";
const BAKED_METADATA_DB_VERSION = 1;
const METADATA_STORE_NAME = "metadata";
const SYNC_STATE_STORE_NAME = "sync-state";
const SYNC_STATE_KEY = "anilist-static-metadata";
const MANIFEST_FILE = "anilist-static-metadata.json";

interface BakedMetadataDbSchema extends DBSchema {
	[METADATA_STORE_NAME]: {
		key: AniListId;
		value: AniListMetadata;
	};
	[SYNC_STATE_STORE_NAME]: {
		key: typeof SYNC_STATE_KEY;
		value: { generatedAt: number };
	};
}

type MetadataDb = IDBPDatabase<BakedMetadataDbSchema>;

export class AniListMetadataStore {
	private readonly fetchImpl: typeof fetch;
	private ready: Promise<MetadataDb> | null = null;

	constructor(options: { fetch?: typeof fetch } = {}) {
		this.fetchImpl = options.fetch ?? ((...args) => fetch(...args));
	}

	public async getMetadata(
		ids: AniListId[],
	): Promise<{ metadata: AniListMetadata[]; missingIds?: AniListId[] }> {
		if (ids.length === 0) return { metadata: [] };
		this.ready ??= this.initialize().catch((error: unknown) => {
			this.ready = null;
			throw error;
		});
		const db = await this.ready;
		const tx = db.transaction(METADATA_STORE_NAME, "readonly");
		const store = tx.objectStore(METADATA_STORE_NAME);
		const [entries] = await Promise.all([
			Promise.all(ids.map((id) => store.get(id))),
			tx.done,
		]);

		const metadata: AniListMetadata[] = [];
		const missingIds: AniListId[] = [];
		for (const [index, id] of ids.entries()) {
			const entry = entries[index];
			if (entry) metadata.push(entry);
			else missingIds.push(id);
		}

		return {
			metadata,
			...(missingIds.length > 0 ? { missingIds } : {}),
		};
	}

	private async initialize(): Promise<MetadataDb> {
		const db = await openDB<BakedMetadataDbSchema>(
			BAKED_METADATA_DB_NAME,
			BAKED_METADATA_DB_VERSION,
			{
				upgrade(db) {
					if (!db.objectStoreNames.contains(METADATA_STORE_NAME)) {
						db.createObjectStore(METADATA_STORE_NAME);
					}
					if (!db.objectStoreNames.contains(SYNC_STATE_STORE_NAME)) {
						db.createObjectStore(SYNC_STATE_STORE_NAME);
					}
				},
				terminated: () => {
					this.ready = null;
				},
			},
		);

		let previous: number | undefined;
		try {
			const state = await db.get(SYNC_STATE_STORE_NAME, SYNC_STATE_KEY);
			previous = state?.generatedAt;
			const manifest = parseMetadataBundle(await this.fetchFile(MANIFEST_FILE));
			if (!manifest) throw new Error("Invalid AniList metadata manifest.");
			if (previous !== manifest.generatedAt) {
				const entries = await this.loadBundleEntries(manifest);
				await this.replaceEntries(db, manifest.generatedAt, entries);
			}
		} catch (error) {
			// The marker and rows commit together. Only a complete prior index is usable.
			if (!Number.isFinite(previous)) {
				db.close();
				throw error;
			}
			logError(normalizeError(error), "AniListMetadataStore:initialize");
		}
		return db;
	}

	private async fetchFile(file: string): Promise<unknown> {
		const getRuntimeUrl = browser.runtime.getURL as (path: string) => string;
		const response = await this.fetchImpl(getRuntimeUrl(`/${file}`));
		if (!response.ok) {
			throw new Error(`Failed to load ${file} (${response.status})`);
		}
		return response.json();
	}

	private async loadBundleEntries(
		manifest: AniListMetadataBundle,
	): Promise<AniListMetadata[]> {
		if (manifest.entries?.length) return manifest.entries;
		if (!manifest.chunks?.length) {
			throw new Error("AniList metadata manifest has no entries or chunks.");
		}

		const chunks = await Promise.all(
			manifest.chunks.map((chunk) =>
				this.fetchBakedChunk(chunk, manifest.generatedAt),
			),
		);
		return chunks.flat();
	}

	private async fetchBakedChunk(
		chunk: AniListMetadataChunkRef,
		generatedAt: number,
	): Promise<AniListMetadata[]> {
		const parsed = parseMetadataBundle(
			await this.fetchFile(chunk.file),
			generatedAt,
		);
		if (!parsed?.entries) {
			throw new Error(`Failed to parse baked chunk ${chunk.file}`);
		}
		if (parsed.entries.length !== chunk.count) {
			throw new Error(
				`Baked chunk ${chunk.file} expected ${chunk.count} entries, parsed ${parsed.entries.length}`,
			);
		}
		return parsed.entries;
	}

	private async replaceEntries(
		db: MetadataDb,
		generatedAt: number,
		entries: AniListMetadata[],
	): Promise<void> {
		const tx = db.transaction(
			[METADATA_STORE_NAME, SYNC_STATE_STORE_NAME],
			"readwrite",
		);
		const metadataStore = tx.objectStore(METADATA_STORE_NAME);
		try {
			await metadataStore.clear();
			for (const entry of entries) {
				await metadataStore.put(entry, entry.id);
			}
			await tx
				.objectStore(SYNC_STATE_STORE_NAME)
				.put({ generatedAt }, SYNC_STATE_KEY);
		} catch (error) {
			// Synchronous errors do not automatically abort a transaction.
			try {
				tx.abort();
			} catch {
				// The database already aborted it.
			}
			await tx.done.catch(() => {});
			throw error;
		}
		await tx.done;
	}
}
