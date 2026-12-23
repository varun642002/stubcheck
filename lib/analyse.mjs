import { collectSql, tablesOf } from "./sql.mjs";
import { classifyTests } from "./detect.mjs";

/**
 * Which of a project's tables have never had their SQL run by a real database.
 *
 * The question is narrow on purpose. It does not ask whether the code is
 * correct, or whether coverage is good — only whether any test that touches
 * this table talks to a database that could reject the statement. A suite made
 * entirely of stubs returns rows you wrote yourself: a syntax error, a missing
 * column, a wrong type and a bad index all pass.
 */
export function analyse(cwd = process.cwd(), options = {}) {
  const { source, tests: testSql, scanned } = collectSql(cwd, options);
  const tests = classifyTests(cwd, options);

  const realFiles = new Set(tests.filter((t) => t.kind === "real" || t.kind === "both").map((t) => t.file));

  // Tables a real-database test exercises, either through SQL in the test
  // itself or by naming the table anywhere in it.
  const verified = new Set();
  for (const block of testSql) {
    if (!realFiles.has(block.file)) continue;
    for (const table of block.tables) verified.add(table);
  }
  for (const t of tests) {
    if (!realFiles.has(t.file)) continue;
    for (const table of tablesOf(t.text)) verified.add(table);
  }

  // Every table the source touches, with where it is used.
  const byTable = new Map();
  for (const block of source) {
    for (const table of block.tables) {
      if (!byTable.has(table)) byTable.set(table, { table, places: [], statements: 0 });
      const entry = byTable.get(table);
      entry.statements++;
      if (entry.places.length < 4) entry.places.push(`${block.file}:${block.line}`);
    }
  }

  const unverified = [...byTable.values()]
    .filter((t) => !verified.has(t.table))
    .sort((a, b) => b.statements - a.statements || a.table.localeCompare(b.table));

  return {
    cwd,
    scanned,
    tables: byTable.size,
    verified: [...verified].sort(),
    unverified,
    tests: {
      total: tests.length,
      real: tests.filter((t) => t.kind === "real").length,
      stub: tests.filter((t) => t.kind === "stub").length,
      both: tests.filter((t) => t.kind === "both").length,
      neither: tests.filter((t) => t.kind === "neither").length,
      files: tests.map(({ file, kind }) => ({ file, kind })),
    },
  };
}
