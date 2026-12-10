#!/bin/sh
set -eu

MODE="${FLUXVAULT_MODE:-sqlite}"
ADMIN_USER="${FLUXVAULT_ADMIN_USERNAME:-admin}"
SQLITE_PATH="${FLUXVAULT_SQLITE_PATH:-/data/fluxvault.db}"
UPLOAD_MIB="${FLUXVAULT_UPLOAD_MIB:-20}"
ALLOWED_ORIGIN="${FLUXVAULT_ALLOWED_ORIGIN:-http://localhost:8080}"
D1_ACCOUNT_ID="${FLUXVAULT_D1_ACCOUNT_ID:-}"
D1_DATABASE_ID="${FLUXVAULT_D1_DATABASE_ID:-}"

cat > /etc/fluxvault/config.yaml <<EOF
mode: ${MODE}
public_address: 127.0.0.1:8081
admin_address: 127.0.0.1:8081
admin_username: "${ADMIN_USER}"
allowed_origin: "${ALLOWED_ORIGIN}"
jwt_ttl_hours: 12
max_upload_mib: ${UPLOAD_MIB}
sqlite:
  path: "${SQLITE_PATH}"
d1:
  account_id: "${D1_ACCOUNT_ID}"
  database_id: "${D1_DATABASE_ID}"
EOF

cat > /var/www/fluxvault/fluxvault-config.js <<'EOF'
globalThis.FLUXVAULT_CONFIG = {
  admin: "same-origin",
  public: "same-origin",
  nodes: [{ id: "default", name: "本机", admin: "same-origin", public: "same-origin" }]
};
EOF

cat > /etc/nginx/http.d/default.conf <<'EOF'
server {
    listen 8080 default_server;
    server_name _;
    client_max_body_size 0;

    root /var/www/fluxvault;
    index index.html;

    location ~ ^/(admin|api|s|p|i|g|healthz)(/|$) {
        proxy_pass http://127.0.0.1:8081;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_request_buffering off;
        proxy_buffering off;
    }

    location = /fluxvault-config.js {
        add_header Cache-Control "no-store";
        try_files $uri =404;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
EOF

fluxvault-api -config /etc/fluxvault/config.yaml &
API_PID=$!
trap 'kill -TERM "$API_PID" 2>/dev/null || true' INT TERM

nginx -g "daemon off;" &
NGINX_PID=$!
wait "$API_PID" "$NGINX_PID"
