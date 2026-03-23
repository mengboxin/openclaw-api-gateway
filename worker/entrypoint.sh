#!/bin/bash
set -eu -o pipefail

# 安全提示：永远不要在日志中打印以下变量的值：
# NEARAI_API_KEY, OPENCLAW_GATEWAY_TOKEN, SSH_PUBKEY

mkdir -p /home/agent/.openclaw /home/agent/openclaw
chown -R agent:agent /home/agent/.openclaw /home/agent/openclaw

# ── SSH 配置 ──────────────────────────────────────────────────────────────────
setup_ssh() {
  if [ -n "${SSH_PUBKEY:-}" ]; then
    mkdir -p /home/agent/.ssh
    echo "${SSH_PUBKEY}" > /home/agent/.ssh/authorized_keys
    [ -n "${BASTION_SSH_PUBKEY:-}" ] && echo "${BASTION_SSH_PUBKEY}" >> /home/agent/.ssh/authorized_keys
    chmod 755 /home/agent && chmod 700 /home/agent/.ssh && chmod 600 /home/agent/.ssh/authorized_keys
    chown -R agent:agent /home/agent/.ssh
    mkdir -p /run/sshd && chmod 0755 /run/sshd
    passwd -d agent 2>/dev/null || usermod -U agent 2>/dev/null || true
    /usr/sbin/sshd -f /dev/null \
      -o Port=2222 -o ListenAddress=0.0.0.0 \
      -o HostKey=/home/agent/ssh/ssh_host_ed25519_key \
      -o AuthorizedKeysFile=/home/agent/.ssh/authorized_keys \
      -o PasswordAuthentication=no -o PermitRootLogin=no \
      -o PidFile=/home/agent/ssh/sshd.pid \
      -o StrictModes=yes -o UsePAM=yes \
      -o AcceptEnv="LANG LC_*" -o PrintMotd=no 2>&1 && echo "SSH 守护进程已启动" || echo "警告：SSH 启动失败" >&2
  else
    echo "警告：未设置 SSH_PUBKEY，SSH 访问不可用" >&2
  fi
  chown -R agent:agent /home/agent/.ssh 2>/dev/null || true
}

setup_ssh

# ── OpenClaw 配置生成 ─────────────────────────────────────────────────────────
if [ -z "${NEARAI_API_KEY:-}" ]; then
  echo "警告：NEARAI_API_KEY 未设置，使用占位符" >&2
  NEARAI_API_KEY=nearai-api-key
  export NEARAI_API_KEY
fi

if [ -z "${OPENCLAW_GATEWAY_TOKEN:-}" ]; then
  OPENCLAW_GATEWAY_TOKEN=$(openssl rand -hex 32)
  export OPENCLAW_GATEWAY_TOKEN
fi

if [ -z "${NEARAI_API_URL:-}" ]; then
  NEARAI_API_URL=https://cloud-api.near.ai/v1
  export NEARAI_API_URL
fi

if [ -z "${NEARAI_MODEL:-}" ]; then
  NEARAI_MODEL=qwen3-max
  export NEARAI_MODEL
fi

mkdir -p /home/agent/.openclaw
chmod 700 /home/agent/.openclaw 2>/dev/null || true

FORCE_REGEN="${OPENCLAW_FORCE_CONFIG_REGEN:-0}"
if [ ! -f /home/agent/.openclaw/openclaw.json ] || [ "${FORCE_REGEN}" = "1" ]; then
  echo "从模板生成配置文件..."
  [ ! -f /app/openclaw.json.template ] && echo "错误：模板文件不存在" >&2 && exit 1
  export OPENCLAW_GATEWAY_BIND="${OPENCLAW_GATEWAY_BIND:-lan}"
  envsubst < /app/openclaw.json.template > /home/agent/.openclaw/openclaw.json.tmp
  chown agent:agent /home/agent/.openclaw/openclaw.json.tmp
  chmod 600 /home/agent/.openclaw/openclaw.json.tmp
  mv -f /home/agent/.openclaw/openclaw.json.tmp /home/agent/.openclaw/openclaw.json
  echo "配置文件已生成"
fi

if [ ! -f /home/agent/.openclaw/streaming.json ] || [ "${FORCE_REGEN}" = "1" ]; then
  [ -f /app/streaming.json ] && cp /app/streaming.json /home/agent/.openclaw/streaming.json.tmp \
    && chown agent:agent /home/agent/.openclaw/streaming.json.tmp \
    && chmod 600 /home/agent/.openclaw/streaming.json.tmp \
    && mv -f /home/agent/.openclaw/streaming.json.tmp /home/agent/.openclaw/streaming.json
fi

# ── 机器人配置 ────────────────────────────────────────────────────────────────
# 注意：当前OpenClaw版本不支持integrations配置，将在未来版本中添加支持
if [ -n "${OPENCLAW_TELEGRAM_TOKEN:-}" ] || [ -n "${OPENCLAW_FEISHU_APP_ID:-}" ] || [ -n "${OPENCLAW_DINGTALK_APP_KEY:-}" ] || [ -n "${OPENCLAW_WECOM_CORP_ID:-}" ] || [ -n "${OPENCLAW_QQ_BOT_TOKEN:-}" ]; then
  echo "警告：机器人配置已接收，但当前OpenClaw版本不支持集成功能"
  echo "这些配置将被保存但不会生效，敬请期待未来版本的支持"
fi

mkdir -p /home/agent/openclaw
chmod 700 /home/agent/openclaw 2>/dev/null || true

# ── 自动批准设备配对 ──────────────────────────────────────────────────────────
AUTO_APPROVE_DEVICES="${OPENCLAW_AUTO_APPROVE_DEVICES:-0}"
AUTO_APPROVE_FLAG="/home/agent/.openclaw/.device_approved"

start_auto_approve_daemon() {
  if [ "$AUTO_APPROVE_DEVICES" = "1" ]; then
    (
      sleep 10
      GATEWAY_PORT=$(jq -r '.gateway.port // 18789' /home/agent/.openclaw/openclaw.json 2>/dev/null || echo 18789)
      GATEWAY_TOKEN=$(jq -r '.gateway.auth.token // empty' /home/agent/.openclaw/openclaw.json 2>/dev/null || true)
      [ -z "$GATEWAY_TOKEN" ] && echo "警告：无法读取 gateway token" >&2 && exit 1
      LOOPBACK_ARGS="--url ws://127.0.0.1:${GATEWAY_PORT} --token ${GATEWAY_TOKEN}"
      while true; do
        [ -f "$AUTO_APPROVE_FLAG" ] && exit 0
        PENDING=$(runuser -p -u agent -- env HOME=/home/agent openclaw devices list --json $LOOPBACK_ARGS 2>/dev/null || echo '{"pending":[]}')
        FIRST_REQUEST_ID=$(echo "$PENDING" | jq -r '.pending[0]?.requestId // empty' 2>/dev/null)
        if [ -n "$FIRST_REQUEST_ID" ]; then
          runuser -p -u agent -- env HOME=/home/agent openclaw devices approve "$FIRST_REQUEST_ID" $LOOPBACK_ARGS 2>/dev/null \
            && touch "$AUTO_APPROVE_FLAG" && chown agent:agent "$AUTO_APPROVE_FLAG" 2>/dev/null || true \
            && echo "首个设备已自动批准" && exit 0
        fi
        sleep 5
      done
    ) &
  fi
}

mkdir -p /home/agent/.openclaw/{identity,credentials,cron,agents,canvas}
chown -R agent:agent /home/agent/.openclaw /home/agent/openclaw

start_auto_approve_daemon

# ── 配置完整性校验 ────────────────────────────────────────────────────────────
validate_config() {
  local cfg="/home/agent/.openclaw/openclaw.json"
  [ ! -f "$cfg" ] && return 1
  local primary
  primary=$(jq -r '.agents.defaults.model.primary // empty' "$cfg" 2>/dev/null) || true
  [ -z "$primary" ] && return 1
  return 0
}

restore_config() {
  echo "从模板恢复配置..."
  export OPENCLAW_GATEWAY_BIND="${OPENCLAW_GATEWAY_BIND:-lan}"
  envsubst < /app/openclaw.json.template > /home/agent/.openclaw/openclaw.json.tmp
  chown agent:agent /home/agent/.openclaw/openclaw.json.tmp
  chmod 600 /home/agent/.openclaw/openclaw.json.tmp
  mv -f /home/agent/.openclaw/openclaw.json.tmp /home/agent/.openclaw/openclaw.json
}

# ── 主循环（自动重启）────────────────────────────────────────────────────────
RESTART_DELAY="${OPENCLAW_RESTART_DELAY:-5}"
LAUNCH_COUNT=0

while true; do
  LAUNCH_COUNT=$((LAUNCH_COUNT + 1))
  echo "启动 #$LAUNCH_COUNT: $*"
  [ "$LAUNCH_COUNT" -eq 1 ] && chown -R agent:agent /home/agent/.openclaw /home/agent/openclaw 2>/dev/null || true
  validate_config || restore_config
  runuser -p -u agent -- env HOME=/home/agent "$@" --allow-unconfigured && EXIT_CODE=$? || EXIT_CODE=$?
  echo "进程退出码 $EXIT_CODE，${RESTART_DELAY}s 后重启..."
  sleep "$RESTART_DELAY"
done
