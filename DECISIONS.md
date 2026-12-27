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

Changed: Float and in-memory lock/cache, microservices and CQRS, per-replica migrations, single-stage Dockerfile, committing the client, Jest.
