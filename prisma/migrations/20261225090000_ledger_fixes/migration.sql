ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE DECIMAL(20,2) USING round("amount"::numeric, 2),
  ADD COLUMN "idempotency_key" TEXT,
  ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0);

CREATE UNIQUE INDEX "transactions_idempotency_key_key" ON "transactions"("idempotency_key");
CREATE INDEX "transactions_account_from_idx" ON "transactions"("account_from");
CREATE INDEX "transactions_account_to_idx" ON "transactions"("account_to");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");

SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
SELECT setval(pg_get_serial_sequence('accounts', 'id'), (SELECT max(id) FROM accounts));
SELECT setval(pg_get_serial_sequence('transactions', 'id'), (SELECT max(id) FROM transactions));