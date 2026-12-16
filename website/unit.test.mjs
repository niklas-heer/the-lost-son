import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import worker from "./worker.mjs";
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

test("only fixed, empty, same-origin POSTs reach the private counters", async () => {
  const origin = "https://son-game.nheer.io";
  const calls = [];
  const limits = [];
  const env = {
    COUNTERS: { record: async (action) => calls.push(action) > 0 },
    EVENT_LIMIT: { limit: async ({ key }) => ({ success: limits.push(key) > 0 }) },
  };
  const send = async (action, headers = {}, options = {}) =>
    (
      await worker.fetch(
        new Request((options.origin ?? origin) + "/_events/" + action, {
          method: "POST",
          headers: { Origin: origin, "Sec-Fetch-Site": "same-origin", "X-Site-Event": "1", ...headers },
          ...options,
        }),
        env,
      )
    ).status;
  for (const headers of [
    { DNT: "1" },
    { "Sec-GPC": "1" },
    { Origin: "https://example.org" },
    { "Sec-Fetch-Site": "same-site" },
    { "User-Agent": "HeadlessChrome" },
    { "User-Agent": "Googlebot/2.1" },
    { "X-Site-Event": "0" },
  ])
    assert.equal(await send("view", headers), 204);
  assert.equal(await send("play", {}, { body: "private text" }), 204);
  assert.equal(await send("view", {}, { origin: "https://the-lost-son.example.workers.dev" }), 204);
  assert.equal(await send("view?task=test"), 404);
  for (const action of ["other", "edit/1", "", "constructor"]) assert.equal(await send(action), 404);
  assert.equal(await send("view", {}, { method: "GET" }), 405);
  assert.deepEqual([calls, limits], [[], []]);
  const actions = ["view", "play", "fullscreen", "story", "jam", "credits", "github"];
  for (const action of actions) assert.equal(await send(action), 204);
  assert.deepEqual([calls, limits], [actions, actions]);
  env.EVENT_LIMIT.limit = async () => ({ success: false });
  assert.equal(await send("view"), 204);
  assert.deepEqual(calls, actions);
  env.EVENT_LIMIT.limit = async () => {
    throw Error("unavailable");
  };
  assert.equal(await send("view"), 503);
});

test("the production configuration needs a Worker name and keeps it out of Git", () => {
  const file = at(".wrangler/production.json");
  const kept = existsSync(file) ? readFileSync(file) : null;
  const configure = (name) => spawnSync(process.execPath, [at("config.mjs")], { env: { ...process.env, COUNTER_SERVICE: name } }).status;
  try {
    assert.notEqual(configure(""), 0);
    assert.notEqual(configure("https://example.org"), 0);
    assert.equal(configure("example-counters"), 0);
    const config = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(config.services, [{ binding: "COUNTERS", service: "example-counters", entrypoint: "TheLostSonMetrics" }]);
    assert.equal(config.name, "the-lost-son");
    assert.equal(config.main, "../worker.mjs");
    assert.equal(config.assets.directory, "../dist");
    assert.deepEqual(config.ratelimits, [{ name: "EVENT_LIMIT", namespace_id: "16122103", simple: { limit: 120, period: 60 } }]);
    assert.deepEqual([config.workers_dev, config.preview_urls], [false, false]);
    assert.deepEqual(config.routes, [{ pattern: "son-game.nheer.io/*", zone_name: "nheer.io" }]);
    assert.equal(spawnSync("git", ["check-ignore", "-q", file], { cwd: at("..") }).status, 0);
  } finally {
    if (kept) writeFileSync(file, kept, { mode: 0o600 });
    else rmSync(file, { force: true });
  }
});

test("the release pins every game asset and both original bundles", () => {
  const manifest = JSON.parse(readFileSync(at("release/sha256.json"), "utf8"));
  const assets = readdirSync(at("../assets"), {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile() && !entry.name.startsWith("."))
    .map(entry => "assets/" + (entry.parentPath + "/" + entry.name).slice(at("../assets/").length));
  const html = gunzipSync(readFileSync(at("release/index.html.gz")));
  const scripts = [...html.toString().matchAll(/src=\.\/(js\/[\w.]+)\?/g)].map(match => match[1]);
  assert.deepEqual(scripts, ["js/vendor.bundle.js", "js/bundle.js"]);
  assert.deepEqual(Object.keys(manifest).sort(), ["index.html", ...assets, ...scripts].sort());
  for (const [file, hash] of Object.entries(manifest)) {
    const bytes = file === "index.html" ? html : readFileSync(at("dist/" + file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash, file);
  }
  const vendor = readFileSync(at("dist/js/vendor.local.js"), "utf8");
  assert.equal(vendor.includes("fonts.googleapis.com"), false);
  assert.ok(vendor.replace("/pangolin.css", "https://fonts.googleapis.com/css") ===
    readFileSync(at("dist/js/vendor.bundle.js"), "utf8"));
});
