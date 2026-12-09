/**
 * Entry for `npm run qa:proof-sheet` — delegates to tsx so `@/` path aliases resolve.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const runner = join(__dirname, "capture-niche-proof-sheet-runner.ts");

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawnSync(npx, ["tsx", runner], {
  stdio: "inherit",
  cwd: ROOT,
  env: process.env,
  shell: process.platform === "win32",
});

process.exit(child.status ?? 1);