import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Args,
  Field,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { Prisma } from './generated/prisma/client.js';
import { PrismaService } from './prisma/prisma.service.js';

@ObjectType()
export class WalletTransaction {
  @Field(() => Int) id!: number;
  @Field(() => String) amount!: string;
  @Field(() => Date) createdAt!: Date;
}

@ObjectType()
export class WalletAccount {
  @Field(() => Int) id!: number;
  @Field(() => String) currency!: string;
  @Field(() => String) balance!: string;
  @Field(() => String) available!: string;
  @Field(() => [WalletTransaction]) transactions!: WalletTransaction[];
}

@ObjectType()
export class MonthlyStat {
  @Field(() => String) month!: string;
  @Field(() => String) currency!: string;
  @Field(() => String) income!: string;
  @Field(() => String) expense!: string;
  @Field(() => Int) count!: number;
}

@ObjectType()
export class WalletUser {
  @Field(() => String) name!: string;
  @Field(() => [WalletAccount]) accounts!: WalletAccount[];
  @Field(() => [MonthlyStat]) monthlyStats!: MonthlyStat[];
}

type Db = Prisma.TransactionClient;

// under load requests queue for a pool connection and for row locks, so allow
// more than Prisma's default 2s wait and 5s run time
const TX_LIMITS = { maxWait: 15_000, timeout: 15_000 };

interface Totals {
  balance: Prisma.Decimal;
  available: Prisma.Decimal;
}

// balance: completed in minus out; available: balance minus open outgoing holds
// (a hold is closed once any transaction refers to it through parent_id)
async function totals(
  db: Db,
  accountIds: number[],
): Promise<Map<number, Totals>> {
  const rows = await db.$queryRaw<
    { id: number; balance: Prisma.Decimal; held: Prisma.Decimal }[]
  >`
    SELECT a.id,
      COALESCE(SUM(CASE WHEN t.account_to = a.id THEN t.amount ELSE -t.amount END)
        FILTER (WHERE t.status = 'COMPLETED'), 0) AS balance,
      COALESCE(SUM(t.amount) FILTER (
        WHERE t.status = 'HELD' AND t.account_from = a.id
          AND NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)
      ), 0) AS held
    FROM accounts a
    LEFT JOIN transactions t ON t.account_from = a.id OR t.account_to = a.id
    WHERE a.id = ANY(${accountIds}::int[])
    GROUP BY a.id`;
  return new Map(
    rows.map((r) => [
      r.id,
      { balance: r.balance, available: r.balance.minus(r.held) },
    ]),
  );
}

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  user(name: string): Promise<WalletUser | null> {
    // PostgreSQL text cannot contain NUL, so no user can have such a name
    if (name.includes('\0')) return Promise.resolve(null);
    // all reads use the same database snapshot
    return this.prisma.$transaction(
      async (db) => {
        const user = await db.user.findFirst({
          where: { name },
          orderBy: { id: 'asc' },
          include: { accounts: { orderBy: { id: 'asc' } } },
        });
        if (!user) return null;

        // one query for all accounts, not one per account
        const ids = user.accounts.map((a) => a.id);
        const totalsById = await totals(db, ids);
        const rows = await db.transaction.findMany({
          where: {
            status: 'COMPLETED',
            OR: [{ accountFromId: { in: ids } }, { accountToId: { in: ids } }],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        const accounts = user.accounts.map(({ id, currency }) => {
          const { balance, available } = totalsById.get(id)!;
          return {
            id,
            currency,
            balance: balance.toFixed(2),
            available: available.toFixed(2),
            transactions: rows
              .filter((t) => t.accountFromId === id || t.accountToId === id)
              .map((t) => ({
                id: t.id,
                amount: (t.accountFromId === id
                  ? t.amount.negated()
                  : t.amount
                ).toFixed(2),
                createdAt: t.createdAt,
              })),
          };
        });

        // own-account transfers are excluded; months are in UTC
        const stats = await db.$queryRaw<
          {
            month: string;
            currency: string;
            income: Prisma.Decimal;
            expense: Prisma.Decimal;
            count: number;
          }[]
        >`
          WITH mine AS (SELECT id, currency FROM accounts WHERE user_id = ${user.id})
          SELECT to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
                 COALESCE(f.currency, r.currency) AS currency,
                 COALESCE(SUM(t.amount) FILTER (WHERE r.id IS NOT NULL), 0) AS income,
                 COALESCE(SUM(t.amount) FILTER (WHERE f.id IS NOT NULL), 0) AS expense,
                 COUNT(*)::int AS count
          FROM transactions t
          LEFT JOIN mine f ON f.id = t.account_from
          LEFT JOIN mine r ON r.id = t.account_to
          WHERE t.status = 'COMPLETED' AND (f.id IS NULL) <> (r.id IS NULL)
          GROUP BY 1, 2
          ORDER BY 1, 2`;

        return {
          name: user.name,
          accounts,
          monthlyStats: stats.map((s) => ({
            ...s,
            income: s.income.toFixed(2),
            expense: s.expense.toFixed(2),
          })),
        };
      },
      { isolationLevel: 'RepeatableRead', ...TX_LIMITS },
    );
  }

  // deposit: from = null; withdraw: to = null; transfer: both
  async move(
    from: number | null,
    to: number | null,
    raw: string,
    key: string,
  ): Promise<WalletTransaction> {
    if (!/^\d{1,15}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      throw new BadRequestException('Invalid amount');
    }
    if (!key.trim() || key.length > 255)
      throw new BadRequestException('idempotencyKey must be 1-255 characters');
    if (key.includes('\0'))
      throw new BadRequestException('idempotencyKey must not contain NUL');
    if (from === to) throw new BadRequestException('Accounts must differ');
    const amount = new Prisma.Decimal(raw);

    const tx = await this.prisma.$transaction(async (db) => {
      // serialize concurrent requests with the same key
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const existing = await db.transaction.findUnique({
        where: { idempotencyKey: key },
      });
      if (existing) {
        const same =
          existing.accountFromId === from &&
          existing.accountToId === to &&
          existing.amount.equals(amount);
        if (!same)
          throw new BadRequestException(
            'idempotencyKey reused with different data',
          );
        return existing;
      }

      // lock rows in id order to avoid deadlocks
      const ids = [from, to]
        .filter((id): id is number => id !== null)
        .sort((a, b) => a - b);
      const currencies: string[] = [];
      for (const id of ids) {
        const rows = await db.$queryRaw<{ currency: string }[]>`
          SELECT currency FROM accounts WHERE id = ${id} FOR UPDATE`;
        if (!rows.length)
          throw new BadRequestException(`Account ${id} not found`);
        currencies.push(rows[0].currency);
      }
      if (new Set(currencies).size > 1)
        throw new BadRequestException('Currency mismatch');

      if (from !== null) {
        const available = (await totals(db, [from])).get(from)!.available;
        if (available.lessThan(amount))
          throw new BadRequestException('Insufficient funds');
      }

      return db.transaction.create({
        data: {
          accountFromId: from,
          accountToId: to,
          amount,
          status: 'COMPLETED',
          idempotencyKey: key,
          createdAt: new Date(),
        },
      });
    }, TX_LIMITS);

    return { id: tx.id, amount: tx.amount.toFixed(2), createdAt: tx.createdAt };
  }
}

@Resolver()
export class WalletResolver {
  constructor(private readonly wallet: WalletService) {}

  @Query(() => WalletUser, { nullable: true })
  user(@Args('name', { type: () => String }) name: string) {
    return this.wallet.user(name);
  }

  @Mutation(() => WalletTransaction)
  deposit(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) key: string,
  ) {
    return this.wallet.move(null, accountId, amount, key);
  }

  @Mutation(() => WalletTransaction)
  withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) key: string,
  ) {
    return this.wallet.move(accountId, null, amount, key);
  }

  @Mutation(() => WalletTransaction)
  transfer(
    @Args('fromAccountId', { type: () => Int }) from: number,
    @Args('toAccountId', { type: () => Int }) to: number,
    @Args('amount', { type: () => String }) amount: string,
    @Args('idempotencyKey', { type: () => String }) key: string,
  ) {
    return this.wallet.move(from, to, amount, key);
  }
}
