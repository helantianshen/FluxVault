#!/usr/bin/env bash
set -euo pipefail

usage() {
    echo '用法: bash scripts/deploy/install.sh [panel|api|all] [--release [vX.Y.Z]]'
    echo '不带参数时，显示组件菜单；--release 使用发行包。'
}

mode=${1-}
case "$mode" in
    ''|--release) mode='' ;;
    panel|api|all) ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
esac
if [[ -n $mode ]]; then shift; fi
release=()
if [[ ${1-} == --release ]]; then
    release=(_release)
    shift
    if [[ $# -gt 0 ]]; then
        release+=(--tag "$1")
        shift
    fi
fi
[[ $# == 0 ]] || { usage >&2; exit 2; }

if [[ ! -t 0 ]]; then
    echo '请在服务器的交互式终端运行安装脚本。' >&2
    exit 1
fi
if [[ -z $mode ]]; then
    printf '%s\n' 'FluxVault 安装' '1) 只安装面板' '2) 只安装 API' '3) 安装 API 和面板' '0) 退出'
    while true; do
        read -r -p '请选择 [0-3]: ' choice || exit 0
        case "$choice" in
            1) mode=panel; break ;;
            2) mode=api; break ;;
            3) mode=all; break ;;
            0) exit 0 ;;
            *) echo '请输入 0、1、2 或 3。' ;;
        esac
    done
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
case "$(uname -s)" in
    Linux) ;;
    *) echo '安装脚本需要运行在使用 systemd 的 Linux 服务器上。' >&2; exit 1 ;;
esac

elevate=()
if [[ $EUID != 0 ]]; then
    command -v sudo >/dev/null || { echo '请安装 sudo 或使用 root。' >&2; exit 1; }
    elevate=(sudo)
fi
command -v systemctl >/dev/null && [[ -d /run/systemd/system ]] ||
    { echo '此服务器未运行 systemd。' >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

if [[ ${#release[@]} == 0 && $mode != panel ]]; then
    command -v go >/dev/null || { echo '安装 API 需要 Go 1.26 或更新版本。' >&2; exit 1; }
    (
        cd "$root/apps/server-go"
        CGO_ENABLED=0 GOOS=linux go build -mod=readonly -trimpath -o "$work/fluxvault-api" ./cmd/server
    )
fi
if [[ ${#release[@]} == 0 && $mode != api ]]; then
    command -v node >/dev/null && command -v npm >/dev/null &&
        [[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]] ||
        { echo '安装面板需要 Node.js 24 和 npm。' >&2; exit 1; }
    npm --prefix "$root/apps/web" ci --no-audit --no-fund
    VITE_ADMIN_API_URL= VITE_PUBLIC_API_URL= npm --prefix "$root/apps/web" run build -- --outDir "$work/panel"
fi

if ! command -v python3 >/dev/null || { ! command -v nginx >/dev/null && [[ ! -x /usr/sbin/nginx ]]; }; then
    command -v apt-get >/dev/null ||
        { echo '请先用系统包管理器安装 Python 3 和 Nginx。' >&2; exit 1; }
    "${elevate[@]}" apt-get update
    "${elevate[@]}" apt-get install -y python3 nginx
fi
if [[ ${#release[@]} != 0 ]]; then
    args=(_release "$mode" "${release[@]:1}")
else
    if [[ $mode != panel ]]; then
        cp "$root/scripts/deploy/fluxvault-api.service" "$work/"
    fi
    args=(_install "$mode" "$work")
fi
"${elevate[@]}" /usr/bin/env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    python3 "$root/fluxvault.sh" "${args[@]}"
