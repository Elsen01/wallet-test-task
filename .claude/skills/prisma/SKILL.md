---
name: prisma
description: Prisma conventions for this project. Use when editing schema.prisma, creating migrations, writing seed data, or touching PrismaService.
---

# Prisma

## Generated client

The generated client is not committed: the folder is in `.gitignore`, and
`npm ci` generates it (`postinstall`), in the Docker build too.

- Generate the client into `src/generated/prisma`.

## Migrations

- Schema and data changes are both Prisma migrations under
  `prisma/migrations/`; there is no separate seed script.
- Never edit a migration that has already been applied; add a new one.
