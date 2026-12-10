#!/usr/bin/env bash
# ==============================================================================
# CS2 In-House Hub — 阿里云 Ubuntu / Debian 一键全自动部署与 HTTPS 升级脚本
# 架构：Node.js 22 + PM2 单实例（fork 模式）+ Nginx 反向代理（含 WebSocket 透传）
# ==============================================================================
set -Eeuo pipefail

REPO_URL="${REPO_URL:-https://github.com/Kn1ght24/cs2_bp.git}"
USE_CN_MIRROR=1
CUSTOM_NODE_MIRROR="${NODE_MIRROR:-}"
CUSTOM_NPM_REGISTRY="${NPM_REGISTRY:-}"

DOMAIN=""
EMAIL=""
HTTP_ONLY=0
NO_ADMIN=0
APP_PORT="${PORT:-3000}"
CUSTOM_APP_DIR=""

TMP_DIR=""

log_info() {
  printf '[INFO] %s\n' "$*"
}

log_warn() {
  printf '[WARN] %s\n' "$*" >&2
}

log_err() {
  printf '[ERROR] %s\n' "$*" >&2
}

cleanup() {
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

on_error() {
  local line="$1"
  log_err "脚本在第 ${line} 行执行失败，请检查上方错误输出。"
}
trap 'on_error $LINENO' ERR

show_help() {
  cat << 'EOF'
用法: sudo bash deploy/aliyun-ubuntu.sh [选项]

选项:
  --domain <域名>    绑定域名并使用 Certbot 自动签发 HTTPS 证书（自动开启 COOKIE_SECURE=true）
  --email <邮箱>     Certbot 证书通知邮箱（配合 --domain 使用，可选）
  --http-only        强制使用纯 IP HTTP 模式（将 COOKIE_SECURE 设为 false）
  --no-admin         首次生成 .env 时留空 ADMIN_KEY（关闭超级管理员模式）
  --port <端口>      指定后端本机监听端口（默认: 3000）
  --app-dir <路径>   指定项目部署目录（默认自动识别仓库目录，否则使用 /opt/cs2_bp）
  --no-cn-mirror     关闭国内镜像源，改用 Node.js / npm 官方源（适合中国香港或海外节点）
  -h, --help         显示本帮助信息

环境变量覆盖:
  REPO_URL           Git 仓库地址（默认: https://github.com/Kn1ght24/cs2_bp.git）
  NODE_MIRROR        Node.js 二进制镜像站地址（默认: https://npmmirror.com/mirrors/node）
  NPM_REGISTRY       npm 仓库镜像地址（默认: https://registry.npmmirror.com）

示例:
  1) 首次无域名纯 IP 部署（中国内地节点）:
     sudo bash deploy/aliyun-ubuntu.sh

  2) 已有域名，一键部署并开启全自动 HTTPS:
     sudo bash deploy/aliyun-ubuntu.sh --domain bp.example.com --email admin@example.com
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      [[ $# -ge 2 ]] || { log_err "--domain 需要提供域名参数"; exit 1; }
      DOMAIN="$2"
      shift 2
      ;;
    --email)
      [[ $# -ge 2 ]] || { log_err "--email 需要提供邮箱参数"; exit 1; }
      EMAIL="$2"
      shift 2
      ;;
    --http-only)
      HTTP_ONLY=1
      shift
      ;;
    --no-admin)
      NO_ADMIN=1
      shift
      ;;
    --port)
      [[ $# -ge 2 ]] || { log_err "--port 需要提供端口号"; exit 1; }
      APP_PORT="$2"
      shift 2
      ;;
    --app-dir)
      [[ $# -ge 2 ]] || { log_err "--app-dir 需要提供目录路径"; exit 1; }
      CUSTOM_APP_DIR="$2"
      shift 2
      ;;
    --no-cn-mirror)
      USE_CN_MIRROR=0
      shift
      ;;
    -h|--help)
      show_help
      exit 0
      ;;
    *)
      log_err "未知参数: $1（使用 --help 查看可用选项）"
      exit 1
      ;;
  esac
done

# ------------------------------------------------------------------------------
# 1. 前置权限、系统与输入合法性校验
# ------------------------------------------------------------------------------
if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  log_err "请使用 root 权限运行本脚本，例如: sudo bash $0"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  log_err "未检测到 apt-get，本脚本仅适用于 Ubuntu / Debian 系统。"
  exit 1
fi

if [[ -n "$DOMAIN" && "$HTTP_ONLY" -eq 1 ]]; then
  log_err "--domain 与 --http-only 不能同时指定。"
  exit 1
fi

if [[ -n "$DOMAIN" ]]; then
  DOMAIN="${DOMAIN#http://}"
  DOMAIN="${DOMAIN#https://}"
  DOMAIN="${DOMAIN%%/*}"
  DOMAIN_RE='^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$'
  if [[ ! "$DOMAIN" =~ $DOMAIN_RE ]]; then
    log_err "域名格式不合法: $DOMAIN（示例: bp.example.com）"
    exit 1
  fi
fi

if [[ -n "$EMAIL" ]]; then
  EMAIL_RE='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  if [[ ! "$EMAIL" =~ $EMAIL_RE ]]; then
    log_err "邮箱格式不合法: $EMAIL"
    exit 1
  fi
  if [[ -z "$DOMAIN" ]]; then
    log_warn "未指定 --domain，--email 参数将在纯 HTTP 模式下被忽略。"
  fi
fi

if [[ ! "$APP_PORT" =~ ^[0-9]+$ ]] || (( APP_PORT < 1 || APP_PORT > 65535 )); then
  log_err "端口号必须是 1 到 65535 之间的整数: $APP_PORT"
  exit 1
fi

if [[ "$USE_CN_MIRROR" -eq 1 ]]; then
  NODE_MIRROR="${CUSTOM_NODE_MIRROR:-https://npmmirror.com/mirrors/node}"
  NPM_REGISTRY="${CUSTOM_NPM_REGISTRY:-https://registry.npmmirror.com}"
else
  NODE_MIRROR="${CUSTOM_NODE_MIRROR:-https://nodejs.org/dist}"
  NPM_REGISTRY="${CUSTOM_NPM_REGISTRY:-https://registry.npmjs.org}"
fi

# 确定部署根目录
if [[ -n "$CUSTOM_APP_DIR" ]]; then
  APP_DIR="${CUSTOM_APP_DIR%/}"
  [[ -n "$APP_DIR" ]] || APP_DIR="/"
else
  SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
  DETECTED_APP_DIR=""
  if [[ -n "$SCRIPT_SOURCE" && -f "$SCRIPT_SOURCE" ]]; then
    SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_SOURCE")" && pwd)"
    CANDIDATE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
    if [[ -f "$CANDIDATE_DIR/package.json" && -f "$CANDIDATE_DIR/server/index.js" ]]; then
      DETECTED_APP_DIR="$CANDIDATE_DIR"
    fi
  fi
  APP_DIR="${DETECTED_APP_DIR:-/opt/cs2_bp}"
fi

log_info "部署目录: $APP_DIR"
log_info "运行模式: $([[ -n "$DOMAIN" ]] && echo "域名 HTTPS ($DOMAIN)" || echo "纯 IP HTTP (COOKIE_SECURE=false)")"
log_info "加速源模式: $([[ "$USE_CN_MIRROR" -eq 1 ]] && echo "国内镜像 ($NPM_REGISTRY)" || echo "官方源 ($NPM_REGISTRY)")"

# ------------------------------------------------------------------------------
# 2. 安装系统基础依赖、Node.js 22 与 PM2
# ------------------------------------------------------------------------------
export DEBIAN_FRONTEND=noninteractive
log_info "正在更新软件源并安装基础依赖 (curl/git/openssl/nginx)..."
apt-get update -y
apt-get install -y curl ca-certificates gnupg xz-utils openssl git nginx

install_node_22() {
  local raw_arch node_arch
  raw_arch="$(uname -m)"
  case "$raw_arch" in
    x86_64|amd64)
      node_arch="x64"
      ;;
    aarch64|arm64)
      node_arch="arm64"
      ;;
    *)
      log_err "暂不支持的 CPU 架构: $raw_arch（仅支持 x86_64 与 arm64）"
      exit 1
      ;;
  esac

  TMP_DIR="$(mktemp -d)"
  local active_mirror="$NODE_MIRROR"
  local shasums_file="$TMP_DIR/SHASUMS256.txt"

  log_info "正在获取 Node.js 22 校验清单 (${active_mirror})..."
  if ! curl -fsSL --retry 2 --connect-timeout 10 "${active_mirror}/latest-v22.x/SHASUMS256.txt" -o "$shasums_file"; then
    if [[ "$active_mirror" != "https://nodejs.org/dist" ]]; then
      log_warn "镜像站校验清单拉取失败，尝试回退官方源 https://nodejs.org/dist ..."
      active_mirror="https://nodejs.org/dist"
      curl -fsSL --retry 2 --connect-timeout 15 "${active_mirror}/latest-v22.x/SHASUMS256.txt" -o "$shasums_file"
    else
      log_err "无法获取 Node.js 22 校验清单。"
      exit 1
    fi
  fi

  local sha_line expected_sha tarball_name
  sha_line="$(grep -E "node-v22\.[0-9]+\.[0-9]+-linux-${node_arch}\.tar\.xz$" "$shasums_file" | head -n 1 || true)"
  if [[ -z "$sha_line" ]]; then
    log_err "未能从 SHASUMS256.txt 匹配到 linux-${node_arch} 安装包。"
    exit 1
  fi

  expected_sha="$(awk '{print $1}' <<< "$sha_line")"
  tarball_name="$(awk '{print $2}' <<< "$sha_line")"

  log_info "正在下载 ${tarball_name}..."
  if ! curl -fL --retry 2 --connect-timeout 15 "${active_mirror}/latest-v22.x/${tarball_name}" -o "$TMP_DIR/$tarball_name"; then
    if [[ "$active_mirror" != "https://nodejs.org/dist" ]]; then
      log_warn "镜像站下载安装包失败，回退官方源下载..."
      curl -fL --retry 2 --connect-timeout 15 "https://nodejs.org/dist/latest-v22.x/${tarball_name}" -o "$TMP_DIR/$tarball_name"
    else
      log_err "Node.js 安装包下载失败。"
      exit 1
    fi
  fi

  log_info "正在校验 SHA256..."
  (
    cd "$TMP_DIR"
    printf '%s  %s\n' "$expected_sha" "$tarball_name" | sha256sum -c -
  )

  log_info "正在安装 Node.js 22 至 /usr/local/lib/nodejs/node-v22..."
  rm -rf /usr/local/lib/nodejs/node-v22
  mkdir -p /usr/local/lib/nodejs/node-v22
  tar -xJf "$TMP_DIR/$tarball_name" -C /usr/local/lib/nodejs/node-v22 --strip-components=1

  local bin_name
  for bin_name in node npm npx corepack; do
    if [[ -x "/usr/local/lib/nodejs/node-v22/bin/$bin_name" ]]; then
      ln -sf "/usr/local/lib/nodejs/node-v22/bin/$bin_name" "/usr/local/bin/$bin_name"
    fi
  done

  cat > /etc/profile.d/nodejs.sh << 'EOF'
export PATH="/usr/local/lib/nodejs/node-v22/bin:$PATH"
EOF
  chmod 644 /etc/profile.d/nodejs.sh
  export PATH="/usr/local/lib/nodejs/node-v22/bin:$PATH"
}

NEED_NODE_INSTALL=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [[ "$NODE_MAJOR" =~ ^[0-9]+$ ]] && (( NODE_MAJOR >= 20 )); then
    NEED_NODE_INSTALL=0
    log_info "检测到已安装 Node.js $(node -v)，直接复用。"
  else
    log_warn "当前 Node.js 版本 $(node -v) 低于 20，将升级安装 Node.js 22。"
  fi
fi

if [[ "$NEED_NODE_INSTALL" -eq 1 ]]; then
  install_node_22
  log_info "Node.js 安装完成: $(node -v)"
fi

if [[ "$USE_CN_MIRROR" -eq 1 ]]; then
  npm config set registry "$NPM_REGISTRY" >/dev/null 2>&1 || true
fi

if ! command -v pm2 >/dev/null 2>&1; then
  log_info "正在全局安装 PM2..."
  if ! npm install -g pm2 --registry="$NPM_REGISTRY"; then
    if [[ "$NPM_REGISTRY" != "https://registry.npmjs.org" ]]; then
      log_warn "镜像源安装 PM2 失败，尝试回退官方源 https://registry.npmjs.org ..."
      npm_config_registry="https://registry.npmjs.org" npm install -g pm2 --registry="https://registry.npmjs.org" --fetch-retries=4 --fetch-retry-mintimeout=5000
    else
      log_err "PM2 全局安装失败。"
      exit 1
    fi
  fi
fi

PM2_BIN="$(command -v pm2 || true)"
if [[ -z "$PM2_BIN" ]]; then
  NPM_GLOBAL_PREFIX="$(npm prefix -g 2>/dev/null || true)"
  if [[ -n "$NPM_GLOBAL_PREFIX" && -x "$NPM_GLOBAL_PREFIX/bin/pm2" ]]; then
    PM2_BIN="$NPM_GLOBAL_PREFIX/bin/pm2"
  fi
fi
if [[ -z "$PM2_BIN" || ! -x "$PM2_BIN" ]]; then
  log_err "无法定位 pm2 可执行文件，请检查 Node.js 全局安装路径。"
  exit 1
fi
if [[ "$PM2_BIN" != "/usr/local/bin/pm2" ]]; then
  ln -sf "$PM2_BIN" /usr/local/bin/pm2
fi

# ------------------------------------------------------------------------------
# 3. 准备代码仓库、安装依赖并编译前端产物
# ------------------------------------------------------------------------------
if [[ ! -f "$APP_DIR/package.json" ]]; then
  if [[ -d "$APP_DIR" && -n "$(ls -A "$APP_DIR" 2>/dev/null || true)" ]]; then
    log_err "目标目录 $APP_DIR 已存在且非空，但未找到 package.json，请先清空或通过 --app-dir 指定新路径。"
    exit 1
  fi
  log_info "未检测到项目代码，正在从 $REPO_URL 克隆至 $APP_DIR..."
  mkdir -p "$(dirname "$APP_DIR")"
  git clone "$REPO_URL" "$APP_DIR"
fi

git config --global --add safe.directory "$APP_DIR" >/dev/null 2>&1 || true

if [[ -r /proc/meminfo ]]; then
  MEM_TOTAL_KB="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  SWAP_TOTAL_KB="$(awk '/^SwapTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  if [[ "$MEM_TOTAL_KB" =~ ^[0-9]+$ ]] && (( MEM_TOTAL_KB > 0 && MEM_TOTAL_KB < 1536000 )) && (( SWAP_TOTAL_KB < 262144 )); then
    log_warn "检测到主机物理内存小于 1.5GB 且无充足 Swap，已临时限制 Node 编译堆内存 (--max-old-space-size=768) 以防止 OOM。"
    export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=768"
  fi
fi

run_npm_ci() {
  if ! npm ci --registry="$NPM_REGISTRY"; then
    if [[ "$NPM_REGISTRY" != "https://registry.npmjs.org" ]]; then
      log_warn "镜像源 (${NPM_REGISTRY}) 依赖拉取失败（可能部分最新版本尚未同步），自动回退官方源 https://registry.npmjs.org ..."
      npm_config_registry="https://registry.npmjs.org" npm ci --registry="https://registry.npmjs.org" --fetch-retries=4 --fetch-retry-mintimeout=5000
    else
      log_err "npm ci 安装依赖失败。"
      return 1
    fi
  fi
}

log_info "正在安装依赖并编译前端静态产物..."
(
  cd "$APP_DIR"
  run_npm_ci
  npm run build
)

if [[ ! -f "$APP_DIR/dist/index.html" ]]; then
  log_err "未找到构建产物 $APP_DIR/dist/index.html，前端编译可能失败。"
  exit 1
fi

if [[ ! -f "$APP_DIR/deploy/ecosystem.config.cjs" ]]; then
  log_err "未找到 $APP_DIR/deploy/ecosystem.config.cjs，请确保仓库已拉取最新版本。"
  exit 1
fi

# ------------------------------------------------------------------------------
# 4. 安全生成或幂等更新 .env（严格保留已有密钥）
# ------------------------------------------------------------------------------
upsert_env_kv() {
  local env_file="$1"
  local key="$2"
  local val="$3"
  local tmp_file
  tmp_file="$(mktemp "$(dirname "$env_file")/.env.tmp.XXXXXX")"
  if [[ -f "$env_file" ]]; then
    grep -vE "^${key}=" "$env_file" > "$tmp_file" || true
  fi
  printf '%s=%s\n' "$key" "$val" >> "$tmp_file"
  chmod 600 "$tmp_file"
  mv -f "$tmp_file" "$env_file"
}

get_env_val() {
  local env_file="$1"
  local key="$2"
  grep -E "^${key}=" "$env_file" 2>/dev/null | tail -n 1 | cut -d '=' -f 2- || true
}

ENV_FILE="$APP_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  log_info "正在生成全新生产配置文件 $ENV_FILE..."
  GENERATED_SESSION_SECRET="$(openssl rand -hex 32)"
  if [[ "$NO_ADMIN" -eq 1 ]]; then
    GENERATED_ADMIN_KEY=""
  else
    GENERATED_ADMIN_KEY="cs2adm_$(openssl rand -hex 16)"
  fi

  # 域名模式先以 false 启动，待 Certbot 证书签发成功后再切换为 true，避免签发失败影响本机健康检查
  cat > "$ENV_FILE" << EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=${APP_PORT}
SESSION_SECRET=${GENERATED_SESSION_SECRET}
ADMIN_KEY=${GENERATED_ADMIN_KEY}
TRUST_PROXY=1
COOKIE_SECURE=false
CORS_ORIGIN=
EOF
  chmod 600 "$ENV_FILE"
else
  log_info "检测到已有 $ENV_FILE，保留原有密钥并更新运行参数..."
  EXISTING_SECRET="$(get_env_val "$ENV_FILE" "SESSION_SECRET")"
  if [[ -z "$EXISTING_SECRET" || ${#EXISTING_SECRET} -lt 16 || "$EXISTING_SECRET" == "replace_with_a_strong_random_secret" ]]; then
    log_warn "原有 SESSION_SECRET 缺失或过弱，已自动替换为新的 64 位随机密钥。"
    upsert_env_kv "$ENV_FILE" "SESSION_SECRET" "$(openssl rand -hex 32)"
  fi
  upsert_env_kv "$ENV_FILE" "NODE_ENV" "production"
  upsert_env_kv "$ENV_FILE" "HOST" "127.0.0.1"
  upsert_env_kv "$ENV_FILE" "PORT" "$APP_PORT"
  upsert_env_kv "$ENV_FILE" "TRUST_PROXY" "1"
  if [[ "$HTTP_ONLY" -eq 1 ]]; then
    upsert_env_kv "$ENV_FILE" "COOKIE_SECURE" "false"
  fi
  chmod 600 "$ENV_FILE"
fi

# ------------------------------------------------------------------------------
# 5. 使用 PM2 单实例守护启动并配置开机自启
# ------------------------------------------------------------------------------
log_info "正在通过 PM2 启动单实例服务 (cs2-hub)..."
(
  cd "$APP_DIR"
  pm2 delete cs2-hub >/dev/null 2>&1 || true
  pm2 start "$APP_DIR/deploy/ecosystem.config.cjs"
  pm2 save
  pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true
  pm2 save
)

# ------------------------------------------------------------------------------
# 6. 配置 Nginx 反向代理（含 Socket.IO WebSocket 透传）及可选 HTTPS
# ------------------------------------------------------------------------------
log_info "正在写入 Nginx 反向代理配置..."
mkdir -p /etc/nginx/conf.d /etc/nginx/sites-available /etc/nginx/sites-enabled

cat > /etc/nginx/conf.d/cs2-hub-map.conf << 'EOF'
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
EOF

if [[ -n "$DOMAIN" ]]; then
  LISTEN_V4="listen 80;"
  LISTEN_V6="listen [::]:80;"
  SERVER_NAME_VALUE="$DOMAIN"
else
  LISTEN_V4="listen 80 default_server;"
  LISTEN_V6="listen [::]:80 default_server;"
  SERVER_NAME_VALUE="_"
  rm -f /etc/nginx/sites-enabled/default
fi

cat > /etc/nginx/sites-available/cs2-hub << EOF
server {
    ${LISTEN_V4}
    ${LISTEN_V6}
    server_name ${SERVER_NAME_VALUE};

    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;

        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;

        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;

        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
}
EOF

ln -sf /etc/nginx/sites-available/cs2-hub /etc/nginx/sites-enabled/cs2-hub
nginx -t
systemctl enable --now nginx
systemctl reload nginx

if [[ -n "$DOMAIN" ]]; then
  log_info "正在安装 Certbot 并为 ${DOMAIN} 申请 Let's Encrypt HTTPS 证书..."
  apt-get install -y certbot python3-certbot-nginx
  CERTBOT_ARGS=(--nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect)
  if [[ -n "$EMAIL" ]]; then
    CERTBOT_ARGS+=(-m "$EMAIL")
  else
    CERTBOT_ARGS+=(--register-unsafely-without-email)
  fi
  certbot "${CERTBOT_ARGS[@]}"

  log_info "HTTPS 证书配置完成，正在开启 COOKIE_SECURE=true 并重启服务..."
  upsert_env_kv "$ENV_FILE" "COOKIE_SECURE" "true"
  (
    cd "$APP_DIR"
    pm2 restart cs2-hub --update-env
  )
fi

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  log_info "检测到 UFW 防火墙处于启用状态，自动放行 80/tcp 与 443/tcp..."
  ufw allow 80/tcp >/dev/null || true
  ufw allow 443/tcp >/dev/null || true
fi

# ------------------------------------------------------------------------------
# 7. 健康检查验收与公网地址探测
# ------------------------------------------------------------------------------
log_info "正在等待后端健康检查通过 (http://127.0.0.1:${APP_PORT}/healthz)..."
HEALTH_OK=0
for _ in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/healthz" 2>/dev/null | grep -q '"ok":true'; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  log_err "后端健康检查超时未通过，请运行 pm2 logs cs2-hub 排查日志。"
  exit 1
fi

PROXY_HEALTH_OK=0
if [[ -n "$DOMAIN" ]]; then
  if curl -fsS --max-time 6 "https://${DOMAIN}/healthz" >/dev/null 2>&1 || \
     curl -fsSk --max-time 6 --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/healthz" >/dev/null 2>&1; then
    PROXY_HEALTH_OK=1
  fi
else
  if curl -fsS --max-time 5 "http://127.0.0.1/healthz" >/dev/null 2>&1; then
    PROXY_HEALTH_OK=1
  fi
fi

if [[ "$PROXY_HEALTH_OK" -ne 1 ]]; then
  log_warn "Nginx 反向代理健康检查未能立即连通，请检查 /var/log/nginx/error.log 与安全组配置。"
fi

detect_public_ip() {
  local ip=""
  ip="$(curl -fsS --connect-timeout 1 --max-time 2 http://100.100.100.200/latest/meta-data/eipv4 2>/dev/null || true)"
  if [[ -z "$ip" ]]; then
    ip="$(curl -fsS --connect-timeout 1 --max-time 2 http://100.100.100.200/latest/meta-data/public-ipv4 2>/dev/null || true)"
  fi
  if [[ -z "$ip" ]]; then
    ip="$(curl -fsS --connect-timeout 2 --max-time 3 https://ifconfig.me 2>/dev/null || true)"
  fi
  ip="$(tr -d '[:space:]' <<< "$ip")"
  if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    printf '%s' "$ip"
  else
    printf '<你的阿里云公网IP>'
  fi
}

PUBLIC_IP="$(detect_public_ip)"
ACCESS_URL=""
if [[ -n "$DOMAIN" ]]; then
  ACCESS_URL="https://${DOMAIN}"
else
  ACCESS_URL="http://${PUBLIC_IP}"
fi

echo ""
echo "=============================================================================="
echo "  CS2 In-House Hub 部署完成！"
echo "=============================================================================="
echo "  访问地址       : ${ACCESS_URL}"
echo "  部署目录       : ${APP_DIR}"
echo "  安全组提醒     : 请确认阿里云安全组已放行 80 端口（HTTPS 需同时放行 443），无需放行 ${APP_PORT}"
echo "  查看管理员密钥 : sudo grep '^ADMIN_KEY=' ${APP_DIR}/.env"
echo "  查看运行日志   : pm2 logs cs2-hub"
echo "  日常一键更新   : sudo bash ${APP_DIR}/deploy/update.sh"
if [[ -z "$DOMAIN" ]]; then
  echo "  后续升级 HTTPS : 绑定域名 A 记录后运行:"
  echo "                   sudo bash ${APP_DIR}/deploy/aliyun-ubuntu.sh --domain 你的域名"
fi
echo "=============================================================================="
