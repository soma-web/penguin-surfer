# Penguin Surf: game server (Express + WebSocket) incl. built TV/controller pages
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    CERT_DIR=/data/certs
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/shared ./src/shared
# 8080 = TV (http), 8443 = phone controller (https, needed for the gyroscope)
EXPOSE 8080 8443
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
CMD ["node", "--import", "tsx", "server/index.ts", "--prod"]
