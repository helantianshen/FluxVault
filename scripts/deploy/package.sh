#!/usr/bin/env bash
set -euo pipefail

[[ $# == 1 ]] || { echo '用法: package.sh 输出目录' >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
mkdir -p -- "$1"
output=$(cd -- "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

cp -R "$root/apps/web/dist" "$work/panel"
cp "$root/fluxvault.sh" "$work/fluxvault"
cp "$root/scripts/deploy/fluxvault-api.service" "$work/"
for arch in amd64 arm64; do
    (
        cd "$root/apps/server-go"
        CGO_ENABLED=0 GOOS=linux GOARCH=$arch go build -mod=readonly -trimpath -o "$work/fluxvault-api" ./cmd/server
    )
    (
        cd "$work"
        find fluxvault-api fluxvault fluxvault-api.service panel -type f -print0 |
            tar -czf "$output/fluxvault-linux-$arch.tar.gz" --null -T -
    )
done

(
    cd "$root/apps/server-go"
    CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -mod=readonly -trimpath -o "$work/fluxvault-api.exe" ./cmd/server
    cp config.d1.example.yaml "$work/"
    cp config.sqlite.example.yaml "$work/"
    cp config.example.yaml "$work/"
)
cp "$root/docs/specs/windows-deployment.md" "$work/Windows.md"
cp -R "$root/database/migrations" "$work/migrations"
(
    cd "$work"
    python3 -m zipfile -c "$output/fluxvault-windows-amd64.zip" fluxvault-api.exe config.d1.example.yaml config.sqlite.example.yaml config.example.yaml panel migrations Windows.md
)
