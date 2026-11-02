import { readFile, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const manifest = JSON.parse(
  await readFile(new URL("../extension/manifest.json", import.meta.url)),
);
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ["storage", "identity"]);
for (const file of await readdir(new URL("../extension/", import.meta.url))) {
  if (file.endsWith(".js"))
    execFileSync(process.execPath, ["--check", `extension/${file}`], {
      stdio: "inherit",
    });
}
for (const file of [
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...manifest.content_scripts.flatMap((script) => [
    ...script.js,
    ...script.css,
  ]),
]) {
  await readFile(new URL(`../extension/${file}`, import.meta.url));
}
await import("../extension/config.js");
assert.deepEqual(manifest.host_permissions, [`${globalThis.CRM_CONFIG.API_BASE}/*`],
  "Update manifest.json host_permissions to match config.js API_BASE");
console.log(
  "Manifest, referenced files, host permissions and JavaScript syntax: OK",
);
