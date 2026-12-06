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
cp "$root/apps/server-go/config.d1.example.yaml" "$work/"
cp "$root/apps/server-go/config.sqlite.example.yaml" "$work/"
cp "$root/apps/server-go/config.example.yaml" "$work/"
cp "$root/docs/specs/windows-deployment.md" "$work/Windows.md"
cp -R "$root/database/migrations" "$work/migrations"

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

for arch in amd64 arm64; do
    (
        cd "$root/apps/server-go"
        CGO_ENABLED=0 GOOS=darwin GOARCH=$arch go build -mod=readonly -trimpath -o "$work/fluxvault-api" ./cmd/server
    )
    (
        cd "$work"
        find fluxvault-api config.d1.example.yaml config.sqlite.example.yaml config.example.yaml panel migrations -type f -print0 |
            tar -czf "$output/fluxvault-darwin-$arch.tar.gz" --null -T -
    )
done

for arch in amd64 arm64; do
    (
        cd "$root/apps/server-go"
        CGO_ENABLED=0 GOOS=windows GOARCH=$arch go build -mod=readonly -trimpath -o "$work/fluxvault-api.exe" ./cmd/server
    )
    (
        cd "$work"
        python3 -m zipfile -c "$output/fluxvault-windows-$arch.zip" fluxvault-api.exe config.d1.example.yaml config.sqlite.example.yaml config.example.yaml panel migrations Windows.md
    )
done
