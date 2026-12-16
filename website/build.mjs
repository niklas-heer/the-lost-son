import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const at = name => fileURLToPath(new URL(name, import.meta.url));
const files = JSON.parse(readFileSync(at("release/sha256.json"), "utf8"));
const google = "https://fonts.googleapis.com/css";
const local = "/pangolin.css";
rmSync(at("dist"), { recursive: true, force: true });
cpSync(at("public"), at("dist"), { recursive: true });
for (const [file, hash] of Object.entries(files)) {
  if (!/^(assets\/[\w./-]+|js\/(vendor\.)?bundle\.js|index\.html)$/.test(file) || file.includes(".."))
    throw Error("Unexpected game path " + file);
  const bytes = file.startsWith("assets/")
    ? readFileSync(at("../" + file))
    : gunzipSync(readFileSync(at("release/" + file + ".gz")));
  if (createHash("sha256").update(bytes).digest("hex") !== hash)
    throw Error("Game file differs from the original release: " + file);
  // Only the landing page changes. Keep the two original JS paths for old HTML.
  if (file === "index.html") continue;
  const path = at("dist/" + file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  if (file === "js/vendor.bundle.js") {
    const source = bytes.toString("utf8");
    if (source.split(google).length !== 2) throw Error("Check WebFont Loader URL");
    writeFileSync(at("dist/js/vendor.local.js"), source.replace(google, local));
  }
}
console.log("Verified " + Object.keys(files).length + " original files and built website/dist");
