/** Focused tests for persistent shipped AniList metadata sync behavior. */
// src/anilist/metadata.store.test.ts

import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseAniListId, type AniListMetadata } from "@/anilist/types";
import { AniListMetadataStore } from "./metadata.store";

const idbMock = vi.hoisted(() => ({
	metadata: new Map<IDBValidKey, unknown>(),
	syncState: new Map<IDBValidKey, unknown>(),
	openDB: vi.fn(),
}));

vi.mock("idb", () => ({
	openDB: idbMock.openDB,
}));

const SYNC_STATE_KEY = "anilist-static-metadata";

const storeFor = (name: string): Map<IDBValidKey, unknown> => {
	if (name === "metadata") return idbMock.metadata;
	if (name === "sync-state") return idbMock.syncState;
	throw new Error(`Unknown object store ${name}`);
};

const createMockDb = () => ({
	get: async (storeName: string, key: IDBValidKey): Promise<unknown> =>
		storeFor(storeName).get(key),
	close: vi.fn(),
	transaction: vi.fn(() => ({
		objectStore: (storeName: string) => ({
			get: async (key: IDBValidKey) => storeFor(storeName).get(key),
			clear: async (): Promise<void> => {
				storeFor(storeName).clear();
			},
			put: async (value: unknown, key: IDBValidKey): Promise<void> => {
				storeFor(storeName).set(key, value);
			},
		}),
		done: Promise.resolve(),
	})),
	objectStoreNames: {
		contains: () => true,
	},
	createObjectStore: vi.fn(),
});

const response = (payload: unknown): Response =>
	({
		ok: true,
		status: 200,
		json: async () => payload,
	}) as Response;

const metadataEntry = (id: number, romaji: string): AniListMetadata => ({
	id: parseAniListId(id),
	titles: { romaji },
	seasonYear: null,
	format: null,
	coverImage: null,
});

describe("AniListMetadataStore", () => {
	beforeEach(() => {
		idbMock.metadata.clear();
		idbMock.syncState.clear();
		idbMock.openDB.mockReset();
		idbMock.openDB.mockResolvedValue(createMockDb());
	});

	it("reads a current index in one batch, preserving duplicates and missing IDs", async () => {
		const db = createMockDb();
		idbMock.openDB.mockResolvedValue(db);
		const first = metadataEntry(1, "First");
		const second = metadataEntry(2, "Second");
		const missing = parseAniListId(3);
		idbMock.metadata.set(first.id, first);
		idbMock.metadata.set(second.id, second);
		idbMock.syncState.set(SYNC_STATE_KEY, { generatedAt: 10 });
		const fetchImpl = vi.fn<typeof fetch>(async () =>
			response({
				generatedAt: 10,
				chunks: [{ file: "anilist-static-metadata.part-1.json", count: 1 }],
			}),
		);
		const store = new AniListMetadataStore({ fetch: fetchImpl });

		const ids = [second.id, missing, first.id, second.id, missing];
		await expect(store.getMetadata(ids)).resolves.toEqual({
			metadata: [second, first, second],
			missingIds: [missing, missing],
		});

		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(db.transaction).toHaveBeenCalledExactlyOnceWith(
			"metadata",
			"readonly",
		);
	});

	it("shares a cold open and retries after a transient failure", async () => {
		const entry = metadataEntry(1, "First");
		const store = new AniListMetadataStore({
			fetch: async () => response({ generatedAt: 20, entries: [entry] }),
		});
		idbMock.openDB.mockRejectedValueOnce(new Error("Database unavailable"));
		const read = () => store.getMetadata([entry.id]);
		await expect(Promise.all([read(), read()])).rejects.toThrow(
			"Database unavailable",
		);
		await expect(read()).resolves.toEqual({ metadata: [entry] });
		expect(idbMock.openDB).toHaveBeenCalledTimes(2);
	});

	it("replaces old rows before storing changed generatedAt entries", async () => {
		const oldId = parseAniListId(1);
		const newId = parseAniListId(2);
		idbMock.metadata.set(oldId, metadataEntry(oldId, "Old"));
		idbMock.syncState.set(SYNC_STATE_KEY, { generatedAt: 10 });
		const fetchImpl = vi.fn<typeof fetch>(async (input) => {
			const url = String(input);
			if (url.includes("part-1")) {
				return response({
					generatedAt: 20,
					entries: [metadataEntry(newId, "New")],
				});
			}

			return response({
				generatedAt: 20,
				chunks: [{ file: "anilist-static-metadata.part-1.json", count: 1 }],
			});
		});
		const store = new AniListMetadataStore({ fetch: fetchImpl });

		const result = await store.getMetadata([oldId, newId]);

		expect(result).toEqual({
			metadata: [metadataEntry(newId, "New")],
			missingIds: [oldId],
		});
		expect(idbMock.syncState.get(SYNC_STATE_KEY)).toEqual({ generatedAt: 20 });
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it("rejects a broken cold import but can use a previous complete index", async () => {
		const fetchImpl = vi.fn<typeof fetch>(async (input) => {
			const url = String(input);
			if (url.includes("part-1")) {
				return response({
					generatedAt: 40,
					entries: [{ id: 0, titles: { romaji: "Bad" } }],
				});
			}

			return response({
				generatedAt: 40,
				chunks: [{ file: "anilist-static-metadata.part-1.json", count: 1 }],
			});
		});
		const store = new AniListMetadataStore({ fetch: fetchImpl });

		const entry = metadataEntry(1, "Prior");
		await expect(store.getMetadata([entry.id])).rejects.toThrow(
			"AniList metadata bundle parse dropped 1 entries",
		);
		idbMock.metadata.set(entry.id, entry);
		idbMock.syncState.set(SYNC_STATE_KEY, { generatedAt: 10 });
		await expect(store.getMetadata([entry.id])).resolves.toEqual({
			metadata: [entry],
		});
	});
});
