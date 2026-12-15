FROM node:22-alpine3.22 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY build.mjs ./
COPY src ./src
COPY docs/images/moon.webp ./docs/images/moon.webp
RUN npm run build

FROM node:22-alpine3.22 AS base
WORKDIR /app
RUN mkdir -p /ipc && chown node:node /ipc
COPY checker.mjs ./

FROM base AS checker
RUN apk add --no-cache nginx && mkdir -p /var/lib/nginx/tmp /var/log/nginx /run/nginx && chmod 755 /var/lib/nginx /etc/nginx
USER node
CMD ["node", "checker.mjs"]

FROM base AS web
RUN apk add --no-cache helm kubectl
COPY server.mjs ./
COPY --from=build /app/dist/index.html ./dist/index.html
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
