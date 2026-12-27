# Decisions

Why this project is built the way it is, in the owner's own words.

## Money type

Chosen: DECIMAL(20,2) in the database, strings in the API (prisma/schema.prisma, src/wallet.ts)

DECIMAL(20,2), String in the API.
Float does not store decimals accurately. With it, amounts in README would appear as numbers, and sums could produce tails like …999999.

## Primary keys and seed data

Chosen: SERIAL ids, sequences reset after the seed (prisma/migrations/20261225090000_ledger_fixes)

The seed writes IDs manually, while the sequence stays at 1. The first new transaction would get id=1 and throw a duplicate key error.
setval in the migration fixes this, which is why the first new transaction became 71.

## Balance and available

Chosen: COMPLETED rows; open outgoing holds reduce available (src/wallet.ts)

- balance: incoming minus outgoing COMPLETED.
- available: balance minus outgoing HELD without a child.
- Example (101): 5723.68 - 300 = 5423.68.

## Monthly stats

Chosen: UTC months, per currency, own transfers excluded (src/wallet.ts)

- Months are in UTC: transaction #11 (Jan 31, 23:30, UTC-5) falls into February.
- Only COMPLETED counts; transfers between a user's own accounts are excluded.
- Refunds and chargebacks are not separated; they are treated as regular income or expense.
- Each currency is shown separately.

## Mutations and concurrency

Chosen: row locks, advisory lock, idempotency key (src/wallet.ts)

Account rows are locked with FOR UPDATE in ID order, and the balance is checked after locking.
An advisory lock and a unique idempotencyKey protect against duplicate requests.

## Nested data in GraphQL

Chosen: whole aggregate loaded in one service method, totals and monthly stats computed in SQL (src/wallet.ts)

Everything is loaded in one method inside a RepeatableRead transaction.
Queries: user, accounts, 1 totals query, 1 transactions query, 1 stats query: 5 SELECTs for Alice, Bob and Charlie alike (verified in DB logs), independent of the number of accounts.
transactions are loaded even if not requested.

No `@ResolveField` or DataLoader: the client shows the whole wallet at once, and the number of queries already does not grow with the number of accounts.
Totals and monthly stats are summed in SQL, where the arithmetic is exact, and mutations reuse the same totals query, so `balance` and `available` are defined in one place.
`RepeatableRead` gives all the queries one snapshot, so a mutation committing in between cannot make the balances disagree with the transaction list.
The transaction list is unbounded. If histories grow, I would paginate it with a cursor and load it in a field resolver.

## Database initialization

Chosen: one-off migrate service (docker-compose.yml)

A separate migrate service runs prisma migrate deploy, and the replicas wait for it.
In Kubernetes, this would be a Job (Helm hook) on every deploy. Applied migrations are recorded in \_prisma_migrations and are not re-run.

## Dockerfile

Chosen: two-stage build, non-root user (Dockerfile)

The image contains the whole project: dist, source code, tests, dev dependencies. migrate also uses it for the Prisma CLI.
Image size is 591 MB. Nest started up in roughly under a second according to the log.

The build runs in its own stage, so the npm cache does not reach the final image, and the app runs as `node` to limit what a compromised process can do.
Dev dependencies stay because `migrate` uses the same image and needs the Prisma CLI. The price is a larger image with more in it than the API needs.
To shrink it, I would build a separate `migrate` target and give the API image only `dist` and production dependencies.

## Template conventions

Chosen: skills adapted to the code (.claude/skills)

Changed:
- Float amounts became DECIMAL: Float cannot hold money exactly.
- In-memory lock and cache became database locks and no cache: replicas do not share memory, and nginx does not pin a client to one of them.
- Microservices and CQRS became one application: they add network calls and files that a wallet of this size does not need.
- Per-replica migrations became a one-off `migrate` service: migrations run in one place, and a failure stops the start-up before the API runs.
- A single-stage Dockerfile became two stages with the `node` user.
- The committed Prisma client is now generated on install: it cannot drift from the schema.
- Jest became `node:test`: it is built in, and end-to-end tests need nothing more.

Kept: port 3917, shutdown hooks, `make` in the image, the 17s healthcheck interval, the migration rules and the commit format, because they are project conventions that do not affect correctness.

Partly followed: in the GraphQL skill, I kept loading in one method without field resolvers, but sum totals and stats in SQL, and set `Int` on each field instead of `numberScalarMode`.

## What I delegated

Chosen: AI assistance for code, tests and Docker setup

An AI assistant was used for the wallet logic (`src/wallet.ts`), the migration,
the tests, troubleshooting and documentation drafts.

The Docker setup was written with AI assistance; I applied it and verified the
build, the migration and both replicas.

I ran the project, applied the changes, reported the errors, and ran the tests
and manual checks.
