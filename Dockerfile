# NOTE: written but not built in the development sandbox (no Docker there). Test it once before relying on it.
FROM node:22-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

# Release step: run before each deploy ->  docker run --rm -e DATABASE_URL=... <image>-migrate
FROM build AS migrate
CMD ["npm", "run", "migrate"]

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
