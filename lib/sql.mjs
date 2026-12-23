import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs", ".cts"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "coverage", ".next", ".cache", "vendor"]);

/** Is this path a test, by the usual conventions? */
export function isTestPath(rel) {
  return (
    /(^|[\\/])(?:tests?|__tests__|spec|e2e)[\\/]/i.test(rel) ||
    /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(rel)
  );
}

/**
 * SQL written in a tagged template.
 *
 * Covers the shape used by Drizzle, postgres.js, Kysely's raw escape hatch and
 * hand-rolled stores: a `sql` or `raw` tag followed by a template literal.
 * A capture that ends inside a `${...}` is skipped, because the statement is
 * truncated there and reading half of one invents things that are not in it.
 */
export function extractSql(source) {
  const out = [];
  const text = String(source || "");
  const re = /\b(?:sql|raw)\s*`([^`]*)`/gi;
  let m;
  while ((m = re.exec(text))) {
    const body = m[1];
    if (!body) continue;
    if (!/\b(?:select|insert|update|delete|create|alter|drop|truncate|with)\b/i.test(body)) continue;
    if (isTruncated(body)) continue;
    out.push({ sql: body.replace(/\s+/g, " ").trim(), index: m.index, line: lineAt(text, m.index) });
  }
  return out;
}

export function isTruncated(body) {
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "$" && body[i + 1] === "{") {
      depth++;
      i++;
    } else if (body[i] === "}" && depth > 0) depth--;
  }
  return depth > 0;
}

export function lineAt(source, index) {
  return String(source).slice(0, index).split(/\r?\n/).length;
}

/**
 * The tables a statement touches, which is how a query in the source is matched
 * to a query a test exercised.
 *
 * Matching whole statements would fail on any interpolation; matching table
 * names is coarser but survives `${}` and tells you the thing that matters:
 * whether this table's SQL has ever run for real.
 */
export function tablesOf(sql) {
  const text = String(sql || "");
  const names = new Set();
  const patterns = [
    /\bfrom\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\bjoin\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\binto\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\bupdate\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\btable\s+(?:if\s+not\s+exists\s+)?["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\bindex\s+(?:if\s+not\s+exists\s+)?["'`]?[a-z_][a-z0-9_]*\s+on\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
    /\bdelete\s+from\s+["'`]?([a-z_][a-z0-9_.]*)/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text))) {
      const name = m[1].toLowerCase();
      // `from (select ...)` and similar keywords are not tables.
      if (["select", "where", "values", "set", "exists", "only", "lateral"].includes(name)) continue;
      names.add(name);
    }
  }
  return [...names];
}

/** Walk a project and collect its SQL, split into source and test files. */
export function collectSql(cwd = process.cwd(), { max = 6000 } = {}) {
  const source = [];
  const tests = [];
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
      scanned++;
      let text = "";
      try {
        if (statSync(full).size > 2 * 1024 * 1024) continue;
        text = readFileSync(full, "utf8");
      } catch {
        continue;
      }
      const rel = relative(cwd, full);
      const bucket = isTestPath(rel) ? tests : source;
      for (const block of extractSql(text)) bucket.push({ ...block, file: rel, tables: tablesOf(block.sql) });
    }
  };

  walk(cwd);
  return { scanned, source, tests };
}
