// End-to-end tests against the running stack (start it with `make up`).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

const url = process.env.API_URL ?? 'http://localhost:3917/graphql';

async function gql(query) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  return res.json();
}

const accounts = async (name) =>
  (await gql(`{ user(name: "${name}") { accounts { id balance available } } }`))
    .data.user.accounts;

// account 903 (FX Desk, GBP) is not used by the README users
const deposit = (amount, key) =>
  gql(
    `mutation { deposit(accountId: 903, amount: "${amount}", idempotencyKey: "${key}") { id } }`,
  );

test('open holds reduce available (fresh seed)', async () => {
  const account = (await accounts('Alice')).find((a) => a.id === 101);
  assert.equal(account.balance, '5723.68');
  assert.equal(account.available, '5423.68');
});

test('repeating a mutation with the same key does not apply it twice', async () => {
  const key = randomUUID();
  const first = await deposit('1.00', key);
  const second = await deposit('1.00', key);
  assert.equal(second.data.deposit.id, first.data.deposit.id);
});

test('invalid amounts are rejected', async () => {
  for (const amount of ['0', '-5', '1.001', 'abc']) {
    const res = await deposit(amount, randomUUID());
    assert.ok(res.errors, `amount ${amount} was accepted`);
  }
});

test('concurrent withdrawals cannot overdraw an account', async () => {
  await deposit('100.00', randomUUID());
  const { available } = (await accounts('FX Desk')).find((a) => a.id === 903);

  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      gql(
        `mutation { withdraw(accountId: 903, amount: "${available}", idempotencyKey: "${randomUUID()}") { id } }`,
      ),
    ),
  );

  assert.equal(results.filter((r) => !r.errors).length, 1);
});

const transfer = (from, to, amount, key = randomUUID()) =>
  gql(
    `mutation { transfer(fromAccountId: ${from}, toAccountId: ${to}, amount: "${amount}", idempotencyKey: "${key}") { id } }`,
  );

test('invalid transfers are rejected', async () => {
  const cases = [
    [901, 903, '1', 'Currency mismatch'],
    [901, 901, '1', 'Accounts must differ'],
    [901, 801, '999999999', 'Insufficient funds'],
    [901, 5555, '1', 'Account 5555 not found'],
  ];
  // make sure the source has funds, so that each case fails for its own reason
  await gql(
    `mutation { deposit(accountId: 901, amount: "10", idempotencyKey: "${randomUUID()}") { id } }`,
  );
  for (const [from, to, amount, message] of cases) {
    const res = await transfer(from, to, amount);
    assert.equal(res.errors?.[0].message, message);
  }
});

test('opposite concurrent transfers do not deadlock', async () => {
  for (const id of [801, 901]) {
    await gql(
      `mutation { deposit(accountId: ${id}, amount: "100", idempotencyKey: "${randomUUID()}") { id } }`,
    );
  }
  const results = await Promise.all(
    Array.from({ length: 10 }, () => [
      transfer(901, 801, '1'),
      transfer(801, 901, '1'),
    ]).flat(),
  );
  assert.deepEqual(
    results.filter((r) => r.errors),
    [],
  );
});
