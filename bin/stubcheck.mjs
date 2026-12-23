#!/usr/bin/env node
import { analyse } from "../lib/analyse.mjs";
import { formatReport } from "../lib/report.mjs";

const HELP = `stubcheck — which SQL has never been run by a real database?

  stubcheck                check this project
  stubcheck --dir DIR      check somewhere else
  stubcheck --tests        how each test file gets its database
  stubcheck --json         machine-readable
  stubcheck --help         this text

A suite built entirely on stubs returns the rows you wrote yourself, so a
syntax error, a missing column, a wrong type and a bad index all pass. This
reports which tables have never had their SQL parsed by a database.

Exit code is 1 when some of the project's SQL has never been run for real.
`;

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const value = (n, fallback) => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

if (flag("--help") || flag("-h")) {
  process.stdout.write(HELP);
  process.exit(0);
}

const result = analyse(value("--dir", process.cwd()));

if (flag("--tests")) {
  for (const t of result.tests.files) process.stdout.write(`  ${t.kind.padEnd(8)} ${t.file}\n`);
  process.exit(0);
}

process.stdout.write((flag("--json") ? JSON.stringify(result, null, 2) : formatReport(result)) + "\n");
process.exit(result.unverified.length ? 1 : 0);
