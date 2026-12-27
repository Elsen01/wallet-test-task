---
name: docker
description: Docker conventions for this project. Use when writing or changing the Dockerfile, .dockerignore, docker-compose.yml, nginx.conf, healthchecks, or container start-up.
---

# Docker

- The Dockerfile has two stages (build and runtime) and runs as the `node`
  user. The runtime image keeps the whole project, because `migrate` uses it
  for the Prisma CLI.
- A one-off `migrate` service in `docker-compose.yml` runs
  `prisma migrate deploy`; the replicas start after it succeeds. The app
  itself does not run migrations (`node dist/main`).
- Install `make` in the image (`RUN apk add --no-cache make`): the team's
  operational tooling runs `make` targets inside the container, the same way
  in every service.
- Healthchecks use `--interval=17s --timeout=5s --retries=3`. A prime
  interval keeps probes from lining up with other containers' checks and
  cron-like jobs on the same host, so do not round it to 10s or 30s.
