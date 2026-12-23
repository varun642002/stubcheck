---
name: check-real-db
description: Find which of a project's SQL has never been run by a real database, because its tests stub the database out. Use before trusting a green test suite about schema changes, new queries, or index work.
---

# Has this SQL ever been run for real?

```bash
npx github:varun642002/stubcheck
```

Reports which tables the source touches that **no test connecting to a real
database** ever reaches.

## Why a green suite can mean nothing here

A stubbed database returns the rows the test author wrote. The SQL string is
never parsed by anything, so all of these pass:

- a syntax error
- a column that does not exist
- a type mismatch
- an index that is never used
- a constraint that would reject the row

The suite is green and the schema is unverified. That is a different statement
from "the tests pass", and the two are easy to confuse.

## Reading the result

```bash
npx github:varun642002/stubcheck --tests
```

shows how each test file gets its database: `real`, `stub`, `both` or
`neither`. A project reporting **0 real** has never had its SQL parsed by a
database in its own test run.

`pg-mem` and `better-sqlite3` count as real, because they parse the SQL. A
`drizzle(fakeClient)` does not, however much it looks like a connection.

## What it does not say

It makes **no claim that the SQL is wrong** — only that nothing has ever told
you either way. Do not report a finding here as a bug.

## Acting on it

The useful move is rarely "test everything". Pick the tables whose SQL changed
most recently, or where a mistake is expensive — money, stock, permissions —
and add one test against a real database for those.
