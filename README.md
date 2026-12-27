# Wallet

Backend for a wallet: users hold accounts in different currencies, and money
moves through deposits, withdrawals and transfers. Built with NestJS, GraphQL
(Apollo, code-first), Prisma, PostgreSQL and Docker.

Design decisions and their rationale are in [`DECISIONS.md`](DECISIONS.md).

## Getting started

Requires Docker with Compose, and `make`.

```bash
make up     # build and start the stack in the foreground
make down   # stop and remove containers, locally built images and data
```

The API is served at <http://localhost:3917/graphql>.

> `make up` runs `make down` first, so every start begins with a fresh,
> seeded database.

The stack consists of:

| Service   | Role                                                  |
| --------- | ----------------------------------------------------- |
| `db`      | PostgreSQL                                            |
| `migrate` | One-off job: applies migrations and seed data, exits  |
| `app`     | Two replicas of the API, started after `migrate`      |
| `nginx`   | Load balancer on port 3917                            |

## API

Amounts are strings with two decimal places, so no precision is lost in
floating point.

### Query

```graphql
{
  user(name: "Alice") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats { month currency income expense count }
  }
}
```

`user` returns `null` for an unknown name.

- `balance`: completed incoming minus completed outgoing transactions.
- `available`: `balance` minus outgoing `HELD` transactions that no other
  transaction refers to through `parent_id`.
- `transactions`: completed transactions only, oldest first. Outgoing amounts
  are negative.
- `monthlyStats`: completed transactions per UTC month and currency. Transfers
  between the user's own accounts are excluded.

### Mutations

```graphql
mutation {
  deposit(accountId: 101, amount: "10.00", idempotencyKey: "dep-1") {
    id
    amount
    createdAt
  }
}

mutation {
  withdraw(accountId: 101, amount: "5.00", idempotencyKey: "wd-1") { id }
}

mutation {
  transfer(
    fromAccountId: 101
    toAccountId: 201
    amount: "2.50"
    idempotencyKey: "tr-1"
  ) { id }
}
```

Rules:

- `amount` is a positive number with up to 15 integer and 2 decimal digits.
- `idempotencyKey` is 1-255 characters. Repeating a request with the same key
  returns the original transaction; reusing the key with different data is an
  error.
- Withdrawals and transfers cannot exceed `available`.
- Transfers need two different accounts in the same currency.
- Concurrent requests are safe across replicas: account rows are locked in the
  database.

## Development

Requires Node.js 22.12 or newer.

```bash
npm ci                # install dependencies and generate the Prisma client
npm run build
npm run lint          # ESLint with --fix
npm test              # end-to-end tests, needs a running stack
```

The tests call `http://localhost:3917/graphql` (override with `API_URL`). They
write to the database and expect the seed data, so run them against a stack
started with `make up`.

| Path                 | Contents                                  |
| -------------------- | ----------------------------------------- |
| `src/wallet.ts`      | GraphQL types, resolver and wallet logic  |
| `src/prisma/`        | Database client                           |
| `prisma/`            | Schema and migrations, including the seed |
| `tests/`             | End-to-end tests                          |

## Query results on the seed data

Responses to the query above on a freshly seeded database.

### Query.user: Alice

```json
{"data":{"user":{"name":"Alice","accounts":[{"currency":"USD","balance":"5723.68","available":"5423.68","transactions":[{"amount":"2500.10","createdAt":"2025-12-15T09:00:00.000Z"},{"amount":"0.10","createdAt":"2026-01-02T10:00:00.000Z"},{"amount":"0.20","createdAt":"2026-01-02T10:05:00.000Z"},{"amount":"-45.67","createdAt":"2026-01-06T03:00:00.000Z"},{"amount":"-1000.00","createdAt":"2026-01-10T12:00:00.000Z"},{"amount":"2500.10","createdAt":"2026-01-15T09:00:00.000Z"},{"amount":"-199.99","createdAt":"2026-01-20T14:00:00.000Z"},{"amount":"50.00","createdAt":"2026-01-25T11:00:00.000Z"},{"amount":"-20.00","createdAt":"2026-01-31T23:59:59.999Z"},{"amount":"0.30","createdAt":"2026-02-01T00:00:00.000Z"},{"amount":"-12.34","createdAt":"2026-02-01T04:30:00.000Z"},{"amount":"49.99","createdAt":"2026-02-03T11:00:00.000Z"},{"amount":"-33.33","createdAt":"2026-02-10T10:00:00.000Z"},{"amount":"-33.33","createdAt":"2026-02-11T10:00:00.000Z"},{"amount":"-33.33","createdAt":"2026-02-12T10:00:00.000Z"},{"amount":"75.25","createdAt":"2026-02-15T10:00:00.000Z"},{"amount":"-1100.00","createdAt":"2026-02-20T12:00:00.000Z"},{"amount":"100.00","createdAt":"2026-02-28T22:00:00.000Z"},{"amount":"-64.50","createdAt":"2026-03-07T10:00:00.000Z"},{"amount":"2500.10","createdAt":"2026-03-12T09:00:00.000Z"},{"amount":"500.00","createdAt":"2026-03-20T12:00:00.000Z"},{"amount":"-9.97","createdAt":"2026-12-01T08:00:00.000Z"}]},{"currency":"USD","balance":"501.23","available":"301.23","transactions":[{"amount":"1000.00","createdAt":"2026-01-10T12:00:00.000Z"},{"amount":"1.23","createdAt":"2026-02-01T00:00:01.000Z"},{"amount":"-500.00","createdAt":"2026-03-20T12:00:00.000Z"}]},{"currency":"EUR","balance":"972.62","available":"972.62","transactions":[{"amount":"1012.00","createdAt":"2026-02-20T12:00:00.000Z"},{"amount":"-19.99","createdAt":"2026-02-22T10:00:00.000Z"},{"amount":"-19.99","createdAt":"2026-02-23T10:00:00.000Z"},{"amount":"-19.99","createdAt":"2026-02-24T10:00:00.000Z"},{"amount":"19.99","createdAt":"2026-03-03T10:00:00.000Z"},{"amount":"0.70","createdAt":"2026-03-25T10:00:00.000Z"},{"amount":"-0.10","createdAt":"2026-03-26T10:00:00.000Z"}]},{"currency":"GBP","balance":"0.00","available":"0.00","transactions":[]}],"monthlyStats":[{"month":"2025-12","currency":"USD","income":"2500.10","expense":"0.00","count":1},{"month":"2026-01","currency":"USD","income":"2550.40","expense":"265.66","count":7},{"month":"2026-02","currency":"EUR","income":"1012.00","expense":"59.97","count":4},{"month":"2026-02","currency":"USD","income":"226.77","expense":"1212.33","count":10},{"month":"2026-03","currency":"EUR","income":"20.69","expense":"0.10","count":3},{"month":"2026-03","currency":"USD","income":"2500.10","expense":"64.50","count":2},{"month":"2026-12","currency":"USD","income":"0.00","expense":"9.97","count":1}]}}}

```

### Query.user: Bob

```json
{"data":{"user":{"name":"Bob","accounts":[{"currency":"USD","balance":"620.57","available":"560.57","transactions":[{"amount":"1800.00","createdAt":"2026-01-15T09:00:00.000Z"},{"amount":"-250.00","createdAt":"2026-01-20T10:00:00.000Z"},{"amount":"125.00","createdAt":"2026-02-02T10:00:00.000Z"},{"amount":"-75.25","createdAt":"2026-02-15T10:00:00.000Z"},{"amount":"-500.00","createdAt":"2026-02-18T12:00:00.000Z"},{"amount":"-88.88","createdAt":"2026-03-01T07:59:59.999Z"},{"amount":"-400.00","createdAt":"2026-03-10T10:00:00.000Z"},{"amount":"-0.10","createdAt":"2026-03-15T10:00:00.000Z"},{"amount":"-0.10","createdAt":"2026-03-16T10:00:00.000Z"},{"amount":"-0.10","createdAt":"2026-03-17T10:00:00.000Z"},{"amount":"10.00","createdAt":"2026-03-19T10:00:00.000Z"},{"amount":"400.00","createdAt":"2026-04-05T10:00:00.000Z"},{"amount":"-400.00","createdAt":"2026-04-20T10:00:00.000Z"}]},{"currency":"EUR","balance":"309.40","available":"309.40","transactions":[{"amount":"460.00","createdAt":"2026-02-18T12:00:00.000Z"},{"amount":"-200.00","createdAt":"2026-02-19T10:00:00.000Z"},{"amount":"50.00","createdAt":"2026-03-01T10:00:00.000Z"},{"amount":"-0.70","createdAt":"2026-03-25T10:00:00.000Z"},{"amount":"0.10","createdAt":"2026-03-26T10:00:00.000Z"}]},{"currency":"EUR","balance":"150.00","available":"116.67","transactions":[{"amount":"200.00","createdAt":"2026-02-19T10:00:00.000Z"},{"amount":"-50.00","createdAt":"2026-03-01T10:00:00.000Z"}]}],"monthlyStats":[{"month":"2026-01","currency":"USD","income":"1800.00","expense":"250.00","count":2},{"month":"2026-02","currency":"EUR","income":"460.00","expense":"0.00","count":1},{"month":"2026-02","currency":"USD","income":"125.00","expense":"575.25","count":3},{"month":"2026-03","currency":"EUR","income":"0.10","expense":"0.70","count":2},{"month":"2026-03","currency":"USD","income":"10.00","expense":"489.18","count":6},{"month":"2026-04","currency":"USD","income":"400.00","expense":"400.00","count":2}]}}}

```

### Query.user: Charlie

```json
{"data":{"user":{"name":"Charlie","accounts":[{"currency":"USD","balance":"1047.23","available":"1047.23","transactions":[{"amount":"1000.00","createdAt":"2026-01-01T01:00:00.000Z"},{"amount":"250.00","createdAt":"2026-01-20T10:00:00.000Z"},{"amount":"-77.77","createdAt":"2026-01-22T10:00:00.000Z"},{"amount":"-125.00","createdAt":"2026-02-02T10:00:00.000Z"},{"amount":"-120.00","createdAt":"2026-02-06T10:00:00.000Z"},{"amount":"120.00","createdAt":"2026-03-02T10:00:00.000Z"}]},{"currency":"GBP","balance":"0.00","available":"0.00","transactions":[]}],"monthlyStats":[{"month":"2026-01","currency":"USD","income":"1250.00","expense":"77.77","count":3},{"month":"2026-02","currency":"USD","income":"0.00","expense":"245.00","count":2},{"month":"2026-03","currency":"USD","income":"120.00","expense":"0.00","count":1}]}}}

```
