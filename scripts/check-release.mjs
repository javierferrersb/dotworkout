#!/usr/bin/env node
// Checks that a release tag can be published, before CI publishes it:
//
//   node scripts/check-release.mjs mcp-v0.7.0
//
// - the tag names a package this repo publishes, at the version in its
//   package.json;
// - server.json lists that same version for the MCP Registry;
// - that version is not on npm yet (a version can be published only once);
// - every @dotworkout/* package it depends on is already on npm at the exact
//   version it pins, because npm installs those from the registry, not from
//   this workspace.
//
// Prints what it checked and exits non-zero on the first problem.

import { readFileSync } from "node:fs";

/** Tag prefix → workspace folder. Only the MCP server is released by tag. */
const RELEASES = { "mcp-v": "packages/mcp" };

const REGISTRY = "https://registry.npmjs.org";

function fail(message) {
  console.error(`✘ ${message}`);
  process.exit(1);
}

async function publishedVersions(name) {
  const response = await fetch(`${REGISTRY}/${name.replace("/", "%2f")}`, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
  });
  if (response.status === 404) return new Set();
  if (!response.ok) fail(`npm answered ${response.status} for ${name}`);
  const body = await response.json();
  return new Set(Object.keys(body.versions ?? {}));
}

const tag = process.argv[2];
if (tag === undefined) fail("usage: node scripts/check-release.mjs <tag>, e.g. mcp-v0.7.0");

const prefix = Object.keys(RELEASES).find((p) => tag.startsWith(p));
if (prefix === undefined)
  fail(`${tag} is not a release tag (expected ${Object.keys(RELEASES).join(", ")}…)`);

const folder = RELEASES[prefix];
const pkg = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
const version = tag.slice(prefix.length);

if (version !== pkg.version) {
  fail(`${tag} says ${version}, but ${folder}/package.json says ${pkg.version}`);
}
console.log(`✔ ${tag} matches ${pkg.name} ${pkg.version}`);

let server;
try {
  server = JSON.parse(readFileSync(`${folder}/server.json`, "utf8"));
} catch {
  server = undefined;
}
if (server !== undefined) {
  const listed = [server.version, ...(server.packages ?? []).map((p) => p.version)];
  if (listed.some((v) => v !== pkg.version)) {
    fail(`${folder}/server.json lists ${listed.join(", ")}, but the package is ${pkg.version}`);
  }
  console.log(`✔ ${folder}/server.json lists ${pkg.version}`);
}

if ((await publishedVersions(pkg.name)).has(pkg.version)) {
  fail(`${pkg.name}@${pkg.version} is already on npm; bump the version first`);
}
console.log(`✔ ${pkg.name}@${pkg.version} is not on npm yet`);

for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
  if (!name.startsWith("@dotworkout/")) continue;
  if (!(await publishedVersions(name)).has(range)) {
    fail(`${pkg.name} depends on ${name}@${range}, which is not on npm; publish it first`);
  }
  console.log(`✔ ${name}@${range} is on npm`);
}
