import { existsSync } from "node:fs";

const foreignLockfiles = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
];

const found = foreignLockfiles.filter(existsSync);

if (found.length > 0) {
  console.error(`Bun is required. Remove foreign lockfiles: ${found.join(", ")}`);
  process.exit(1);
}

console.log("Bun-only package manager check passed.");
