# Contributing to stubcheck

Thanks for looking. Small, focused pull requests are very welcome.

## Running the tests

No dependencies, no build step:

```bash
git clone https://github.com/varun642002/stubcheck && cd stubcheck && node test/smoke.mjs
```

The suite builds throwaway projects with real and stubbed test files and
asserts each is classified correctly. Every change needs a test.

## Things worth knowing before you change something

- **The classification has to be right in both directions.** `drizzle(pool)` is
  a real database; `drizzle(fakeClient as any)` is a stub. That exact line
  appears in production code, and getting either wrong makes the whole report
  worthless. Both have tests.
- **`pg-mem` and `better-sqlite3` are real.** They parse the SQL, which is the
  only thing being asked about. Do not reclassify them as stubs because they
  run in-process.
- **The tool never claims the SQL is wrong.** It says nothing has checked. Keep
  every message in those terms — there is a test asserting the report says
  "nothing has ever told you either way".
- **"Reached" is deliberately generous.** A real test that only names the table
  counts, because many integration tests call the code under test rather than
  writing their own SQL. Tightening this would flood the report with findings
  nobody can act on.
- **Tables are matched by name, not by statement.** Any `${}` defeats statement
  matching, and the question is per table.
- **A truncated statement is skipped.** Half a statement names half its tables,
  and inventing a table that is not there is worse than missing one.
- **Keyword guards are load-bearing.** `from (select ...)` must not yield a
  table called `select`.

## Adding a detection pattern

Say in the comment what real code it matches. The patterns are judgement calls
about other people's test styles, and an unexplained one cannot be reviewed.

## License

By contributing you agree your work is released under the [MIT License](LICENSE).
