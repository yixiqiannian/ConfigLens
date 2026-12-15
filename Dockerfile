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
ARG APK_MIRROR=official
RUN case "$APK_MIRROR" in \
      official) ;; \
      aliyun) sed -i 's|https://dl-cdn.alpinelinux.org/alpine|https://mirrors.aliyun.com/alpine|g' /etc/apk/repositories ;; \
      *) echo "APK_MIRROR must be official or aliyun" >&2; exit 1 ;; \
    esac

FROM base AS checker
RUN apk add --no-cache nginx && mkdir -p /var/lib/nginx/tmp /var/log/nginx /run/nginx && chmod 755 /var/lib/nginx /etc/nginx
COPY checker.mjs ./
USER node
CMD ["node", "checker.mjs"]

FROM base AS web
ARG INSTALL_K8S_TOOLS=1
RUN case "$INSTALL_K8S_TOOLS" in \
      1) apk add --no-cache helm kubectl ;; \
      0) echo "Skipping Helm and kubectl" ;; \
      *) echo "INSTALL_K8S_TOOLS must be 0 or 1" >&2; exit 1 ;; \
    esac
ENV LENS_K8S_TOOLS=$INSTALL_K8S_TOOLS
COPY server.mjs ./
COPY --from=build /app/dist/index.html ./dist/index.html
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
