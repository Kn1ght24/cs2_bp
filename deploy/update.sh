#!/usr/bin/env bash
# ==============================================================================
# CS2 In-House Hub — 日常一键拉取更新、重新编译并重启 PM2 服务脚本
# 注意：重启会清空内存中的实时房间状态，请在无对局进行时执行更新。
# ==============================================================================
set -Eeuo pipefail

USE_CN_MIRROR=1
CUSTOM_NPM_REGISTRY="${NPM_REGISTRY:-}"
CUSTOM_APP_DIR=""
BRANCH="${GIT_BRANCH:-main}"

log_info() {
  printf '[INFO] %s\n' "$*"
}

log_warn() {
  printf '[WARN] %s\n' "$*" >&2
}

log_err() {
  printf '[ERROR] %s\n' "$*" >&2
}

show_help() {
  cat << 'EOF'
用法: sudo bash deploy/update.sh [选项]

选项:
  --app-dir <路径>   指定项目部署目录（默认自动识别脚本上级目录）
  --no-cn-mirror     使用 npm 官方源而非国内镜像源
  -h, --help         显示本帮助信息
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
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

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  log_err "请使用 root 权限运行本脚本，例如: sudo bash $0"
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  log_err "未找到 git 命令。"
  exit 1
fi

if ! command -v pm2 >/dev/null 2>&1; then
  log_err "未找到 pm2 命令，请先运行 deploy/aliyun-ubuntu.sh 完成初始化部署。"
  exit 1
fi

if [[ -n "$CUSTOM_APP_DIR" ]]; then
  APP_DIR="${CUSTOM_APP_DIR%/}"
  [[ -n "$APP_DIR" ]] || APP_DIR="/"
else
  SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
  if [[ -n "$SCRIPT_SOURCE" && -f "$SCRIPT_SOURCE" ]]; then
    SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_SOURCE")" && pwd)"
    APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
  else
    APP_DIR="/opt/cs2_bp"
  fi
fi

if [[ ! -f "$APP_DIR/package.json" || ! -d "$APP_DIR/.git" ]]; then
  log_err "目录 $APP_DIR 不是有效的 cs2_bp Git 仓库。"
  exit 1
fi

if [[ "$USE_CN_MIRROR" -eq 1 ]]; then
  NPM_REGISTRY="${CUSTOM_NPM_REGISTRY:-https://registry.npmmirror.com}"
else
  NPM_REGISTRY="${CUSTOM_NPM_REGISTRY:-https://registry.npmjs.org}"
fi

git config --global --add safe.directory "$APP_DIR" >/dev/null 2>&1 || true

cd "$APP_DIR"

if ! git diff --quiet || ! git diff --cached --quiet; then
  log_err "检测到工作区存在未提交的本地修改，已中止更新以防止覆盖；请先处理或清理修改。"
  exit 1
fi

if [[ -r /proc/meminfo ]]; then
  MEM_TOTAL_KB="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  SWAP_TOTAL_KB="$(awk '/^SwapTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  if [[ "$MEM_TOTAL_KB" =~ ^[0-9]+$ ]] && (( MEM_TOTAL_KB > 0 && MEM_TOTAL_KB < 1536000 )) && (( SWAP_TOTAL_KB < 262144 )); then
    export NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=768"
  fi
fi

log_info "正在从 origin/${BRANCH} 拉取最新代码..."
git pull --ff-only origin "$BRANCH"

log_info "正在安装依赖并重新编译前端产物..."
if ! npm ci --registry="$NPM_REGISTRY"; then
  if [[ "$NPM_REGISTRY" != "https://registry.npmjs.org" ]]; then
    log_warn "镜像源 (${NPM_REGISTRY}) 依赖拉取失败（可能部分最新版本尚未同步），自动回退官方源 https://registry.npmjs.org ..."
    npm_config_registry="https://registry.npmjs.org" npm ci --registry="https://registry.npmjs.org" --fetch-retries=4 --fetch-retry-mintimeout=5000
  else
    log_err "npm ci 安装依赖失败。"
    exit 1
  fi
fi
npm run build

if [[ ! -f "$APP_DIR/dist/index.html" ]]; then
  log_err "未找到构建产物 $APP_DIR/dist/index.html，更新中止。"
  exit 1
fi

log_info "正在重启 PM2 服务 (cs2-hub)..."
if pm2 describe cs2-hub >/dev/null 2>&1; then
  pm2 restart cs2-hub --update-env
else
  pm2 start "$APP_DIR/deploy/ecosystem.config.cjs"
fi
pm2 save >/dev/null 2>&1 || true

APP_PORT="3000"
if [[ -f "$APP_DIR/.env" ]]; then
  ENV_PORT="$(grep -E '^PORT=' "$APP_DIR/.env" 2>/dev/null | tail -n 1 | cut -d '=' -f 2- || true)"
  if [[ "$ENV_PORT" =~ ^[0-9]+$ ]] && (( ENV_PORT >= 1 && ENV_PORT <= 65535 )); then
    APP_PORT="$ENV_PORT"
  fi
fi

log_info "正在校验健康检查 http://127.0.0.1:${APP_PORT}/healthz..."
HEALTH_OK=0
HEALTH_BODY=""
for _ in $(seq 1 15); do
  HEALTH_BODY="$(curl -fsS "http://127.0.0.1:${APP_PORT}/healthz" 2>/dev/null || true)"
  if [[ "$HEALTH_BODY" == *'"ok":true'* ]]; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  log_err "健康检查未通过，请运行 pm2 logs cs2-hub 查看详情。"
  exit 1
fi

log_info "更新成功！当前版本: $(git rev-parse --short HEAD) | 健康检查: ${HEALTH_BODY}"
