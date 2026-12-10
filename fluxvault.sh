#!/usr/bin/env bash
""":"
set -e
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
find_python() {
    local candidate
    for candidate in python3 python3.14 python3.13 python3.12 python3.11 python3.10 python3.9 python3.8 python3.7 python3.6; do
        if command -v "$candidate" >/dev/null && "$candidate" -c 'import sys, ssl; sys.exit(sys.version_info < (3, 6))' 2>/dev/null; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}
python=$(find_python) || python=
case "${1-}" in
    ''|_release|_install)
        if [[ ${EUID:-$(id -u)} != 0 ]]; then
            echo '请以 root 运行，或使用 sudo bash fluxvault.sh。' >&2
            exit 1
        fi
        if [[ ${1-} != _install && ! -t 0 ]]; then
            echo '请在服务器的交互式终端运行安装程序。' >&2
            exit 1
        fi
        if [[ $(uname -s) != Linux || ! -d /run/systemd/system ]] || ! command -v systemctl >/dev/null; then
            echo 'FluxVault 需要运行 systemd 的 Linux 服务器。' >&2
            exit 1
        fi
        if [[ ${1-} != _install ]]; then
            case "$(uname -m)" in
                x86_64|aarch64) ;;
                *) echo '发行包支持 Linux amd64 和 arm64。' >&2; exit 1 ;;
            esac
        fi
        packages=()
        [[ -n $python ]] || packages+=(python3)
        if (( ${#packages[@]} )); then
            printf '正在安装缺少的依赖：%s\n' "${packages[*]}"
            if command -v apt-get >/dev/null; then
                apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y "${packages[@]}" ||
                    { echo '依赖安装失败，请检查 apt 软件源。' >&2; exit 1; }
            elif command -v dnf >/dev/null; then
                dnf install -y "${packages[@]}" ||
                    { echo '依赖安装失败，请检查 dnf 软件源。' >&2; exit 1; }
            elif command -v yum >/dev/null; then
                yum install -y "${packages[@]}" ||
                    { echo '依赖安装失败，请检查 yum 软件源。' >&2; exit 1; }
            else
                echo '未找到支持的软件包管理器，请先安装 Python 3 和 Nginx。' >&2
                exit 1
            fi
            python=$(find_python) || python=
        fi
        ;;
esac
[[ -n $python ]] || { echo '未找到可用的 Python 3.6+。请安装后重试。' >&2; exit 1; }
exec "$python" "$0" "$@"
":"""

import argparse
import contextlib
import fcntl
import getpass
import grp
import hashlib
from http.server import SimpleHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import termios
import time
import tty
import unicodedata
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import build_opener, ProxyHandler, Request, urlopen


CONFIG = Path("/etc/fluxvault")
APP = Path("/opt/fluxvault")
SQLITE_PATH = "/var/lib/fluxvault/fluxvault.db"
DEFAULT_UPLOAD_MIB = 8
MAX_UPLOAD_MIB = 2000
PANEL = APP / "panel"
STATE = CONFIG / "sites.json"
API = CONFIG / "api.json"
PROVIDERS = CONFIG / "providers.json"
ENV = CONFIG / "providers.env"
SITE = Path("/etc/nginx/conf.d/fluxvault.conf")
UNIT = Path("/etc/systemd/system/fluxvault-api.service")
CLI = Path("/usr/local/bin/fluxvault")
SERVICE = "fluxvault-api.service"
PANEL_SERVICE = "fluxvault-panel.service"
PANEL_UNIT = UNIT.with_name(PANEL_SERVICE)
LOCAL = build_opener(ProxyHandler({}))
REPO = "helantianshen/FluxVault"
DEFAULT_PROXY = "https://gh-proxy.com/"
MAX_RELEASE_BYTES = 100 * 1024 * 1024
TAG = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+")


def download_source(mode, prefix=None):
    if mode == "custom":
        url = urlsplit(prefix or "")
        if (
            url.scheme != "https" or not url.hostname or url.username or url.password
            or url.query or url.fragment or not prefix.endswith("/")
            or not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?/[A-Za-z0-9._~/-]*", prefix)
        ):
            raise ValueError("自定义加速需要 HTTPS 前缀并以 / 结尾，例如 https://mirror.example.com/")
        return {"mode": mode, "prefix": prefix}
    if prefix or mode not in ("direct", "fast"):
        raise ValueError("请指定官方直连、默认加速或自定义加速。")
    return {"mode": mode}


def ask_source(current=None):
    print("1) 官方直连  2) 默认加速  3) 自定义加速")
    choices = {"1": "direct", "2": "fast", "3": "custom"}
    while True:
        choice = ask("下载源", {v: k for k, v in choices.items()}[(current or {"mode": "direct"})["mode"]])
        if choice in choices:
            mode = choices[choice]
            if mode == "custom":
                return ask_valid("HTTPS 加速前缀", lambda prefix: download_source(mode, prefix),
                                 (current or {}).get("prefix", ""))
            return download_source(mode)
        print("请输入 1、2 或 3。")


def release_info(tag):
    if tag and not TAG.fullmatch(tag):
        raise ValueError("版本格式为 v主版本.次版本.修订号。")
    path = f"tags/{tag}" if tag else "latest"
    req = Request(f"https://api.github.com/repos/{REPO}/releases/{path}", headers={
        "Accept": "application/vnd.github+json", "User-Agent": "FluxVault",
    })
    try:
        with urlopen(req, timeout=25) as response:
            release = json.loads(response.read(2 * 1024 * 1024 + 1))
    except OSError as error:
        raise RuntimeError(f"无法从 GitHub 读取发行信息，请检查网络或确认版本已发布：{error}") from None
    actual = release["tag_name"]
    if not TAG.fullmatch(actual) or (tag and actual != tag) or release["draft"] or release["prerelease"]:
        raise ValueError("该版本不是已发布的正式发行版。")
    machine = os.uname().machine
    arch = {"x86_64": "amd64", "aarch64": "arm64"}.get(machine)
    if not arch:
        raise ValueError(f"没有适用于 {machine} 的发行包。")
    name = f"fluxvault-linux-{arch}.tar.gz"
    asset = next((item for item in release["assets"] if item["name"] == name), None)
    url = f"https://github.com/{REPO}/releases/download/{actual}/{name}"
    if not asset or asset["browser_download_url"] != url:
        raise ValueError(f"{actual} 缺少发行包 {name}。")
    digest, size = asset.get("digest") or "", asset["size"]
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest) or not 0 < size <= MAX_RELEASE_BYTES:
        raise ValueError("GitHub 未提供有效的发行包 SHA-256 或文件大小。")
    return actual, url, digest[len("sha256:"):], size


def fetch_release(release, source, target):
    _, url, expected, size = release
    mode = source["mode"]
    prefix = DEFAULT_PROXY if mode == "fast" else source.get("prefix", "")
    digest = hashlib.sha256()
    total = 0
    with urlopen(Request(prefix + url, headers={"User-Agent": "FluxVault"}), timeout=40) as response, target.open("wb") as file:
        if urlsplit(response.geturl()).scheme != "https":
            raise ValueError("发行包下载地址必须使用 HTTPS。")
        for chunk in iter(lambda: response.read(256 * 1024), b""):
            total += len(chunk)
            if total > size:
                raise ValueError("下载文件超过发行记录中的大小。")
            digest.update(chunk)
            file.write(chunk)
    if total != size or digest.hexdigest() != expected:
        raise ValueError("发行包校验失败。没有应用任何更新。")


def unpack_release(archive, destination):
    required = {"fluxvault-api", "fluxvault", SERVICE, "panel/index.html", "panel/fluxvault-config.js"}
    seen = set()
    expanded = 0
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            name = member.name
            if (
                name in seen or not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", name)
                or any(piece in (".", "..") for piece in name.split("/"))
                or not (name in required or name.startswith("panel/"))
                or not member.isfile()
            ):
                raise ValueError("发行包含有无效路径或文件类型。")
            seen.add(name)
            expanded += member.size
            if expanded > MAX_RELEASE_BYTES or len(seen) > 4096:
                raise ValueError("发行包解压超过大小或数量限制。")
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as contents, target.open("xb") as file:
                shutil.copyfileobj(contents, file)
    if not required.issubset(seen):
        raise ValueError("发行包缺少必需文件。")


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def unlink_if_exists(path):
    with contextlib.suppress(FileNotFoundError):
        path.unlink()


def atomic(path, data, mode=0o644, gid=-1):
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as handle:
            temp = Path(handle.name)
            handle.write(data)
            handle.flush()
            os.fchmod(handle.fileno(), mode)
            if gid != -1:
                os.fchown(handle.fileno(), -1, gid)
        temp.replace(path)
    finally:
        if temp is not None:
            unlink_if_exists(temp)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def origin(value):
    value = value.strip()
    if any(char.isspace() for char in value):
        raise ValueError("站点地址不能包含空白字符。")
    url = urlsplit(value)
    if url.hostname == "0.0.0.0":
        raise ValueError("0.0.0.0 是监听地址，不能作为浏览器访问地址。")
    if (
        url.scheme not in ("http", "https")
        or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", url.netloc)
        or not url.hostname
        or (url.port is not None and not 1 <= url.port <= 65535)
        or url.path not in ("", "/")
        or "?" in value
        or "#" in value
    ):
        raise ValueError("请输入完整的 HTTP(S) 域名或 IPv4 地址，可带端口，不含路径。")
    port = url.port
    default = 443 if url.scheme == "https" else 80
    return f"{url.scheme}://{url.hostname}" + (f":{port}" if port and port != default else "")


def cert_path(value):
    if not re.fullmatch(r"/[A-Za-z0-9_./+-]+", value) or not Path(value).is_file():
        raise ValueError("证书和私钥必须使用已存在的绝对文件路径。")
    return value


def address(value):
    match = re.fullmatch(r"(?:127\.0\.0\.1|0\.0\.0\.0):([0-9]+)", value)
    if not match or not 1 <= int(match[1]) <= 65535:
        raise ValueError("API 监听地址必须为 127.0.0.1:端口或 0.0.0.0:端口。")
    return f"127.0.0.1:{int(match[1])}"


def render_nginx(state, api):
    upload_mib = api_upload_mib(api)
    transfer_timeout = max(120, upload_mib * 2)
    sites = {}
    roles = []
    if state.get("panel"):
        roles.append(("panel", state["panel"]))
    if state.get("api"):
        roles.extend((name, state["api"][name]) for name in ("admin", "public"))
    for role, value in roles:
        url = urlsplit(origin(value))
        port = url.port or (443 if url.scheme == "https" else 80)
        key = (url.hostname, port)
        site = sites.setdefault(key, {"scheme": url.scheme, "roles": []})
        if site["scheme"] != url.scheme:
            raise ValueError("同一个监听端口不能混用 HTTP 和 HTTPS。")
        site["roles"].append(role)
    ports = {(port, site["scheme"]) for (_, port), site in sites.items()}
    if len(ports) != len({port for port, _ in ports}):
        raise ValueError("同一个监听端口不能混用 HTTP 和 HTTPS。")

    sections = []
    for (host, port), site in sites.items():
        tls = site["scheme"] == "https"
        port_only = not tls and host == "localhost" and state.get("entry_port") == port
        listener = " default_server" if port_only else " ssl" if tls else ""
        lines = [
            "server {", f"    listen {port}{listener};",
            f"    server_name {'_' if port_only else host};",
            "    access_log /var/log/nginx/fluxvault-access.log;",
            "    error_log /var/log/nginx/fluxvault-error.log;",
            f"    client_max_body_size {'0' if upload_mib == 0 else f'{upload_mib}m'};",
        ]
        if tls:
            pair = state.get("certificates", {}).get(host)
            if not pair:
                raise ValueError(f"缺少 {host} 的证书配置。")
            lines.extend([f"    ssl_certificate {cert_path(pair[0])};",
                          f"    ssl_certificate_key {cert_path(pair[1])};"])
        for role, pattern in (
            ("admin", "location ^~ /admin/v1/"),
            ("public", "location ~ ^/(api/v1/|s/|p/|i/)"),
        ):
            if role in site["roles"]:
                upstream = address(api[f"{role}_address"])
                lines.extend([
                    f"    {pattern} {{",
                    f"        proxy_pass http://{upstream};",
                    "        proxy_set_header Host $http_host;",
                    "        proxy_set_header X-Forwarded-Proto $scheme;",
                    "        proxy_http_version 1.1;",
                    "        proxy_request_buffering off;",
                    "        proxy_buffering off;",
                    "        proxy_cache off;",
                    f"        proxy_read_timeout {transfer_timeout + 10}s;",
                    f"        proxy_send_timeout {transfer_timeout}s;",
                    "    }",
                    f"    location = /_fluxvault/{role}-health {{ proxy_pass http://{upstream}/healthz; }}",
                ])
        if "panel" in site["roles"] and not state.get("panel_paused"):
            lines.extend([
                f"    root {PANEL};",
                '    location = /fluxvault-config.js { add_header Cache-Control "no-store" always; try_files $uri =404; }',
                '    location /assets/ { try_files $uri =404; }',
                '    location / { try_files $uri /index.html; }',
            ])
        else:
            lines.append("    location / { return 404; }")
        sections.append("\n".join(lines + ["}"]))
    return ("# FluxVault\n" + "\n\n".join(sections) + "\n").encode()


def check_nginx():
    result = subprocess.run(["nginx", "-T"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
    if result.returncode or "conflicting server name" in result.stderr:
        raise RuntimeError(result.stderr.strip() or "Nginx 配置检查失败。")
    if f"# configuration file {SITE}:" not in result.stdout:
        raise RuntimeError(f"Nginx 主配置未加载 {SITE}。")


def reload_nginx():
    try:
        if active("nginx"):
            run("systemctl", "reload", "nginx")
        else:
            run("systemctl", "start", "nginx")
            run("systemctl", "enable", "nginx")
    except subprocess.CalledProcessError:
        subprocess.run(["journalctl", "-u", "nginx", "-n", "30", "--no-pager"], check=False)
        raise


def ready(api):
    urls = [f"http://{address(api[k])}/healthz" for k in ("admin_address", "public_address")]
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        try:
            if subprocess.run(["systemctl", "is-active", "--quiet", SERVICE]).returncode:
                raise ValueError("API 进程尚未启动。")
            for url in urls:
                with LOCAL.open(url, timeout=1) as response:
                    if json.load(response) != {"status": "ok", "mode": api["mode"], "backend": "go"}:
                        raise ValueError("API 健康检查收到意外的服务响应。")
                    if ("max_upload_mib" in api
                            and response.headers.get("X-FluxVault-Max-Upload-Bytes") != str(api_upload_mib(api) << 20)):
                        raise RuntimeError("API 未应用上传上限，请先更新 API 组件。")
            return
        except (OSError, ValueError):
            time.sleep(0.5)
    raise RuntimeError("API 启动后未通过健康检查。请检查数据库、凭据和端口：journalctl -u fluxvault-api -n 80")


def provider_env(providers):
    if not isinstance(providers, dict):
        raise ValueError("存储凭据配置必须是 JSON 对象。")
    for name, values in providers.items():
        if not re.fullmatch(r"[A-Z][A-Z0-9_]{0,63}", name) or name in {
            "GIN_MODE", "FLUXVAULT_ADMIN_PASSWORD", "FLUXVAULT_JWT_SECRET", "FLUXVAULT_NODE_KEY", "CLOUDFLARE_API_TOKEN",
        }:
            raise ValueError(f"无效的存储 Secret 引用：{name}")
        if not isinstance(values, dict):
            raise ValueError(f"{name} 必须是 JSON 对象。")
    return "".join(
        f"{name}={json.dumps(json.dumps(value, separators=(',', ':')))}\n"
        for name, value in providers.items()
    ).encode()


@contextlib.contextmanager
def changes():
    undo = []
    try:
        yield undo
    except BaseException:
        for revert in reversed(undo):
            try:
                revert()
            except Exception as error:
                print(f"恢复配置时失败：{error}", file=sys.stderr)
        raise


def replace(undo, path, data, mode=0o644, gid=-1):
    if path.exists():
        stat = path.stat()
        old = path.read_bytes()
        undo.append(lambda: atomic(path, old, stat.st_mode & 0o777, stat.st_gid))
    else:
        undo.append(lambda: unlink_if_exists(path))
    atomic(path, data, mode, gid)


def apply(state, api, providers, restart=False, binary=None):
    if state.get("panel", "").startswith("https://"):
        for value in state.get("defaults", {}).values():
            if value != "same-origin" and not value.startswith("https://"):
                raise ValueError("HTTPS 面板的默认 API 地址也必须使用 HTTPS。")
    with changes() as undo:
        if not state.get("standalone"):
            replace(undo, SITE, render_nginx(state, api))
            check_nginx()
        if restart:
            api_was_active = subprocess.run(["systemctl", "is-active", "--quiet", SERVICE]).returncode == 0
            undo.append(lambda: run("systemctl", "restart" if api_was_active else "stop", SERVICE))
            if binary is not None:
                undo.append(lambda: run("systemctl", "daemon-reload"))
                unit = binary.with_name(SERVICE)
                if not unit.is_file():
                    unit = Path(__file__).with_name(SERVICE)
                replace(undo, UNIT, unit.read_bytes())
                replace(undo, APP / "fluxvault-api", binary.read_bytes(), 0o755)
                run("systemctl", "daemon-reload")
            gid = grp.getgrnam("fluxvault").gr_gid
            replace(undo, API, json_bytes(api), 0o640, gid)
            replace(undo, PROVIDERS, json_bytes(providers), 0o600)
            replace(undo, ENV, provider_env(providers), 0o600)
            run("runuser", "-u", "fluxvault", "--", str(APP / "fluxvault-api"), "-config", str(API), "-check-config")
            run("systemctl", "restart", SERVICE)
            ready(api)
            if api.get("admin_password"):
                api = {**api, "admin_password": ""}
                atomic(API, json_bytes(api), 0o640, gid)
            if binary is not None:
                enabled = subprocess.run(["systemctl", "is-enabled", "--quiet", SERVICE]).returncode == 0
                if not enabled:
                    undo.append(lambda: run("systemctl", "disable", SERVICE))
                    run("systemctl", "enable", SERVICE)
        if state.get("panel"):
            nodes = panel_nodes(state)
            payload = dict(state.get("defaults", {}))
            if nodes:
                payload["nodes"] = nodes
                payload["admin"] = nodes[0]["admin"]
                if nodes[0].get("public"):
                    payload["public"] = nodes[0]["public"]
                else:
                    payload.pop("public", None)
            elif "nodes" in state:
                payload = {}
            replace(undo, PANEL / "fluxvault-config.js", b"globalThis.FLUXVAULT_CONFIG = " + json_bytes(payload).rstrip() + b";\n")
        replace(undo, STATE, json_bytes(state), 0o600)
        if state.get("standalone"):
            if state.get("panel"):
                apply_panel(state, undo)
        else:
            reload_nginx()


def apply_panel(state, undo):
    was_active = active(PANEL_SERVICE)
    was_enabled = subprocess.run(["systemctl", "is-enabled", "--quiet", PANEL_SERVICE]).returncode == 0
    undo.append(lambda: run("systemctl", "restart" if was_active else "stop", PANEL_SERVICE))
    undo.append(lambda: run("systemctl", "enable" if was_enabled else "disable", PANEL_SERVICE))
    undo.append(lambda: run("systemctl", "daemon-reload"))
    port = state["panel_port"]
    unit = f"""[Unit]
Description=FluxVault Panel
After=network.target

[Service]
DynamicUser=yes
WorkingDirectory={PANEL}
ExecStart={CLI} _serve-panel {port}
NoNewPrivileges=yes
Restart=on-failure

[Install]
WantedBy=multi-user.target
"""
    replace(undo, PANEL_UNIT, unit.encode())
    run("systemctl", "daemon-reload")
    if state.get("panel_paused"):
        run("systemctl", "disable", "--now", PANEL_SERVICE)
    else:
        run("systemctl", "restart", PANEL_SERVICE)
        for _ in range(20):
            try:
                with LOCAL.open(f"http://127.0.0.1:{port}/fluxvault-config.js", timeout=1) as response:
                    if response.read(16384).startswith(b"globalThis.FLUXVAULT_CONFIG"):
                        break
            except OSError:
                pass
            time.sleep(0.25)
        else:
            raise RuntimeError("面板健康检查失败，请查看 journalctl -u fluxvault-panel。")
        run("systemctl", "enable", PANEL_SERVICE)


def serve_panel(port):
    os.chdir(PANEL)

    class Handler(SimpleHTTPRequestHandler):
        def list_directory(self, path):
            self.send_error(404)

        def send_head(self):
            path = urlsplit(self.path).path
            if not path.startswith("/assets/") and not Path(self.translate_path(path)).is_file():
                self.path = "/index.html"
            return super().send_head()

    class Server(ThreadingMixIn, HTTPServer):
        daemon_threads = True

    Server(("0.0.0.0", port), Handler).serve_forever()


def ask(label, default=""):
    value = input(f"{label}{f' [{default}]' if default else ''}: ").strip()
    return value or default


def ask_valid(label, validate, default=""):
    while True:
        value = ask(label, default)
        try:
            return validate(value)
        except ValueError as error:
            print(error, file=sys.stderr)


def ask_entry_port(reserved, current=None, label="对外服务端口", default=8080):
    def validate(value):
        if not re.fullmatch(r"[0-9]{1,5}", value) or not 1 <= int(value) <= 65535:
            raise ValueError("请输入 1 到 65535 之间的端口号。")
        port = int(value)
        if port in reserved:
            raise ValueError("该端口用于 API 内部回源，请选择其他端口。")
        if port == current:
            return port
        with socket.socket() as listener:
            try:
                listener.bind(("0.0.0.0", port))
            except OSError:
                raise ValueError(f"端口 {port} 无法监听，请换一个端口。") from None
        return port
    return ask_valid(label, validate, str(current or default))


def display_origin(state, value):
    parsed = urlsplit(value)
    port = state.get("entry_port")
    if port and parsed.scheme == "http" and parsed.hostname == "localhost" and (parsed.port or 80) == port:
        return f"http://服务器IP:{port}"
    return value


def defaults(admin="", public=""):
    values = {}
    if admin:
        values["admin"] = "same-origin" if admin == "same-origin" else origin(admin)
    if public:
        values["public"] = "same-origin" if public == "same-origin" else origin(public)
    return values


def panel_nodes(state):
    nodes = state.get("nodes")
    if isinstance(nodes, list):
        return list(nodes)
    default = state.get("defaults", {})
    if default.get("admin"):
        return [{
            "id": "default",
            "name": "默认节点",
            "admin": default["admin"],
            "public": default.get("public", ""),
        }]
    return []


def normalize_node_url(value):
    value = value.strip()
    if value == "same-origin" or value.startswith("same-host:"):
        return value
    return origin(value)


def fresh_api(state):
    allowed = state.get("panel", "")
    print("1 本地 SQLite（默认）\n2 Cloudflare D1")
    while True:
        choice = ask("元数据库", "1")
        if choice in ("1", "2"):
            break
        print("请选择 1 或 2。", file=sys.stderr)
    database = {"mode": "sqlite", "sqlite": {"path": SQLITE_PATH}}
    if choice == "2":
        print("请先在目标 D1 数据库应用项目迁移。")
        account = ask_valid("D1 Account ID", d1_account)
        database_id = ask_valid("D1 Database ID", d1_database)
        while True:
            token = ask_secret("D1 读写 API Token").strip()
            if token:
                break
            print("D1 API Token 不能为空。", file=sys.stderr)
        database = {"mode": "d1", "d1": {"account_id": account, "database_id": database_id, "api_token": token}}
    upload_mib = ask_valid("单文件上传上限（MiB，0 为不限）", upload_size, str(DEFAULT_UPLOAD_MIB))
    needs_password = choice == "1" and not Path(SQLITE_PATH).is_file()
    label = "初始管理员密码" if needs_password else "初始管理员密码（已有管理员时可留空）"
    password = ask_admin_password(label, optional=not needs_password)
    return {
        "public_address": "127.0.0.1:18080",
        "admin_address": "127.0.0.1:18081", "allowed_origin": allowed,
        "admin_username": ask("初始管理员用户名", "admin"), "admin_password": password,
        "node_key": secrets.token_urlsafe(32),
        "jwt_secret": secrets.token_urlsafe(48), "jwt_hours": 12,
        "max_upload_mib": upload_mib,
        **database,
    }


def ask_secret(label):
    if not sys.stdin.isatty():
        raise RuntimeError("请输入凭据前，请从交互式终端运行该命令。")
    return masked_password(label)


def masked_password(label):
    if not sys.stdin.isatty():
        raise RuntimeError("请在交互式终端输入密码。")
    fd = sys.stdin.fileno()
    prior = termios.tcgetattr(fd)
    value = []
    print(f"{label}: ", end="", flush=True)
    try:
        tty.setcbreak(fd)
        while True:
            char = sys.stdin.read(1)
            if char in ("\r", "\n"):
                return "".join(value)
            if char in ("", "\x04"):
                raise EOFError("密码输入已结束。")
            if char in ("\x08", "\x7f") and value:
                value.pop()
                print("\b \b", end="", flush=True)
            elif char.isprintable() and char not in ("\x08", "\x7f"):
                value.append(char)
                print("*", end="", flush=True)
    finally:
        termios.tcsetattr(fd, termios.TCSANOW, prior)
        print()


def ask_admin_password(label, optional=False):
    while True:
        password = masked_password(label)
        if optional and not password:
            return ""
        if not 12 <= len(password.encode("utf-8")) <= 72:
            print("管理员密码需要 12 到 72 字节。", file=sys.stderr)
        elif password == masked_password("再次输入管理员密码"):
            return password
        else:
            print("两次密码不一致，请重新输入。", file=sys.stderr)


def d1_account(value):
    if not re.fullmatch(r"[a-fA-F0-9]{32}", value):
        raise ValueError("D1 Account ID 应为 32 位十六进制字符。")
    return value


def d1_database(value):
    if not re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}", value):
        raise ValueError("D1 Database ID 应为 UUID。")
    return value


def upload_size(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,4}", value):
        value = int(value)
    if type(value) is not int or not 0 <= value <= MAX_UPLOAD_MIB:
        raise ValueError(f"上传上限须为 0 至 {MAX_UPLOAD_MIB} MiB 的整数（0 为不限）。")
    return value


def api_upload_mib(api):
    return upload_size(api.get("max_upload_mib", DEFAULT_UPLOAD_MIB))


def telegram_url(value):
    parsed = urlsplit(value)
    host = parsed.hostname
    port = parsed.port
    if (not host or host.rstrip(".").lower() == "api.telegram.org" or parsed.username is not None
            or parsed.path not in ("", "/") or "?" in value or "#" in value or port == 0
            or any(char.isspace() for char in value)
            or (parsed.scheme != "https" and not (parsed.scheme == "http"
                and host in ("localhost", "127.0.0.1", "::1")))):
        raise ValueError("请填写自托管 Bot API 的 HTTPS 根地址，或本机 HTTP 根地址。")
    return value.rstrip("/")


def telegram_files_root(value):
    path = Path(value)
    if not path.is_absolute() or path == path.parent or not path.is_dir():
        raise ValueError("请填写已存在的 Bot API 文件目录的绝对路径。")
    return str(path)


def validate_api(api):
    address(api["admin_address"])
    address(api["public_address"])
    if api["allowed_origin"] and not re.fullmatch(r"same-host:[0-9]{1,5}", api["allowed_origin"]):
        origin(api["allowed_origin"])
    api_upload_mib(api)
    if api["mode"] == "sqlite":
        path = api.get("sqlite", {}).get("path", "")
        if not isinstance(path, str) or not Path(path).is_absolute():
            raise ValueError("sqlite.path 必须是本地数据库的绝对文件路径。")
    elif api["mode"] == "d1":
        d1 = api["d1"]
        d1_account(d1["account_id"])
        d1_database(d1["database_id"])
        if not d1["api_token"]:
            raise ValueError("请输入 D1 API Token。")
    else:
        raise ValueError("自托管 API 仅支持 sqlite 或 d1 模式。")


def install(part, artifacts, release=None, state_override=None):
    state = state_override if state_override is not None else (
        load(STATE) if STATE.exists() else {"certificates": {}}
    )
    if SITE.exists() and not STATE.exists():
        raise RuntimeError(f"{SITE} 已存在，请先核对现有 Nginx 配置。")
    api = load(API) if API.exists() else {}
    providers = load(PROVIDERS) if PROVIDERS.exists() else {}
    add_panel = part != "api" and not state.get("panel")
    add_api = part != "panel" and not state.get("api")
    if not installed_parts(state):
        state["standalone"] = True
    if state.get("standalone"):
        if add_panel:
            state["panel_port"] = ask_entry_port({state.get("api_port")}, label="面板端口")
            state["panel"] = f"http://localhost:{state['panel_port']}"
        if add_api:
            state["api_port"] = ask_entry_port({state.get("panel_port")}, label="API 端口", default=8081)
            entry = f"http://localhost:{state['api_port']}"
            state["api"] = {"admin": entry, "public": entry}
            if not api:
                api = fresh_api(state)
            api["admin_address"] = api["public_address"] = f"0.0.0.0:{state['api_port']}"
            api["allowed_origin"] = ""
        if state.get("panel") and state.get("api") and (add_panel or add_api):
            state["defaults"] = {"admin": f"same-host:{state['api_port']}", "public": f"same-host:{state['api_port']}"}
            api["allowed_origin"] = f"same-host:{state['panel_port']}"
    elif add_panel or add_api:
        if "entry_port" not in state:
            reserved = {18080, 18081, *(int(api[key].rsplit(":", 1)[1])
                                        for key in ("admin_address", "public_address") if key in api)}
            state["entry_port"] = ask_entry_port(reserved)
        entry = f"http://localhost:{state['entry_port']}"
        if part == "all":
            print(f"面板与 API 共用对外端口 {state['entry_port']}。")
    if add_panel and not state.get("standalone"):
        state["panel"] = entry
    if add_api and not state.get("standalone"):
        state["api"] = {"admin": entry, "public": entry}
        if not api:
            api = fresh_api(state)
        elif state.get("panel"):
            api["allowed_origin"] = state["panel"]
    if (add_panel or add_api) and state.get("panel") and not state.get("defaults"):
        known = state.get("api", {})
        if known:
            state["defaults"] = {
                role: "same-origin" if known[role] == state["panel"] else known[role]
                for role in ("admin", "public")
            }
        else:
            state["defaults"] = {}
    if part != "panel":
        validate_api(api)
        try:
            grp.getgrnam("fluxvault")
        except KeyError:
            run("groupadd", "--system", "fluxvault")
        if subprocess.run(["id", "-u", "fluxvault"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:
            run("useradd", "--system", "--gid", "fluxvault", "--no-create-home", "--shell", "/usr/sbin/nologin", "fluxvault")
        os.chown(CONFIG, 0, grp.getgrnam("fluxvault").gr_gid)
        CONFIG.chmod(0o750)
    APP.mkdir(mode=0o755, exist_ok=True)
    APP.chmod(0o755)
    versions = state.setdefault("versions", {})
    for name in ("api", "panel"):
        if part in (name, "all"):
            versions[name] = release or "local"
    with tempfile.TemporaryDirectory(prefix=".install-", dir=APP) as staging, changes() as undo:
        if part != "api":
            previous = Path(staging) / "old-panel"
            next_panel = Path(staging) / "new-panel"
            shutil.copytree(artifacts / "panel", next_panel)
            for entry in [next_panel, *next_panel.rglob("*")]:
                entry.chmod(0o755 if entry.is_dir() else 0o644)
            if PANEL.exists():
                PANEL.rename(previous)
                undo.append(lambda: previous.rename(PANEL))
            next_panel.rename(PANEL)
            undo.append(lambda: PANEL.rename(next_panel))
        incoming_cli = artifacts / "fluxvault" if release else Path(__file__)
        replace(undo, CLI, incoming_cli.read_bytes(), 0o755)
        apply(state, api, providers, part != "panel" or (add_panel and bool(state.get("api"))),
              artifacts / "fluxvault-api" if part != "panel" else None)
    print("安装完成。运行 sudo fluxvault status 查看入口。")
    if state.get("entry_port"):
        print(f"浏览器访问：http://服务器IP:{state['entry_port']}")
    if state.get("standalone"):
        if state.get("panel"):
            print(f"面板：http://服务器IP:{state['panel_port']}")
        if state.get("api"):
            print(f"API：http://服务器IP:{state['api_port']}")
    if part != "panel":
        print(f"API 内部监听：管理 {api['admin_address']}，公开 {api['public_address']}")
        print("设置 Telegram：sudo fluxvault telegram")


def install_release(part, state, tag=None, update=False):
    if update:
        installed = [name for name in ("api", "panel") if state.get(name)]
        if part == "all" and len(installed) == 1:
            part = installed[0]
        if part != "all" and part not in installed:
            raise ValueError(f"{part} 尚未安装。")
    release = release_info(tag)
    version = release[0]
    if not installed_parts(state) and tuple(map(int, version[1:].split("."))) < (0, 1, 6):
        raise ValueError("独立端口安装需要 v0.1.6 或更新的发行包。")
    targets = ("api", "panel") if part == "all" else (part,)
    def version_key(value):
        return tuple(map(int, value[1:].split(".")))

    for name in targets:
        installed_version = state.get("versions", {}).get(name, "")
        if TAG.fullmatch(installed_version) and version_key(version) < version_key(installed_version):
            raise ValueError(f"{name} 已安装较新版本 {installed_version}，更新命令不执行降级。")
    if update and all(state.get("versions", {}).get(name) == version for name in targets):
        print(f"所选组件已是 {version}。")
        return
    source = state.get("download_source", {"mode": "direct"})
    print(f"正在下载 {version}（{part}）…")
    with tempfile.TemporaryDirectory(prefix="fluxvault-release-") as tmp:
        archive = Path(tmp) / "release.tar.gz"
        artifacts = Path(tmp) / "files"
        fetch_release(release, source, archive)
        unpack_release(archive, artifacts)
        install(part, artifacts, version, state)


def edit(path):
    if not path.exists():
        raise RuntimeError("请先安装 API。")
    with tempfile.TemporaryDirectory(dir=CONFIG) as tmp:
        candidate = Path(tmp) / path.name
        atomic(candidate, path.read_bytes(), 0o600)
        editor = shutil.which("nano") or shutil.which("vi")
        if not editor:
            raise RuntimeError("请安装 nano 或 vi。")
        run(editor, str(candidate))
        return load(candidate)


def active(unit):
    return subprocess.run(["systemctl", "is-active", "--quiet", unit]).returncode == 0


def installed_parts(state):
    return [name for name in ("api", "panel") if state.get(name)]


def summary(state):
    lines = ["FluxVault"]
    versions = state.get("versions", {})
    if state.get("panel"):
        running = not state.get("panel_paused") and active(PANEL_SERVICE if state.get("standalone") else "nginx")
        lines.append(f"面板 {versions.get('panel', '本地构建')} · {'运行中' if running else '已停止'}")
    if state.get("api"):
        api = load(API)
        lines.extend([
            f"API {versions.get('api', '本地构建')} · {'运行中' if active(SERVICE) else '已停止'}",
            f"数据库：{'SQLite' if api['mode'] == 'sqlite' else 'Cloudflare D1'}",
            f"单文件上传上限：{'不限' if api_upload_mib(api) == 0 else f'{api_upload_mib(api)} MiB'}",
        ])
    if state.get("panel"):
        lines.append(f"面板地址：{display_origin(state, state['panel'])}")
    if state.get("api"):
        lines.extend([
            f"管理 API：{display_origin(state, state['api']['admin'])}",
            f"公开 API：{display_origin(state, state['api']['public'])}",
        ])

    def width(line):
        return sum(2 if unicodedata.east_asian_width(char) in ("F", "W") else 1 for char in line)

    size = max(map(width, lines))
    print("┌" + "─" * (size + 2) + "┐")
    for line in lines:
        print("│ " + line + " " * (size - width(line)) + " │")
    print("└" + "─" * (size + 2) + "┘")


def choose_component(state, allow_all=False):
    parts = installed_parts(state)
    if len(parts) == 1:
        return parts[0]
    print("1 管理 API\n2 面板" + ("\n3 两者" if allow_all else "") + "\n0 返回")
    options = {"1": "api", "2": "panel"}
    if allow_all:
        options["3"] = "all"
    return options.get(ask("选择组件", "0"))


def view_menu(state):
    entries = []
    if state.get("api"):
        entries.extend([
            ("查看管理员账号", ("admin",)),
            ("查看 API Key（节点 Key 与公开 Key）", ("api-keys",)),
        ])
    if not entries:
        print("当前未安装 API，暂无可查看的账号或密钥。")
        return None
    for index, (label, _) in enumerate(entries, 1):
        print(f"{index} {label}")
    print("0 返回")
    choice = ask("选择", "0")
    for index, (label, command) in enumerate(entries, 1):
        if choice == str(index):
            return command
    return None


def site_command(state, part):
    old = state["api"]["admin"] if part == "api" else state["panel"]
    address = origin(ask("对外地址", old))
    options = ["site", part, address]

    def certificate(value, prefix=""):
        if value.startswith("https://"):
            host = urlsplit(value).hostname
            old_paths = state.get("certificates", {}).get(host, ["", ""])
            cert = cert_path(ask(f"{host} 的 TLS 证书链路径", old_paths[0]))
            key = cert_path(ask(f"{host} 的 TLS 私钥路径", old_paths[1]))
            options.extend((f"--{prefix}cert", cert, f"--{prefix}key", key))

    certificate(address)
    if part == "api":
        public = origin(ask("公开 API 地址", state["api"]["public"]))
        options.extend(("--public", public))
        if urlsplit(public).hostname != urlsplit(address).hostname or not address.startswith("https://"):
            certificate(public, "public-")
    return options


def run_submenu(entries):
    for index, (label, _) in enumerate(entries, 1):
        print(f"{index} {label}")
    print("0 返回")
    choice = ask("选择", "0")
    for index, (_, action) in enumerate(entries, 1):
        if choice == str(index):
            return action() if callable(action) else action
    return None


def node_settings_menu(state):
    return run_submenu([
        ("添加节点", ("node", "add")),
        ("删除节点", ("node", "remove")),
    ])


def panel_settings_menu(state):
    entries = []
    if state.get("standalone") and state.get("panel"):
        entries.append(("修改面板端口", ("port", "panel")))
    if state.get("entry_port"):
        entries.append(("修改对外端口", ("port",)))
    if state.get("panel"):
        entries.append(("设置节点", lambda: node_settings_menu(state)))
        if not state.get("standalone"):
            entries.append(("面板站点地址和证书", lambda: site_command(state, "panel")))
    return run_submenu(entries)


def api_settings_menu(state):
    entries = []
    if state.get("standalone"):
        entries.append(("修改 API 端口", ("port", "api")))
    entries.extend([
        ("设置面板来源", ("origin",)),
        ("重置 API Key", ("node-key", "--reset")),
        ("重置管理员密码", ("admin", "--reset-password")),
        ("设置上传大小", ("upload-size",)),
        ("Telegram 配置", ("telegram",)),
        ("编辑存储凭据", ("config", "providers")),
        ("编辑 API 配置", ("config", "api")),
    ])
    if not state.get("standalone"):
        entries.append(("API 对外地址和证书", lambda: site_command(state, "api")))
    return run_submenu(entries)


def query_or_settings_menu(state):
    entries = []
    if state.get("api"):
        entries.extend([
            ("查询管理员账号", (("admin",), True)),
            ("查看 API Key", (("api-keys",), True)),
        ])
    if state.get("panel") or state.get("entry_port"):
        entries.append(("面板设置", lambda: (panel_settings_menu(state), False)))
    if state.get("api"):
        entries.append(("API 设置", lambda: (api_settings_menu(state), False)))
    for index, (label, _) in enumerate(entries, 1):
        print(f"{index} {label}")
    print("0 返回")
    choice = ask("选择", "0")
    for index, (_, action) in enumerate(entries, 1):
        if choice == str(index):
            return action() if callable(action) else action
    return None, False


def menu(parser):
    while STATE.is_file():
        state = load(STATE)
        summary(state)
        print("\n1 更新")
        print("2 启停\n3 重启／重载")
        print("4 查询 / 设置\n5 日志\n6 卸载\n0 退出")
        try:
            choice = ask("选择", "0")
            if choice == "0":
                return
            command = None
            pause = False
            if choice == "1":
                part = choose_component(state, True)
                if part:
                    current_source = state.get("download_source", {"mode": "direct"})
                    chosen_source = ask_source(current_source)
                    if chosen_source != current_source:
                        state["download_source"] = chosen_source
                        atomic(STATE, json_bytes(state), 0o600)
                    command = ("update", part)
            elif choice in ("5", "6"):
                part = choose_component(state, choice != "5")
                if part:
                    command = ({"5": "logs", "6": "uninstall"}[choice], part)
            elif choice in ("2", "3"):
                part = choose_component(state)
                if part == "api":
                    command = ("restart" if choice == "3" else "stop" if active(SERVICE) else "start",)
                elif part == "panel":
                    command = ("reload" if choice == "3" else
                               "panel-start" if state.get("panel_paused") or not active(PANEL_SERVICE if state.get("standalone") else "nginx") else "panel-stop",)
            elif choice == "4":
                command, pause = query_or_settings_menu(state)
            if command:
                dispatch(parser.parse_args(command), parser)
                if pause and sys.stdin.isatty():
                    input("\n按回车返回主菜单...")
        except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError, tarfile.TarError) as error:
            print(f"操作失败：{error}", file=sys.stderr)
        except (EOFError, KeyboardInterrupt):
            return


def uninstall(part, state):
    targets = installed_parts(state) if part == "all" else [part]
    if any(not state.get(name) for name in targets):
        raise ValueError("所选组件尚未安装。")
    if not sys.stdin.isatty():
        raise ValueError("请在交互式终端确认卸载。")
    print(f"将卸载本机组件：{'、'.join(targets)}。保留私有配置、数据库和远端文件。")
    if ask("输入 uninstall 确认") != "uninstall":
        print("已取消。")
        return
    state = {**state, "versions": dict(state.get("versions", {}))}
    for name in targets:
        del state[name]
        state["versions"].pop(name, None)
    if not installed_parts(state):
        state.pop("entry_port", None)
    if "panel" in targets:
        state.pop("panel_paused", None)
    with tempfile.TemporaryDirectory(prefix=".uninstall-", dir=APP) as staging, changes() as undo:
        if not state.get("standalone"):
            undo.append(reload_nginx)
        def move(path, target):
            if path.exists():
                path.rename(target)
                undo.append(lambda: target.rename(path))

        if "api" in targets:
            was_active = active(SERVICE)
            was_enabled = subprocess.run(["systemctl", "is-enabled", "--quiet", SERVICE]).returncode == 0
            if was_active:
                undo.append(lambda: run("systemctl", "start", SERVICE))
            if was_enabled:
                undo.append(lambda: run("systemctl", "enable", SERVICE))
            run("systemctl", "stop", SERVICE)
            run("systemctl", "disable", SERVICE)
            undo.append(lambda: run("systemctl", "daemon-reload"))
            if UNIT.exists():
                data = UNIT.read_bytes()
                undo.append(lambda: atomic(UNIT, data))
                UNIT.unlink()
            move(APP / "fluxvault-api", Path(staging) / "api")
            run("systemctl", "daemon-reload")
        if "panel" in targets:
            if state.get("standalone") and PANEL_UNIT.exists():
                if active(PANEL_SERVICE):
                    undo.append(lambda: run("systemctl", "start", PANEL_SERVICE))
                if subprocess.run(["systemctl", "is-enabled", "--quiet", PANEL_SERVICE]).returncode == 0:
                    undo.append(lambda: run("systemctl", "enable", PANEL_SERVICE))
                run("systemctl", "disable", "--now", PANEL_SERVICE)
                data = PANEL_UNIT.read_bytes()
                undo.append(lambda: run("systemctl", "daemon-reload"))
                undo.append(lambda: atomic(PANEL_UNIT, data))
                PANEL_UNIT.unlink()
                run("systemctl", "daemon-reload")
            move(PANEL, Path(staging) / "panel")
        if installed_parts(state):
            apply(state, load(API) if API.exists() else {}, {})
        else:
            # 通过同目录副本恢复文件，支持 /etc 与 /opt 使用不同文件系统。
            for path in ((CLI,) if state.get("standalone") else (SITE, CLI)):
                data, mode = path.read_bytes(), path.stat().st_mode & 0o777
                undo.append(lambda p=path, d=data, m=mode: atomic(p, d, m))
                path.unlink()
            replace(undo, STATE, json_bytes(state), 0o600)
            if not state.get("standalone"):
                check_nginx()
                reload_nginx()
    print("卸载完成。私有配置保留在 /etc/fluxvault。")


def manage(args, state):
    api = load(API) if API.exists() else {}
    providers = load(PROVIDERS) if PROVIDERS.exists() else {}
    action = args.action
    part = getattr(args, "part", "all")
    if action == "status":
        for role in ("panel", "api"):
            if state.get(role):
                print(role + ": " + json.dumps(state[role], ensure_ascii=False), flush=True)
        for role, version in state.get("versions", {}).items():
            print(f"{role} 版本: {version}", flush=True)
        units = ([PANEL_SERVICE] if state.get("panel") else []) if state.get("standalone") else ["nginx"]
        units += [SERVICE] if state.get("api") else []
        run("systemctl", "--no-pager", "status", *units)
    elif action == "logs":
        if part == "api":
            if not api:
                raise RuntimeError("API 尚未安装。")
            run("journalctl", "-u", SERVICE, "-n", "80", "-f" if args.follow else "--no-pager")
        elif state.get("standalone"):
            run("journalctl", "-u", PANEL_SERVICE, "-n", "80", "-f" if args.follow else "--no-pager")
        else:
            run("tail", "-n", "80", *(["-F"] if args.follow else []), "/var/log/nginx/fluxvault-error.log")
    elif action in ("start", "stop", "restart"):
        if not api:
            raise RuntimeError("API 尚未安装。")
        run("systemctl", action, SERVICE)
        if action != "stop":
            ready(api)
    elif action == "reload":
        if state.get("standalone"):
            apply(state, api, providers)
        else:
            check_nginx()
            reload_nginx()
    elif action in ("panel-start", "panel-stop"):
        if not state.get("panel"):
            raise RuntimeError("面板尚未安装。")
        state["panel_paused"] = action == "panel-stop"
        apply(state, api, providers)
    elif action == "node":
        if not state.get("panel"):
            raise RuntimeError("面板尚未安装。")
        nodes = panel_nodes(state)
        subaction = getattr(args, "subaction", None)
        if not subaction:
            raise ValueError("请指定 node 子命令：list、add 或 remove。")
        if subaction == "list":
            if not nodes:
                print("当前未配置任何节点。")
                return
            for idx, item in enumerate(nodes, 1):
                pub = f" / 公开：{item['public']}" if item.get("public") else ""
                print(f"{idx} （{item.get('name', '节点')} · {item['admin']}{pub}）")
        elif subaction == "add":
            name = (args.name if args.name is not None else ask("节点名称", f"节点 {len(nodes) + 1}")).strip() or f"节点 {len(nodes) + 1}"
            admin_addr = normalize_node_url(args.admin if args.admin is not None else ask("管理 API 地址（如 https://api.example.com）"))
            public_raw = args.public if args.public is not None else ask("公开 API 地址（可选，默认同管理 API）", admin_addr)
            public_addr = normalize_node_url(public_raw) if public_raw.strip() else ""
            pair_key = args.key if args.key is not None else (masked_password("节点 API Key（用于校验连接，可选，空白回车跳过）") if sys.stdin.isatty() else "")
            if pair_key.strip():
                req = Request(
                    f"{admin_addr}/admin/v1/auth/pair/status",
                    data=json_bytes({"api_key": pair_key.strip()}),
                    headers={"Content-Type": "application/json", "User-Agent": "FluxVault"},
                    method="POST",
                )
                try:
                    with urlopen(req, timeout=8) as resp:
                        pair_info = json.loads(resp.read().decode("utf-8"))
                except HTTPError as err:
                    body = err.read().decode("utf-8", errors="ignore")
                    raise RuntimeError(f"节点 API Key 校验失败（HTTP {err.code}）：{body or err.reason}") from err
                except OSError as err:
                    raise RuntimeError(f"无法连接目标节点 {admin_addr}：{err}") from err
                status_text = f"已初始化（管理员：{pair_info.get('username', 'admin')}）" if pair_info.get("initialized") else "未初始化（待首次创建管理员）"
                print(f"API Key 校验通过，节点状态：{status_text}")
            node_id = "default" if not nodes else f"node-{secrets.token_hex(4)}"
            nodes.append({
                "id": node_id,
                "name": name,
                "admin": admin_addr,
                "public": public_addr,
            })
            state["nodes"] = nodes
            state["defaults"] = defaults(nodes[0]["admin"], nodes[0].get("public", ""))
            apply(state, api, providers)
            print(f"节点已添加：{name}（{admin_addr}）")
        elif subaction == "remove":
            if not nodes:
                print("当前没有可删除的节点。")
                return
            for idx, item in enumerate(nodes, 1):
                pub = f" / 公开：{item['public']}" if item.get("public") else ""
                print(f"{idx} （{item.get('name', '节点')} · {item['admin']}{pub}）")
            raw_idx = str(args.index) if args.index is not None else ask("输入删除的序号")
            if not raw_idx.isdigit() or not (1 <= int(raw_idx) <= len(nodes)):
                raise ValueError("无效的节点序号。")
            target_idx = int(raw_idx) - 1
            target = nodes[target_idx]
            pub = f" / 公开：{target['public']}" if target.get("public") else ""
            print("是否确认删除")
            print(f"{raw_idx} （{target.get('name', '节点')} · {target['admin']}{pub}）")
            confirm = "y" if args.index is not None else ask("y/n", "n").strip().lower()
            if confirm not in ("y", "yes"):
                print("已取消。")
                return
            del nodes[target_idx]
            state["nodes"] = nodes
            state["defaults"] = defaults(nodes[0]["admin"], nodes[0].get("public", "")) if nodes else {}
            apply(state, api, providers)
            print(f"已删除节点：{target.get('name', '节点')}")
    elif action == "panel":
        if not state.get("panel"):
            raise RuntimeError("面板尚未安装。")
        prior = state.get("defaults", {})
        new_defaults = defaults(
            args.admin if args.admin is not None else prior.get("admin", ""),
            args.public if args.public is not None else prior.get("public", ""),
        )
        state["defaults"] = new_defaults
        nodes = panel_nodes(state)
        if new_defaults.get("admin"):
            if nodes:
                nodes[0]["admin"] = new_defaults["admin"]
                nodes[0]["public"] = new_defaults.get("public", "")
            else:
                nodes = [{"id": "default", "name": "默认节点", "admin": new_defaults["admin"], "public": new_defaults.get("public", "")}]
            state["nodes"] = nodes
        apply(state, api, providers)
    elif action == "port":
        if state.get("standalone"):
            component = args.part or choose_component(state)
            if not component or not state.get(component):
                raise ValueError("请选择已安装的组件。")
            key = component + "_port"
            other = "panel_port" if component == "api" else "api_port"
            old = state[key]
            port = ask_entry_port({state.get(other)}, current=old, label="新端口")
            if port == old:
                return
            state[key] = port
            entry = f"http://localhost:{port}"
            if component == "api":
                state["api"] = {"admin": entry, "public": entry}
                api["admin_address"] = api["public_address"] = f"0.0.0.0:{port}"
                for role, value in state.get("defaults", {}).items():
                    if value == f"same-host:{old}":
                        state["defaults"][role] = f"same-host:{port}"
            else:
                state["panel"] = entry
                if api.get("allowed_origin") == f"same-host:{old}":
                    api["allowed_origin"] = f"same-host:{port}"
            apply(state, api, providers, restart=bool(state.get("api")))
            return
        old_port = state.get("entry_port")
        old_entry = f"http://localhost:{old_port}"
        if not old_port or not (state.get("panel") == old_entry or old_entry in state.get("api", {}).values()):
            raise ValueError("当前入口使用域名配置，请在修改站点地址时设置端口。")
        reserved = {18080, 18081}
        reserved.update(int(api[key].rsplit(":", 1)[1]) for key in ("admin_address", "public_address") if key in api)
        port = ask_entry_port(reserved, current=old_port)
        if port == old_port:
            return
        entry = f"http://localhost:{port}"
        state["entry_port"] = port
        if state.get("panel") == old_entry:
            state["panel"] = entry
        for role, value in state.get("api", {}).items():
            if value == old_entry:
                state["api"][role] = entry
        restart = bool(api and api.get("allowed_origin") == old_entry)
        if restart:
            api["allowed_origin"] = entry
        apply(state, api, providers, restart)
        print(f"浏览器访问：http://服务器IP:{port}")
    elif action in ("admin", "api-keys", "node-key"):
        if not state.get("api"):
            raise RuntimeError("API 尚未安装。")
        command = ["runuser", "-u", "fluxvault", "--", str(APP / "fluxvault-api"), "-config", str(API)]
        if action == "node-key":
            current_key = (api or {}).get("node_key", "")
            if current_key and not args.reset:
                print(f"节点连接 API Key（node_key）：{current_key}")
            else:
                new_key = secrets.token_urlsafe(32)
                updated = {**(api or {}), "node_key": new_key}
                apply(state, updated, providers, restart=True)
                print(f"节点连接 API Key（node_key）：{new_key}")
        elif action == "api-keys":
            node_key = (api or {}).get("node_key", "")
            if not node_key:
                node_key = secrets.token_urlsafe(32)
                updated = {**(api or {}), "node_key": node_key}
                apply(state, updated, providers, restart=True)
                print(f"节点连接 API Key（node_key，已自动生成）：{node_key}")
            else:
                print(f"节点连接 API Key（node_key）：{node_key}")
            res = subprocess.run(command + ["-list-api-keys"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, check=True)
            lines = [line for line in res.stdout.splitlines() if line.strip()]
            if lines:
                print("公开 API Key：")
                for line in lines:
                    print(f"  {line}")
            else:
                print("公开 API Key：暂无")
        elif args.reset_password:
            password = ask_admin_password("新管理员密码")
            subprocess.run(command + ["-reset-admin-password"], input=password.encode("utf-8"), check=True)
            run("systemctl", "restart", SERVICE)
            ready(api)
            print("管理员密码已更新。")
        else:
            run(*command, "-show-admin")
    elif action == "origin":
        if not state.get("api"):
            raise RuntimeError("API 尚未安装。")
        current_origin = (api or {}).get("allowed_origin", "")
        raw_origin = ask("允许访问的面板完整地址（如 https://panel.example.com）", current_origin) if args.address is None else args.address
        raw_origin = raw_origin.strip()
        if raw_origin != "same-origin" and not raw_origin.startswith("same-host:"):
            raw_origin = origin(raw_origin)
        updated = {**(api or {}), "allowed_origin": raw_origin}
        apply(state, updated, providers, restart=True)
        print(f"允许的面板来源已更新：{raw_origin}")
    elif action == "upload-size":
        if not state.get("api"):
            raise RuntimeError("API 尚未安装。")
        current = api_upload_mib(api)
        value = (ask_valid("单文件上传上限（MiB，0 为不限）", upload_size, str(current))
                 if args.mib is None else args.mib)
        api["max_upload_mib"] = value
        apply(state, api, providers, restart=True)
        limit_text = "不限（0 MiB）" if value == 0 else f"{value} MiB"
        print(f"单文件上传上限已设置为 {limit_text}。云端 Telegram 实例仍最多 20 MiB。")
    elif action == "site":
        if state.get("standalone"):
            raise ValueError("独立部署请通过外部反向代理配置 HTTPS。")
        if not state.get(part):
            raise RuntimeError(f"{part} 尚未安装。")
        value = origin(args.address)
        host = urlsplit(value).hostname
        if bool(args.cert) != bool(args.key):
            raise ValueError("--cert 与 --key 必须一起提供。")
        if args.cert:
            state["certificates"][host] = [cert_path(args.cert), cert_path(args.key)]
        if part == "panel":
            old_panel = state["panel"]
            if api and api["allowed_origin"] == old_panel:
                api["allowed_origin"] = value
                restart = True
            else:
                restart = False
            state["panel"] = value
            connected = state.get("api", {})
            if connected.get("admin") == connected.get("public") == old_panel:
                state["api"] = {"admin": value, "public": value}
                connected = state["api"]
                for role, configured in state.get("defaults", {}).items():
                    if configured == old_panel:
                        state["defaults"][role] = "same-origin"
            for role, configured in state.get("defaults", {}).items():
                if configured == "same-origin" and connected.get(role) != value:
                    state["defaults"][role] = connected.get(role, "")
        else:
            if not args.public:
                raise ValueError("修改 API 入口时请同时指定 --public。")
            public = origin(args.public)
            if bool(args.public_cert) != bool(args.public_key):
                raise ValueError("--public-cert 与 --public-key 必须一起提供。")
            if args.public_cert:
                state["certificates"][urlsplit(public).hostname] = [
                    cert_path(args.public_cert), cert_path(args.public_key),
                ]
            new_api = {"admin": value, "public": public}
            for role in ("admin", "public"):
                configured = state.get("defaults", {}).get(role)
                if configured == state["api"][role] or (configured == "same-origin" and state.get("panel") != new_api[role]):
                    state["defaults"][role] = "same-origin" if state.get("panel") == new_api[role] else new_api[role]
            state["api"] = new_api
            restart = False
        apply(state, api, providers, restart)
    elif action == "config":
        candidate = edit(API if part == "api" else PROVIDERS)
        if part == "api":
            validate_api(candidate)
            api = candidate
        else:
            providers = candidate
        apply(state, api, providers, restart=True)
    elif action == "telegram":
        if not api:
            raise RuntimeError("API 尚未安装。")
        prior = providers.get(args.ref, {})
        token = ask_secret("Telegram Bot Token（空白回车不变）").strip() or prior.get("bot_token", "")
        chat = ask("Telegram Chat ID", prior.get("chat_id", "")).strip()
        if not re.fullmatch(r"[1-9][0-9]*:[A-Za-z0-9_-]+", token) or not re.fullmatch(r"-?[1-9][0-9]*", chat):
            raise ValueError("Bot Token 或数字 Chat ID 的格式无效。")
        secret = {"bot_token": token, "chat_id": chat}
        print("1 Telegram 云端 Bot API\n2 自托管 Bot API（--local）")
        while True:
            mode = ask("Bot API", "2" if prior.get("api_url") else "1")
            if mode in ("1", "2"):
                break
            print("请选择 1 或 2。", file=sys.stderr)
        if mode == "2":
            secret["api_url"] = ask_valid("Bot API 地址", telegram_url, prior.get("api_url", "http://127.0.0.1:8081"))
            secret["files_root"] = ask_valid("Bot API 文件目录（FluxVault 服务用户需有读取权限）", telegram_files_root,
                                             prior.get("files_root", "/var/lib/telegram-bot-api"))
        providers[args.ref] = secret
        apply(state, api, providers, restart=True)
        print(f"已保存 {args.ref}。在面板创建 Telegram 存储实例，Secret 引用填写 {args.ref}。")
    elif action == "source":
        current = state.get("download_source", {"mode": "direct"})
        choice = ask_source(current) if args.mode is None else download_source(args.mode, args.prefix)
        state["download_source"] = choice
        atomic(STATE, json_bytes(state), 0o600)
        print("下载源已保存。")
    elif action == "update":
        install_release(part, state, args.tag, update=True)
    elif action == "uninstall":
        uninstall(part, state)


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "_serve-panel":
        serve_panel(int(sys.argv[2]))
        return
    parser = argparse.ArgumentParser(prog="fluxvault", description="安装和管理 Linux 上的 FluxVault API、面板与网关。")
    public_commands = ("status", "start", "stop", "restart", "reload", "panel-start", "panel-stop",
                       "logs", "config", "admin", "api-keys", "node-key", "origin", "node", "panel", "port", "upload-size", "site", "telegram", "update", "source", "uninstall")
    sub = parser.add_subparsers(dest="action", metavar="{" + ",".join(public_commands) + "}")
    for name in ("status", "start", "stop", "restart", "reload", "panel-start", "panel-stop"):
        sub.add_parser(name)
    logs = sub.add_parser("logs", help="查看 API 或面板网关日志")
    logs.add_argument("part", choices=("api", "panel"))
    logs.add_argument("-f", "--follow", action="store_true")
    config = sub.add_parser("config", help="编辑并应用私有配置")
    config.add_argument("part", choices=("api", "providers"))
    panel = sub.add_parser("panel", help="设置面板默认 API 地址")
    panel.add_argument("--admin")
    panel.add_argument("--public")
    node_cmd = sub.add_parser("node", help="管理面板连接的 API 节点列表")
    node_sub = node_cmd.add_subparsers(dest="subaction")
    node_sub.add_parser("list", help="列出当前面板配置的节点")
    node_add = node_sub.add_parser("add", help="添加 API 节点")
    node_add.add_argument("--name")
    node_add.add_argument("--admin")
    node_add.add_argument("--public")
    node_add.add_argument("--key")
    node_rm = node_sub.add_parser("remove", help="删除 API 节点")
    node_rm.add_argument("index", nargs="?", type=int)
    ports = sub.add_parser("port", help="修改本机对外端口")
    ports.add_argument("part", nargs="?", choices=("api", "panel"))
    admin = sub.add_parser("admin", help="查看初始管理员账号或重置密码")
    admin.add_argument("--reset-password", action="store_true")
    sub.add_parser("api-keys", help="查看节点连接 Key 与公开 API Key 列表")
    node_key_cmd = sub.add_parser("node-key", help="查看或重新生成节点连接 API Key（node_key）")
    node_key_cmd.add_argument("--reset", action="store_true")
    origin_cmd = sub.add_parser("origin", help="设置允许访问 API 的面板来源（allowed_origin）")
    origin_cmd.add_argument("address", nargs="?")
    upload = sub.add_parser("upload-size", help="设置 API 单文件上传上限（MiB）")
    upload.add_argument("mib", nargs="?", type=upload_size)
    site = sub.add_parser("site", help="修改面板或 API 对外地址")
    site.add_argument("part", choices=("api", "panel"))
    site.add_argument("address")
    site.add_argument("--public")
    site.add_argument("--cert")
    site.add_argument("--key")
    site.add_argument("--public-cert")
    site.add_argument("--public-key")
    telegram = sub.add_parser("telegram", help="交互式设置 Telegram 凭据")
    telegram.add_argument("--ref", default="TG_ARCHIVE")
    update = sub.add_parser("update", help="更新已安装组件")
    update.add_argument("part", nargs="?", choices=("api", "panel", "all"), default="all")
    update.add_argument("--tag")
    source = sub.add_parser("source", help="选择发行包下载源")
    source.add_argument("mode", nargs="?", choices=("direct", "fast", "custom"))
    source.add_argument("prefix", nargs="?")
    remove = sub.add_parser("uninstall", help="卸载本机组件，保留私有配置及远端数据")
    remove.add_argument("part", nargs="?", choices=("api", "panel", "all"), default="all")
    installer = sub.add_parser("_install")
    installer.add_argument("part", choices=("api", "panel", "all"))
    installer.add_argument("artifacts", type=Path)
    online = sub.add_parser("_release")
    online.add_argument("part", choices=("api", "panel", "all"))
    online.add_argument("--tag")
    if len(sys.argv) == 1 and sys.stdin.isatty():
        if os.geteuid() != 0:
            parser.error("请用 sudo 运行。")
        if STATE.is_file() and installed_parts(load(STATE)):
            menu(parser)
        else:
            print("FluxVault 安装\n1 只安装面板\n2 只安装 API\n3 安装 API 和面板\n0 退出")
            options = {"1": "panel", "2": "api", "3": "all"}
            while True:
                choice = ask("选择", "0")
                if choice == "0":
                    return
                if choice in options:
                    dispatch(parser.parse_args(("_release", options[choice])), parser)
                    return
                print("请输入 0、1、2 或 3。")
        return
    args = parser.parse_args()
    if args.action is None:
        parser.error("请在交互式终端运行，或用 --help 查看子命令。")
    dispatch(args, parser)


def dispatch(args, parser):
    if os.geteuid() != 0:
        parser.error("请用 sudo 运行。")
    if args.action in ("_install", "_release"):
        CONFIG.mkdir(mode=0o700, exist_ok=True)
    elif not STATE.is_file() or not installed_parts(load(STATE)):
        parser.error("尚未安装 FluxVault。")
    if args.action in ("logs", "status"):
        manage(args, load(STATE))
        return
    with (CONFIG / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.action == "_install":
            install(args.part, args.artifacts)
        elif args.action == "_release":
            if not Path("/run/systemd/system").is_dir() or not shutil.which("systemctl"):
                raise RuntimeError("发行包安装需要运行 systemd 的 Linux 服务器。")
            state = load(STATE) if STATE.exists() else {"certificates": {}}
            state["download_source"] = ask_source(state.get("download_source"))
            install_release(args.part, state, args.tag)
        else:
            manage(args, load(STATE))


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        main()
    except (KeyError, OSError, ValueError, RuntimeError, subprocess.CalledProcessError, EOFError, tarfile.TarError) as error:
        sys.exit(str(error))
    except KeyboardInterrupt:
        sys.exit(130)
