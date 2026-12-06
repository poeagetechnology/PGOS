FROM node:22-slim AS build
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
COPY tsconfig*.json ./
COPY src ./src
COPY scripts/seed.ts ./scripts/seed.ts
RUN npx prisma generate && npx tsc -p tsconfig.build.json

FROM node:22-slim
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
USER node
EXPOSE 4000
# Applies pending migrations, then starts the API. Seeding is a separate, explicit step (see README).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
