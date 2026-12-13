import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearAllTtlCaches,
	createTtlCache,
	type CacheEntry,
} from "./ttl-cache";

const idbMock = vi.hoisted(() => {
	const entries = new Map<string, unknown>();
	const get = vi.fn(async (_storeName: string, key: string) =>
		entries.get(key),
	);
	const remove = vi.fn(async (_storeName: string, key: string) => {
		entries.delete(key);
	});
	const db = {
		get,
		put: vi.fn(),
		delete: remove,
		objectStoreNames: { contains: () => true },
		close: vi.fn(),
	};

	return {
		db,
		entries,
		get,
		remove,
		openDB: vi.fn(async () => db),
		deleteDB: vi.fn(),
	};
});

vi.mock("idb", () => ({
	openDB: idbMock.openDB,
	deleteDB: idbMock.deleteDB,
}));

const now = new Date("2026-07-14T12:00:00Z");
const cache = createTtlCache<string>("test");

beforeEach(async () => {
	idbMock.deleteDB.mockReset();
	await clearAllTtlCaches().catch(() => {});
	idbMock.entries.clear();
	vi.clearAllMocks();
});

describe("TtlCache.read", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(now);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("returns null for expired entries without deleting them", async () => {
		const entry: CacheEntry<string> = {
			value: "expired",
			staleAt: now.getTime() - 2,
			expiresAt: now.getTime(),
		};
		idbMock.entries.set("test:key", entry);

		await expect(cache.read("key")).resolves.toBeNull();

		expect(idbMock.get).toHaveBeenCalledWith("ttl-cache-store", "test:key");
		expect(idbMock.remove).not.toHaveBeenCalled();
		expect(idbMock.entries.get("test:key")).toBe(entry);
	});

	it("returns valid entries unchanged", async () => {
		const entry: CacheEntry<string> = {
			value: "valid",
			staleAt: now.getTime() - 1,
			expiresAt: now.getTime() + 1,
			meta: { source: "test" },
		};
		idbMock.entries.set("test:key", entry);

		await expect(cache.read("key")).resolves.toEqual({
			value: "valid",
			stale: true,
			staleAt: entry.staleAt,
			expiresAt: entry.expiresAt,
			meta: entry.meta,
		});

		expect(idbMock.remove).not.toHaveBeenCalled();
	});
});

describe("TTL cache opening and reset", () => {
	it("reopens after a transient failure and reuses the successful connection", async () => {
		const error = new Error("open failed");
		idbMock.openDB.mockRejectedValueOnce(error);

		await expect(cache.read("key")).rejects.toBe(error);
		await expect(cache.read("key")).resolves.toBeNull();
		await expect(cache.read("key")).resolves.toBeNull();
		expect(idbMock.openDB).toHaveBeenCalledTimes(2);
	});

	it.each(["VersionError", "missing store"])(
		"can reopen normally after %s recovery fails",
		async (reason) => {
			if (reason === "VersionError") {
				idbMock.openDB.mockRejectedValueOnce(
					new DOMException("old version", reason),
				);
			} else {
				idbMock.openDB.mockResolvedValueOnce({
					...idbMock.db,
					objectStoreNames: { contains: () => false },
				});
			}
			const error = new Error("reopen failed");
			idbMock.openDB.mockRejectedValueOnce(error);

			await expect(cache.read("key")).rejects.toBe(error);
			expect(idbMock.deleteDB).toHaveBeenCalledOnce();
			if (reason === "missing store")
				expect(idbMock.db.close).toHaveBeenCalledOnce();
			await expect(cache.read("key")).resolves.toBeNull();
			expect(idbMock.openDB).toHaveBeenCalledTimes(3);
		},
	);

	it.each([false, true])(
		"attempts deletion after a pending open fails (deletion fails: %s)",
		async (deletionFails) => {
			const openError = new Error("open failed");
			const deleteError = new Error("delete failed");
			const opening = Promise.withResolvers<typeof idbMock.db>();
			idbMock.openDB.mockReturnValueOnce(opening.promise);
			if (deletionFails) idbMock.deleteDB.mockRejectedValueOnce(deleteError);

			const read = cache.read("key");
			const clear = clearAllTtlCaches();
			opening.reject(openError);

			await Promise.all([
				expect(read).rejects.toBe(openError),
				deletionFails
					? expect(clear).rejects.toBe(deleteError)
					: expect(clear).resolves.toBeUndefined(),
			]);
			expect(idbMock.deleteDB).toHaveBeenCalledOnce();
		},
	);

	it("does not write through a connection that opened across a reset", async () => {
		const opening = Promise.withResolvers<typeof idbMock.db>();
		idbMock.openDB.mockReturnValueOnce(opening.promise);

		const write = cache.write("key", "old", { staleMs: 1000 });
		const clear = clearAllTtlCaches();
		opening.resolve(idbMock.db);
		await Promise.all([write, clear]);

		expect(idbMock.db.put).not.toHaveBeenCalled();
		expect(idbMock.db.close).toHaveBeenCalledOnce();
		await cache.write("key", "fresh", { staleMs: 1000 });
		expect(idbMock.db.put).toHaveBeenCalledOnce();
		expect(idbMock.openDB).toHaveBeenCalledTimes(2);
	});
});
