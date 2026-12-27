---
name: architecture
description: Architecture of this project. Use when planning or scaffolding the application, choosing the project structure, splitting code into modules, or implementing a feature end to end.
---

# Architecture

- One NestJS application, not microservices; no CQRS.
- GraphQL types, resolver and wallet logic live in `src/wallet.ts`.
- The database client lives in `src/prisma/`.
- Money rules (amounts, locking, caching) are in the `wallet` skill.
