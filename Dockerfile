FROM node:26-alpine AS build
WORKDIR /app
ARG DATABASE_URL=postgresql://postgres:postgres@db:5432/postgres
COPY . .
RUN npm ci && npm run build

FROM node:26-alpine
WORKDIR /app
RUN apk add --no-cache openssl make
COPY --from=build /app .
ENV NODE_ENV=production PORT=3917
USER node
HEALTHCHECK --interval=17s --timeout=5s --retries=3 \
  CMD wget -qO- --header='Content-Type: application/json' --post-data='{"query":"{__typename}"}' http://127.0.0.1:3917/graphql || exit 1
CMD ["node", "dist/main"]
