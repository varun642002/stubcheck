export function formatReport(result) {
  const { tests, unverified, tables, scanned } = result;

  if (!tables) {
    return `stubcheck: ${scanned} file(s) checked, no SQL found in tagged templates. Nothing to say.`;
  }

  const lines = [];
  lines.push(`  tables in source     ${tables}`);
  lines.push(`  reached by a real database   ${result.verified.length}`);
  lines.push(`  never reached by one         ${unverified.length}`);
  lines.push("");
  lines.push(
    `  test files: ${tests.total} — ${tests.real} real db, ${tests.both} both, ${tests.stub} stubbed, ${tests.neither} neither`
  );
  lines.push("");

  if (!unverified.length) {
    lines.push("  Every table the source touches is exercised by a test that talks to a real database.");
    return lines.join("\n");
  }

  if (tests.real === 0 && tests.both === 0) {
    lines.push(
      "  No test file connects to a database at all, so none of this SQL has ever been",
      "  parsed by one. A stubbed suite returns the rows you wrote: a syntax error, a",
      "  missing column, a wrong type and a bad index all pass.",
      ""
    );
  }

  lines.push(`  ${unverified.length} table(s) whose SQL no real-database test touches:`);
  for (const t of unverified.slice(0, 25)) {
    lines.push(`        ${t.table.padEnd(32)} ${t.statements} statement(s)`);
    for (const place of t.places) lines.push(`              ${place}`);
  }
  if (unverified.length > 25) lines.push(`        ...and ${unverified.length - 25} more`);
  lines.push("");
  lines.push(
    "  This says nothing about whether the SQL is wrong — only that nothing has ever",
    "  told you either way."
  );
  return lines.join("\n");
}
