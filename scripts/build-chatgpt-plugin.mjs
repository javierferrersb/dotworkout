// Packages dotworkout as a ChatGPT plugin ZIP for platform.openai.com/plugins.
//
//   npm run build:chatgpt   →   packages/mcp/dist-chatgpt/dotworkout-chatgpt.zip
//
// The manifest and server declaration live in packages/mcp/chatgpt/. The
// skill comes from packages/mcp/skills/ and the icons from packages/pwa/public/,
// so the package never drifts from what the server and the site use. The
// limits checked here are the ones OpenAI's submission rejects.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(repoRoot, "packages", "mcp", "chatgpt");
const outDir = join(repoRoot, "packages", "mcp", "dist-chatgpt");
const root = join(outDir, "dotworkout");
const zipPath = join(outDir, "dotworkout-chatgpt.zip");

const plugin = JSON.parse(readFileSync(join(source, "plugin.json"), "utf8"));
const mcp = JSON.parse(readFileSync(join(source, "mcp.json"), "utf8"));
const ui = plugin.extensions["com.openai"].interface;
const review = plugin.extensions["com.openai"].review;

const problems = [];
const atMost = (label, value, max) => {
  if ([...value].length > max)
    problems.push(`${label} is ${[...value].length} characters (max ${max})`);
};
atMost("name", plugin.name, 64);
atMost("description", plugin.description, 1024);
atMost("displayName", ui.displayName, 30);
atMost("shortDescription", ui.shortDescription, 30);
atMost("longDescription", ui.longDescription, 4000);
ui.defaultPrompt.forEach((p, i) => atMost(`defaultPrompt ${i + 1}`, p, 128));
if (ui.defaultPrompt.length > 3) problems.push("more than 3 default prompts");
for (const key of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) {
  if (!ui[key]?.startsWith("https://")) problems.push(`${key} must be an https URL`);
}
if (review.test_cases.positive.length !== 5) problems.push("needs exactly 5 positive test cases");
if (review.test_cases.negative.length !== 3) problems.push("needs exactly 3 negative test cases");
if (Object.keys(mcp.mcpServers).length !== 1) problems.push("needs exactly one MCP server");
if (/\bfree\b|\bMCP\b/i.test(ui.displayName + ui.shortDescription)) {
  problems.push("name and subtitle can't mention price or MCP");
}
if (problems.length > 0) {
  console.error(problems.map((p) => `✘ ${p}`).join("\n"));
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(root, "assets"), { recursive: true });
writeFileSync(join(root, "plugin.json"), JSON.stringify(plugin, null, 2) + "\n");
writeFileSync(join(root, "mcp.json"), JSON.stringify(mcp, null, 2) + "\n");
cpSync(join(repoRoot, "packages", "mcp", "skills"), join(root, "skills"), { recursive: true });
const icons = join(repoRoot, "packages", "pwa", "public");
cpSync(join(icons, "icon-512.png"), join(root, "assets", "logo.png"));
cpSync(join(icons, "icon-192.png"), join(root, "assets", "icon.png"));

// The single top-level directory is allowed; -X leaves out macOS extra attributes.
execFileSync("zip", ["-rqX", zipPath, "dotworkout"], { cwd: outDir });
console.log(`wrote ${zipPath}`);
