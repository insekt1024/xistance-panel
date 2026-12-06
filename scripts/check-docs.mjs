#!/usr/bin/env node
// TASK-69: one command that catches documentation drift the individual suites
// check in depth. Reads the actual manifests/scripts, not pinned expectations.
//
// ponytail: the three suites below are the real parsers; this only chooses and
// runs them in the documented order. Extend here when a fourth doc suite
// exists, and never re-implement a check it already owns.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];

const VERSION = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version;
const SUITES = [
  "scripts/test-documented-install-command.ts",
  "scripts/test-docker-image-architecture.ts",
  "scripts/test-readme-fa-parity.ts",
  "scripts/test-release-docs.ts",
];

// 1. Every version pin in both READMEs must match package.json, so a bump that
//    forgets the docs fails here rather than in a user's install command.
for (const readme of ["README.md", "README_FA.md"]) {
  const text = fs.readFileSync(path.join(REPO, readme), "utf8");
  const pins = [...text.matchAll(/\/download\/v([0-9]+\.[0-9]+\.[0-9]+)\//g)].map((m) => m[1]);
  pins.forEach((pin) => {
    if (pin !== VERSION) {
      problems.push(`${readme}: download pin v${pin} != package.json v${VERSION}`);
    }
  });
}

for (const suite of SUITES) {
  if (!fs.existsSync(path.join(REPO, suite))) {
    problems.push(`${suite}: referenced suite is missing`);
    continue;
  }
  const run = spawnSync(process.execPath, ["--import", "tsx", suite], {
    cwd: REPO,
    stdio: "inherit",
    env: { ...process.env, TURBO_DISABLE: "true" },
  });
  if (run.status !== 0) problems.push(`${suite}: exited ${run.status}`);
}

if (problems.length > 0) {
  console.error(`\n--- docs:check FAILED ---\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`\n--- docs:check passed: v${VERSION} pins match, all ${SUITES.length} doc suites green ---`);