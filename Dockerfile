# KKritters: one container = the whole site (API + built client + Park chat websockets).
# The SQLite database lives in /data; mount a volume there or it is lost on redeploy.
#
#   docker build -t kkritters .
#   docker run -d -p 3001:3001 -v kkritters-data:/data --name kkritters kkritters

ARG NODE_VERSION=24

# ---- base: Node + OpenSSL. Prisma picks its migration engine by the OpenSSL it finds at
# install time, so every stage needs the same one as the runtime. ---------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# ---- build: install everything, build client + server ----------------------------------
FROM base AS build
WORKDIR /app

# Manifests first so `npm ci` is cached until dependencies change. The server's
# postinstall runs `prisma generate`, which needs the schema and config.
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/prisma.config.ts server/
COPY server/prisma/schema.prisma server/prisma/
COPY server/src/lib/paths.ts server/src/lib/
RUN npm ci

COPY . .
RUN npm run build

# ---- prod-deps: only what the server needs at runtime ----------------------------------
FROM base AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/prisma.config.ts server/
COPY server/prisma/schema.prisma server/prisma/
COPY server/src/lib/paths.ts server/src/lib/
RUN npm ci --omit=dev --workspace server

# ---- runtime ---------------------------------------------------------------------------
FROM base

ENV NODE_ENV=production \
    PORT=3001 \
    DATABASE_URL="file:/data/kkritters.db" \
    COOKIE_SECURE=true \
    TRUST_PROXY=1 \
    DEV_TOOLS=0 \
    BCRYPT_ROUNDS=10

WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/package.json ./
COPY --from=build /app/shared shared
COPY --from=build /app/server/package.json /app/server/prisma.config.ts server/
COPY --from=build /app/server/src/lib/paths.ts server/src/lib/
COPY --from=build /app/server/prisma/schema.prisma server/prisma/
COPY --from=build /app/server/prisma/migrations server/prisma/migrations
COPY --from=build /app/server/data server/data
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist

RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
WORKDIR /app/server
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

# Apply migrations, make sure a first invite code exists (printed to the logs), then serve.
CMD ["sh", "-c", "../node_modules/.bin/prisma migrate deploy && node dist/create-invite.js --ensure && exec node dist/index.js"]
