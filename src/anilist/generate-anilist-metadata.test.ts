import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const manifestName = "anilist-static-metadata.json";
const chunkName = (index: number) =>
	`anilist-static-metadata.part-${index}.json`;

// Preload fake sources in the CLI process, with enough batches to reach the old checkpoint.
const preload = `
  globalThis.setTimeout = (callback) => queueMicrotask(callback);
  globalThis.fetch = async (url, options) => {
    if (url.includes('PlexAniBridge-Mappings')) {
      return Response.json(Array.from({ length: 2001 }, (_, i) => ({ anilist_id: i + 1 })));
    }
    if (url.includes('Anime-IDs')) return Response.json([]);
    if (url !== 'https://graphql.anilist.co') throw new Error('Unexpected URL: ' + url);
    const { ids } = JSON.parse(options.body).variables;
    const row = {
      id: ids[0], title: { english: '新しい', romaji: null, native: null },
      seasonYear: 2024, format: 'TV', coverImage: null,
    };
    if (ids.includes(2001)) {
      switch (process.env.FIXTURE_FAILURE) {
        case 'http': return new Response(null, { status: 503 });
        case 'graphql': return Response.json({ errors: [{ message: 'Failed' }], data: { Page: { media: [row] } } });
        case 'envelope': return Response.json({ data: { Page: { media: null } } });
        case 'row': return Response.json({ data: { Page: { media: [{ ...row, title: 42 }] } } });
      }
    }
    return Response.json({ data: { Page: { media: ids.includes(1) || ids.includes(2001) ? [row] : [] } } });
  };
`;

it("preserves every release file on a late batch failure, then publishes a complete recovery", () => {
	const directory = mkdtempSync(path.join(tmpdir(), "anilist-generator-"));
	try {
		const output = path.join(directory, "public");
		const script = path.join(
			directory,
			"scripts",
			"generate-anilist-metadata.mjs",
		);
		mkdirSync(path.join(directory, "scripts"));
		mkdirSync(output);
		copyFileSync(
			new URL("../../scripts/generate-anilist-metadata.mjs", import.meta.url),
			script,
		);

		const stale = (id: number) => ({
			id,
			titles: { english: "Old" },
			seasonYear: null,
			format: null,
			coverImage: null,
			updatedAt: 1,
		});
		const retained = stale(2);
		const chunks = [[stale(1), retained], [stale(3000)]];
		const write = (file: string, data: unknown) =>
			writeFileSync(path.join(output, file), JSON.stringify(data, null, 2));
		write(manifestName, {
			generatedAt: 1,
			chunks: chunks.map((entries, i) => ({
				file: chunkName(i + 1),
				count: entries.length,
			})),
		});
		for (const [i, entries] of chunks.entries())
			write(chunkName(i + 1), { generatedAt: 1, entries });
		const snapshot = () =>
			readdirSync(output).map((file) => [
				file,
				readFileSync(path.join(output, file)),
			]);
		const previous = snapshot();
		const run = (failure: string) =>
			spawnSync(
				process.execPath,
				[
					"--import",
					`data:text/javascript,${encodeURIComponent(preload)}`,
					script,
				],
				{
					cwd: directory,
					encoding: "utf8",
					timeout: 5000,
					env: { FIXTURE_FAILURE: failure },
				},
			);

		for (const [failure, message] of [
			["http", "AniList request failed (503)"],
			["graphql", "AniList returned GraphQL errors"],
			["envelope", "AniList returned malformed batch data"],
			["row", "AniList returned malformed batch data"],
		] as const) {
			const result = run(failure);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain(`Batch 41 failed: ${message}`);
			expect(snapshot()).toEqual(previous);
		}

		const result = run("");
		expect(result.status, result.stderr).toBe(0);
		const read = (file: string) =>
			JSON.parse(readFileSync(path.join(output, file), "utf8"));
		const manifest = read(manifestName);
		expect(manifest.generatedAt).toBeGreaterThan(1);
		expect(manifest.chunks).toEqual([{ file: chunkName(1), count: 3 }]);
		expect(readdirSync(output).toSorted()).toEqual(
			[chunkName(1), manifestName].toSorted(),
		);
		expect(read(chunkName(1))).toEqual({
			generatedAt: manifest.generatedAt,
			entries: [
				expect.objectContaining({
					id: 1,
					titles: expect.objectContaining({ english: "新しい" }),
				}),
				retained,
				expect.objectContaining({
					id: 2001,
					titles: expect.objectContaining({ english: "新しい" }),
				}),
			],
		});
	} finally {
		rmSync(directory, { force: true, recursive: true });
	}
});
