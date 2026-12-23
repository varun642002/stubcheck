import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { isTestPath } from "./sql.mjs";

/**
 * Signs that a test file talks to a real database.
 *
 * A connection string, a driver being constructed, a migration being applied —
 * anything that can only work against a server that exists.
 */
const REAL_DB = [
  /\bDATABASE_URL\b/,
  /\bnew\s+(?:Pool|Client)\s*\(/,
  /\bpostgres\s*\(\s*(?:process\.env|["'`]post)/,
  /\bcreatePool\s*\(/,
  /\bmysql2?\b.*\bcreateConnection\b/,
  /\bdrizzle\s*\(\s*(?:pool|client|sql|db|connection)/i,
  /\bmigrate\s*\(/,
  /\btestcontainers?\b/i,
  /\bpg-mem\b/,
  /\bbetter-sqlite3\b/,
  /\bnew\s+Database\s*\(/,
];

/**
 * Signs that a test stands a database in instead of using one.
 *
 * This is the shape that matters: an object with an `execute` or `query` method
 * that returns canned rows. The suite passes, the SQL is never parsed by a
 * database, and a syntax error or a missing column is invisible.
 */
const STUB_DB = [
  /\b(?:fake|mock|stub|dummy)[A-Za-z]*(?:db|database|client|pool|pg|sql|query|execute)\b/i,
  /\b(?:db|database|client|pool)\s*[:=]\s*\{[^}]*\b(?:execute|query)\s*[:(]/i,
  /\bexecute\s*[:=]\s*(?:async\s*)?\([^)]*\)\s*=>/,
  /\bjest\.mock\s*\(/,
  /\bvi\.mock\s*\(/,
  /\bsinon\.(?:stub|fake)\b/,
  /\breturn\s*\{\s*rows\s*:/,
  /\brows\s*:\s*\[\s*\]/,
];

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs", ".cts"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor"]);

/**
 * How a test file gets its database.
 *
 * A file can show both — a real connection for some cases and a stub for
 * others — and "both" is reported as its own answer rather than being rounded
 * to whichever was checked first.
 */
export function classifyTest(text) {
  const real = REAL_DB.filter((re) => re.test(text)).length > 0;
  const stub = STUB_DB.filter((re) => re.test(text)).length > 0;
  if (real && stub) return "both";
  if (real) return "real";
  if (stub) return "stub";
  return "neither";
}

/** Classify every test file in the project. */
export function classifyTests(cwd = process.cwd(), { max = 6000 } = {}) {
  const files = [];
  let scanned = 0;

  const walk = (dir) => {
    if (scanned > max) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned > max) return;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile() || !CODE_EXT.has(extname(entry.name))) continue;
      const rel = relative(cwd, full);
      if (!isTestPath(rel)) continue;
      scanned++;
      let text = "";
      try {
        if (statSync(full).size > 2 * 1024 * 1024) continue;
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      files.push({ file: rel, kind: classifyTest(text), text });
    }
  };

  walk(cwd);
  return files;
}
