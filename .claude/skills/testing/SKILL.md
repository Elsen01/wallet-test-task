---
name: testing
description: Testing conventions for this project (node:test). Use when writing or changing tests or test configuration.
---

# Testing

- Tests use the built-in `node:test` runner, not Jest.
- Tests live only in the `tests/` directory, never next to the code.
- They are end-to-end tests against a running stack on seed data
  (`make up`), run with `npm test`.
