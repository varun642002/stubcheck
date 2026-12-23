import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

import { extractSql, tablesOf, isTestPath, isTruncated, collectSql, lineAt } from "../lib/sql.mjs";
import { classifyTest, classifyTests } from "../lib/detect.mjs";
import { analyse } from "../lib/analyse.mjs";
import { formatReport } from "../lib/report.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..", "bin", "stubcheck.mjs");

let passed = 0;
let failed = 0;
const made = [];

const test = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}`);
    console.error(`      ${err.message.split("\n").join("\n      ")}`);
  }
};

function project(files) {
  const dir = mkdtempSync(join(tmpdir(), "stubcheck-"));
  made.push(dir);
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body, "utf8");
  }
  return dir;
}

const runCli = (args, cwd) => {
  try {
    return { out: execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" }), code: 0 };
  } catch (err) {
    return { out: String(err.stdout || "") + String(err.stderr || ""), code: err.status };
  }
};

// ----------------------------------------------------------- SQL extraction

test("extractSql finds a tagged template", () => {
  const found = extractSql("await db.execute(sql`select * from users`);");
  assert.equal(found.length, 1);
  assert.match(found[0].sql, /select \* from users/);
});

test("extractSql ignores a template with no SQL in it", () => {
  assert.deepEqual(extractSql("const greeting = sql`hello there`;"), []);
});

test("extractSql skips a capture truncated by a nested template", () => {
  // Half a statement names half its tables, which is worse than none.
  const source = "await db.execute(sql`update t set note = ${`hi ${x}`} where id = 1`);";
  for (const block of extractSql(source)) assert.ok(!isTruncated(block.sql));
});

test("isTruncated spots an unclosed interpolation", () => {
  assert.equal(isTruncated("select * from t where id = ${"), true);
  assert.equal(isTruncated("select * from t where id = ${x}"), false);
});

test("lineAt reports a 1-based line", () => {
  assert.equal(lineAt("a\nb\nsql`select 1 from t`", 4), 3);
});

// -------------------------------------------------------------- table names

test("tablesOf reads from, join, into and update", () => {
  assert.deepEqual(tablesOf("select * from users join orders on 1 = 1").sort(), ["orders", "users"]);
  assert.deepEqual(tablesOf("insert into payments (a) values (1)"), ["payments"]);
  assert.deepEqual(tablesOf("update invoices set paid = true"), ["invoices"]);
});

test("tablesOf reads create table and create index", () => {
  assert.deepEqual(tablesOf("create table if not exists amc_visits (id int)"), ["amc_visits"]);
  assert.deepEqual(tablesOf("create index if not exists i on job_cards (id)"), ["job_cards"]);
});

test("tablesOf reads delete from", () => {
  assert.deepEqual(tablesOf("delete from sessions where id = 1"), ["sessions"]);
});

test("tablesOf does not mistake a keyword for a table", () => {
  // `from (select ...)` is a subquery, not a table called select.
  assert.ok(!tablesOf("select * from (select 1) x").includes("select"));
  assert.ok(!tablesOf("insert into t select * from values").includes("values"));
});

test("tablesOf lowercases, so casing cannot split one table into two", () => {
  assert.deepEqual(tablesOf("select * from Users"), ["users"]);
});

// ---------------------------------------------------------------- test kind

test("a connection string marks a test as real", () => {
  assert.equal(classifyTest("const url = process.env.DATABASE_URL;"), "real");
});

test("constructing a driver marks a test as real", () => {
  assert.equal(classifyTest("const pool = new Pool({});"), "real");
  assert.equal(classifyTest("const db = drizzle(pool);"), "real");
});

test("an in-process database counts as real", () => {
  // pg-mem and better-sqlite3 parse the SQL, which is the whole point.
  assert.equal(classifyTest("import { newDb } from 'pg-mem';"), "real");
  assert.equal(classifyTest("const db = new Database(':memory:');"), "real");
});

test("a fake client is a stub, however it is wrapped", () => {
  // Real code: `drizzle(fakeClient as any)` must not read as a real database
  // just because the word drizzle is there.
  assert.equal(classifyTest("const fakeTx = drizzle(fakeClient as any);"), "stub");
});

test("canned rows mark a test as stubbed", () => {
  assert.equal(classifyTest("execute: async () => ({ rows: [] })"), "stub");
  assert.equal(classifyTest("const mockDb = { query: () => ({ rows: [{ id: 1 }] }) };"), "stub");
});

test("a mocking framework marks a test as stubbed", () => {
  assert.equal(classifyTest("jest.mock('../src/db');"), "stub");
  assert.equal(classifyTest("vi.mock('../src/db');"), "stub");
});

test("a file with both is reported as both, not rounded to one", () => {
  assert.equal(classifyTest("const pool = new Pool({});\nconst mockDb = { query: () => ({ rows: [] }) };"), "both");
});

test("a test with neither is neither", () => {
  assert.equal(classifyTest("assert.equal(add(1, 2), 3);"), "neither");
});

test("classifyTests only looks at test files", () => {
  const dir = project({
    "tests/a.mts": "const pool = new Pool({});",
    "src/db/store.ts": "const pool = new Pool({});",
  });
  const files = classifyTests(dir);
  assert.equal(files.length, 1);
  assert.match(files[0].file, /a\.mts$/);
});

test("isTestPath recognises the usual conventions", () => {
  assert.equal(isTestPath(join("tests", "wa", "run.mts")), true);
  assert.equal(isTestPath("a.test.ts"), true);
  assert.equal(isTestPath("a.spec.tsx"), true);
  assert.equal(isTestPath(join("src", "db", "store.ts")), false);
});

// ------------------------------------------------------------- collectSql

test("collectSql separates source SQL from test SQL", () => {
  const dir = project({
    "src/db/a.ts": "await db.execute(sql`select * from users`);",
    "tests/a.mts": "await db.execute(sql`select * from orders`);",
  });
  const { source, tests } = collectSql(dir);
  assert.equal(source.length, 1);
  assert.equal(tests.length, 1);
  assert.deepEqual(source[0].tables, ["users"]);
});

test("collectSql skips node_modules", () => {
  const dir = project({
    "node_modules/p/i.js": "sql`select * from vendor_table`",
    "src/a.ts": "sql`select * from mine`",
  });
  assert.equal(collectSql(dir).source.length, 1);
});

// ---------------------------------------------------------------- analysis

test("a table only a stubbed test touches is unverified", () => {
  // The whole point: the suite is green and the SQL has never been parsed.
  const dir = project({
    "src/db/a.ts": "await db.execute(sql`select * from invoices`);",
    "tests/a.mts": "const mockDb = { execute: async () => ({ rows: [] }) };\nsql`select * from invoices`;",
  });
  const result = analyse(dir);
  assert.equal(result.unverified.length, 1);
  assert.equal(result.unverified[0].table, "invoices");
  assert.equal(result.tests.real, 0);
  assert.equal(result.tests.stub, 1);
});

test("a table a real-database test touches is verified", () => {
  const dir = project({
    "src/db/a.ts": "await db.execute(sql`select * from invoices`);",
    "tests/a.mts": "const pool = new Pool({});\nawait db.execute(sql`select * from invoices`);",
  });
  const result = analyse(dir);
  assert.deepEqual(result.unverified, []);
  assert.ok(result.verified.includes("invoices"));
});

test("a real test that only names the table still verifies it", () => {
  // Not every real test writes its own SQL; some call the code under test.
  const dir = project({
    "src/db/a.ts": "await db.execute(sql`select * from invoices`);",
    "tests/a.mts": "const pool = new Pool({});\nawait seed('insert into invoices (id) values (1)');",
  });
  assert.deepEqual(analyse(dir).unverified, []);
});

test("statements per table are counted and located", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from invoices`;\nsql`update invoices set paid = true where id = 1`;",
  });
  const t = analyse(dir).unverified[0];
  assert.equal(t.statements, 2);
  assert.equal(t.places.length, 2);
  assert.match(t.places[0], /a\.ts:1/);
});

test("the busiest table is reported first", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from quiet`;\nsql`select * from busy`;\nsql`update busy set a = 1 where b = 2`;",
  });
  assert.equal(analyse(dir).unverified[0].table, "busy");
});

test("a project with no SQL reports nothing to say", () => {
  const result = analyse(project({ "src/a.ts": "export const a = 1;" }));
  assert.equal(result.tables, 0);
  assert.match(formatReport(result), /Nothing to say/);
});

// ----------------------------------------------------------------- report

test("the report says plainly when no test connects at all", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from invoices`;",
    "tests/a.mts": "jest.mock('../src/db');",
  });
  const text = formatReport(analyse(dir));
  assert.match(text, /No test file connects to a database at all/);
  assert.match(text, /all pass/);
});

test("the report does not claim the SQL is wrong", () => {
  // It cannot know that, and saying so would be a different claim entirely.
  const dir = project({ "src/db/a.ts": "sql`select * from invoices`;" });
  assert.match(formatReport(analyse(dir)), /nothing has ever[\s\S]*told you either way/);
});

test("the report congratulates a fully verified project", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from invoices`;",
    "tests/a.mts": "const pool = new Pool({});\nsql`select * from invoices`;",
  });
  assert.match(formatReport(analyse(dir)), /exercised by a test that talks to a real database/);
});

test("the report counts each kind of test file", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from invoices`;",
    "tests/real.mts": "const pool = new Pool({});",
    "tests/stub.mts": "jest.mock('x');",
  });
  assert.match(formatReport(analyse(dir)), /1 real db/);
});

// -------------------------------------------------------------------- CLI

test("the CLI exits 1 when SQL has never run for real", () => {
  const dir = project({ "src/db/a.ts": "sql`select * from invoices`;" });
  const { out, code } = runCli([], dir);
  assert.equal(code, 1);
  assert.match(out, /invoices/);
});

test("the CLI exits 0 when everything is verified", () => {
  const dir = project({
    "src/db/a.ts": "sql`select * from invoices`;",
    "tests/a.mts": "const pool = new Pool({});\nsql`select * from invoices`;",
  });
  assert.equal(runCli([], dir).code, 0);
});

test("the CLI exits 0 on a project with no SQL", () => {
  assert.equal(runCli([], project({ "src/a.ts": "export const a = 1;" })).code, 0);
});

test("--tests lists how each test file gets its database", () => {
  const dir = project({ "tests/a.mts": "const pool = new Pool({});", "tests/b.mts": "jest.mock('x');" });
  const { out } = runCli(["--tests"], dir);
  assert.match(out, /real/);
  assert.match(out, /stub/);
});

test("--json gives the analysis as data", () => {
  const dir = project({ "src/db/a.ts": "sql`select * from invoices`;" });
  const parsed = JSON.parse(runCli(["--json"], dir).out);
  assert.equal(parsed.tables, 1);
  assert.ok(parsed.unverified.some((t) => t.table === "invoices"));
});

test("--help prints usage and exits 0", () => {
  const { out, code } = runCli(["--help"], process.cwd());
  assert.equal(code, 0);
  assert.match(out, /never been run by a real database/);
});

for (const dir of made) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
