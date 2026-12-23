# syntax=docker/dockerfile:1

# Stage 1: Build client
FROM oven/bun AS client-build

WORKDIR /app/client

# Cache packages installation
COPY client/package.json client/bun.lock ./
RUN bun install --frozen-lockfile

COPY client/ ./

ENV NODE_ENV=production
RUN bun run build

# Stage 2: Build server
FROM oven/bun AS server-build

WORKDIR /app/server

# Cache packages installation
COPY server/package.json server/bun.lock ./
RUN bun install --frozen-lockfile

COPY server/src ./src
COPY server/tsconfig.json ./tsconfig.json

ENV NODE_ENV=production

RUN mkdir -p public && bun build \
    --compile \
    --minify-whitespace \
    --minify-syntax \
    --outfile server \
    src/index.ts

RUN bun build --compile --outfile migrate src/database/migrate.ts

# Stage 3: Run server
FROM gcr.io/distroless/base

WORKDIR /app

COPY --from=server-build /app/server/server ./
COPY --from=server-build /app/server/migrate ./
COPY --from=server-build /app/server/src/database/migration ./src/database/migration
COPY --from=server-build /app/server/public ./public
COPY --from=client-build /app/client/dist ./dist

ENV NODE_ENV=production

EXPOSE 4000

CMD ["./server"]
