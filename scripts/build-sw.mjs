import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const root = "apps/web/dist";
const assets = [
  "/index.html",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-512.png",
  "/icon-192.png",
  ...readdirSync(root + "/assets")
    .sort()
    .map((name) => "/assets/" + name),
];
const hash = createHash("sha256");
for (const asset of assets)
  hash.update(asset).update(readFileSync(root + asset));
const cache = "campushive-static-" + hash.digest("hex").slice(0, 16);
writeFileSync(
  root + "/sw.js",
  `const version=${JSON.stringify(cache)};
const assets=${JSON.stringify(assets)};
` + readFileSync("scripts/service-worker.js", "utf8"),
);
