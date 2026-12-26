import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { SignJWT } from "jose";
import { screenshotHash } from "./release-listings.mjs";

// https://mozilla.github.io/addons-server/topics/api/auth.html
async function request(url, method = "GET", data) {
	const { FIREFOX_JWT_ISSUER: issuer, FIREFOX_JWT_SECRET: secret } =
		process.env;
	assert.ok(issuer && secret, "Missing Mozilla API credentials");
	const token = await new SignJWT()
		.setProtectedHeader({ alg: "HS256" })
		.setIssuer(issuer)
		.setJti(randomUUID())
		.setIssuedAt()
		.setExpirationTime("60s")
		.sign(new TextEncoder().encode(secret));
	const headers = { Authorization: `JWT ${token}` };
	const json = data && !(data instanceof FormData);
	if (json) headers["Content-Type"] = "application/json";
	const response = await fetch(url, {
		method,
		headers,
		body: json ? JSON.stringify(data) : data,
		redirect: "error",
		signal: AbortSignal.timeout(30_000),
	});
	assert.ok(response.ok, `AMO ${method} ${url}: HTTP ${response.status}`);
	if (method === "GET" || method === "POST") return response.json();
}

async function remoteHash(preview) {
	const url = new URL(preview.image_url);
	assert.equal(url.origin, "https://addons.mozilla.org");
	assert.ok(url.pathname.startsWith("/user-media/previews/full/"));
	// Never send credentials to a media URL returned by the API.
	const response = await fetch(url, {
		redirect: "error",
		signal: AbortSignal.timeout(30_000),
	});
	assert.ok(response.ok, `AMO preview ${preview.id}: HTTP ${response.status}`);
	return screenshotHash(Buffer.from(await response.arrayBuffer()));
}

async function upload(amo, preview, position) {
	assert.match(preview.file, /^[a-z0-9-]+\.png$/);
	const bytes = readFileSync(`docs/images/${preview.file}`);
	assert.equal(await screenshotHash(bytes), preview.hash);
	const body = new FormData();
	body.set("image", new Blob([bytes], { type: "image/png" }), preview.file);
	body.set("position", String(position));
	const created = await request(`${amo}previews/`, "POST", body);
	assert.ok(Number.isSafeInteger(created.id));
	// Image processing is asynchronous. Never retire an old image until its
	// replacement is available and has the reviewed pixels.
	for (let attempt = 0; attempt < 10; attempt++) {
		await wait(2000);
		const addon = await request(amo);
		const live = addon.previews.find((p) => p.id === created.id);
		if (live?.image_size?.[0]) {
			assert.equal(await remoteHash(live), preview.hash);
			return created.id;
		}
	}
	throw new Error(
		`AMO preview ${created.id} not ready. Check the gallery before retrying.`,
	);
}

async function planGallery(addon, desired) {
	const live = new Map();
	for (const p of addon.previews) {
		assert.ok(Number.isSafeInteger(p.id) && Number.isInteger(p.position));
		const hash = await remoteHash(p);
		assert.ok(!live.has(hash), "Resolve duplicate screenshots in AMO first");
		live.set(hash, p);
	}
	const edits = [];
	for (const [position, preview] of desired.previews.entries()) {
		const current = live.get(preview.hash);
		const patch = {};
		if (current?.caption?.["en-US"] !== preview.caption)
			patch.caption = { "en-US": preview.caption };
		if (current && current.position !== position) patch.position = position;
		if (Object.keys(patch).length > 0)
			edits.push({ id: current?.id, preview, position, patch });
		live.delete(preview.hash);
	}
	// Only remove known images from the actual live release. Unknown images,
	// localized captions and manual edits need an explicit reconciliation.
	for (const [hash, p] of live) {
		const old = desired.previous?.previews.find((prev) => prev.hash === hash);
		assert.ok(
			desired.previous?.tag === `v${addon.current_version.version}` &&
				old &&
				Object.keys(p.caption ?? {}).length === 1 &&
				p.caption["en-US"] === old.caption,
			`Unmanaged AMO preview ${p.id}. Reconcile it before release.`,
		);
	}
	return { edits, removals: live };
}

export async function planFirefox(amo, firefoxId, desired) {
	const addon = await request(`${amo}?show_source=true`);
	assert.equal(addon.guid, firefoxId);
	assert.equal(addon.default_locale, "en-US");
	assert.ok(
		addon.channels?.includes("listed"),
		"Expected author access to the listed add-on",
	);
	const version = addon.current_version.version;
	const fields = {};
	for (const key of ["summary", "description"]) {
		if (addon[key]?.["en-US"] !== desired[key])
			fields[key] = { "en-US": desired[key] };
	}
	const { edits, removals } = await planGallery(addon, desired);
	const uploads = edits.filter((e) => !e.id).length;
	return {
		version,
		summary: `Firefox: release and reviewer notes; listing: ${Object.keys(fields).join(", ") || "unchanged"}; screenshots: ${uploads} new, ${edits.length - uploads} edits, ${removals.size} removals.`,
		async apply() {
			if (Object.keys(fields).length > 0) await request(amo, "PATCH", fields);
			for (const edit of edits) {
				const id = edit.id ?? (await upload(amo, edit.preview, edit.position));
				await request(`${amo}previews/${id}/`, "PATCH", edit.patch);
			}
			for (const [hash, old] of removals) {
				// Submission and image processing can take minutes. A dashboard
				// edit during that time must not be erased by our earlier plan.
				const latest = await request(amo);
				assert.equal(latest.guid, firefoxId);
				const current = latest.previews.find((p) => p.id === old.id);
				assert.deepEqual(
					current?.caption,
					old.caption,
					"AMO preview changed during submission",
				);
				assert.equal(await remoteHash(current), hash);
				await request(`${amo}previews/${old.id}/`, "DELETE");
			}
		},
	};
}
