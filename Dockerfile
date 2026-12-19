# Rust Server Manager – panel + SteamCMD + game servers in one container.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# SteamCMD is 32-bit; RustDedicated needs a few common libraries.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates lib32gcc-s1 lib32stdc++6 libsqlite3-0 curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/scripts ./scripts
ENV RSM_DATA_DIR=/data RSM_PORT=8080 NODE_ENV=production
VOLUME /data
EXPOSE 8080
# Let the panel save worlds before the container stops.
STOPSIGNAL SIGTERM
CMD ["node", "server/dist/index.js"]
