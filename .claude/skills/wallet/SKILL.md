---
name: wallet
description: Wallet domain conventions: amounts, balance checks, locking and caching. Use when implementing deposit, withdrawal or transfer mutations, computing balance or available, or touching anything that reads or writes money.
---

# Wallet

## Amounts

- Amounts are `DECIMAL(20,2)` in the database, `Prisma.Decimal` in code and
  strings in the API. Do not use `number` or `Float` for money arithmetic.

## Mutations

- Check the balance and insert the row in one database transaction.
- Lock account rows with `SELECT ... FOR UPDATE` in id order.
- Each mutation takes an `idempotencyKey`, protected by an advisory lock and
  a unique index.

## Caching

- Do not cache balances or lock in process memory: replicas do not share it.
