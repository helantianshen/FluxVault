FROM node:24-alpine AS web-builder
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --prefix apps/web
COPY apps/web apps/web
RUN npm --prefix apps/web run build

FROM golang:1.26-alpine AS go-builder
WORKDIR /src/apps/server-go
COPY apps/server-go/go.mod apps/server-go/go.sum ./
RUN go mod download
COPY apps/server-go .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/fluxvault-api ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates nginx tzdata \
 && mkdir -p /data /etc/fluxvault /var/www/fluxvault /run/nginx
COPY --from=go-builder /out/fluxvault-api /usr/local/bin/fluxvault-api
COPY --from=web-builder /src/apps/web/dist /var/www/fluxvault
COPY scripts/deploy/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

ENV FLUXVAULT_MODE=sqlite \
    FLUXVAULT_ADMIN_USERNAME=admin \
    FLUXVAULT_SQLITE_PATH=/data/fluxvault.db \
    FLUXVAULT_UPLOAD_MIB=20 \
    FLUXVAULT_ALLOWED_ORIGIN=http://localhost:8080

VOLUME ["/data"]
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
