<div align="center">

# 🧫 stubcheck

### Which of your SQL has never been run by a real database?

*78 test files. 97 tables. Zero of them ever parsed by a database.*

[![MIT License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-plugin-D97757)](https://claude.com/claude-code)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-38-success.svg)](test/smoke.mjs)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

</div>

---

## 😖 The problem

A stubbed database returns the rows the test author wrote. The SQL string is
never parsed by anything. So all of this passes:

- a syntax error
- a column that does not exist
- a type the column cannot hold
- an index nothing will ever use
- a constraint that would reject the row

The suite is green. The schema is unverified. Those are two different
statements, and a green tick makes them look like one.

It is also a very easy state to end up in by accident: stubs are faster, they
need no container, and they make a test deterministic. Nothing ever tells you
that the price of that is every schema guarantee you think you have.

## ✨ What it does

```text
  tables in source     97
  reached by a real database   0
  never reached by one         97

  test files: 78 — 0 real db, 0 both, 19 stubbed, 59 neither

  No test file connects to a database at all, so none of this SQL has ever been
  parsed by one. A stubbed suite returns the rows you wrote: a syntax error, a
  missing column, a wrong type and a bad index all pass.

  97 table(s) whose SQL no real-database test touches:
        machine_sales                    79 statement(s)
              src/db/amcService.ts:232
              src/db/analyticsMoney.ts:80
        ...

  This says nothing about whether the SQL is wrong — only that nothing has ever
  told you either way.
```

That is real output from a real project with a comprehensive, entirely green
test suite.

## 🚫 What it does not claim

It does **not** say your SQL is broken. It cannot know that. It says nothing
has ever checked, which is a different and much more useful thing to be told.

Please do not report a finding here as a bug. The right response is to pick the
tables where a mistake would be expensive — money, stock, permissions — and add
one test for those against a database that will actually argue with you.

## 🔎 How it decides

```bash
stubcheck --tests
```

```text
  real     tests/integration/orders.mts
  stub     tests/stock/requests.mts
  neither  tests/pure/rounding.mts
```

| Verdict | What was found |
|---|---|
| **real** | `DATABASE_URL`, `new Pool(`, `drizzle(pool)`, `migrate(`, testcontainers, `pg-mem`, `better-sqlite3` |
| **stub** | `fakeDb`/`mockDb`, an object with `execute`/`query` returning canned `rows`, `jest.mock`, `vi.mock`, `sinon.stub` |
| **both** | A file doing both — reported as itself, not rounded to one |
| **neither** | No database involved, which is fine for a pure unit test |

`pg-mem` and `better-sqlite3` count as **real**, because they parse the SQL —
that is the whole point. `drizzle(fakeClient as any)` counts as a **stub**,
however much it looks like a connection. That exact line appears in real code,
and getting it wrong in either direction makes the report worthless.

Tables are matched by name rather than by whole statement, because any `${}`
interpolation defeats statement matching, and the question being asked is per
table anyway.

## 🚀 Install

```bash
claude plugin marketplace add varun642002/stubcheck
```

```bash
claude plugin install stubcheck@stubcheck
```

Or run it directly, no install:

```bash
npx github:varun642002/stubcheck
```

Installing also brings a **`check-real-db` skill**, so Claude distinguishes "the
tests pass" from "the schema is verified" instead of treating a green suite as
proof.

## 🖥️ CLI

```bash
stubcheck                # check this project
stubcheck --dir ../api   # check somewhere else
stubcheck --tests        # how each test file gets its database
stubcheck --json         # machine-readable
```

| Exit code | Meaning |
|---|---|
| `0` | Every table is reached by a real-database test, or there is no SQL |
| `1` | Some SQL has never been run for real |

## ⚠️ Worth knowing

- **It only sees SQL in tagged templates** — `` sql`...` `` and `` raw`...` ``.
  A query built by an ORM's fluent API is invisible to it, and so is SQL in a
  `.sql` file (use `migrateguard` for those).
- **A statement truncated by a nested template is skipped.** Half a statement
  names half its tables, and inventing a table that is not there is worse than
  missing one.
- **"Reached" is generous on purpose.** A real test that merely mentions the
  table counts, because not every integration test writes its own SQL — many
  call the code under test. Erring the other way would flood the report.
- **A `neither` test is not a criticism.** Plenty of good tests involve no
  database at all.
- **Keyword guards matter.** `from (select ...)` is a subquery, not a table
  called `select`, and there are tests for that.

## 📄 License

MIT — see [LICENSE](LICENSE).
