"""
OpenClaw 多租户管理 API
- POST /users  : 创建用户容器（传入 username, api_key, base_url）
- GET  /users/{username} : 查询用户信息（返回 username + 带 token 的访问 URL）
- DELETE /users/{username} : 删除用户容器
- GET  /health : 健康检查
"""

import os
import subprocess
import secrets
import json
import time
import threading
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(title="OpenClaw Manager API")

# ── 配置 ──────────────────────────────────────────────────────────────────────
HOST_ADDRESS = os.getenv("HOST_ADDRESS", "127.0.0.1")
WORKER_IMAGE = os.getenv("WORKER_IMAGE", "openclaw-general-worker:local")
PORT_START   = int(os.getenv("PORT_START", "19000"))
PORT_END     = int(os.getenv("PORT_END",   "19999"))
NGINX_CONF_DIR = Path(os.getenv("NGINX_CONF_DIR", "../nginx/stream.d"))
NGINX_RELOAD_CMD = os.getenv("NGINX_RELOAD_CMD", "nginx -s reload")
DATA_FILE    = Path(os.getenv("DATA_FILE", "./data/users.json"))

# ── 持久化存储 ─────────────────────────────────────────────────────────────────
_lock = threading.Lock()

def _load() -> dict:
    if DATA_FILE.exists():
        return json.loads(DATA_FILE.read_text())
    return {}

def _save(data: dict):
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(data, indent=2))

def _used_ports() -> set[int]:
    return {int(v["port"]) for v in _load().values()}

def _next_port() -> int:
    used = _used_ports()
    for p in range(PORT_START, PORT_END + 1):
        if p not in used:
            return p
    raise RuntimeError("端口池已耗尽")

# ── Nginx 配置 ─────────────────────────────────────────────────────────────────
def _write_nginx(username: str, host_port: int):
    """为用户写入 nginx stream/upstream 配置，将外部端口映射到容器内部 18789"""
    conf = NGINX_CONF_DIR / f"openclaw_{username}.conf"
    conf.parent.mkdir(parents=True, exist_ok=True)
    # 使用 nginx stream 模块做 TCP 代理（openclaw 是 WebSocket + HTTP）
    conf_content = "# auto-generated for user: " + username + "\n"
    conf_content += "server {\n"
    conf_content += "    listen " + str(host_port) + ";\n"
    conf_content += "    proxy_pass openclaw_" + username + "_backend;\n"
    conf_content += "}\n\n"
    conf_content += "upstream openclaw_" + username + "_backend {\n"
    conf_content += "    server openclaw_" + username + ":18789;\n"
    conf_content += "}\n"
    conf.write_text(conf_content)

def _remove_nginx(username: str):
    conf = NGINX_CONF_DIR / f"openclaw_{username}.conf"
    if conf.exists():
        conf.unlink()

def _reload_nginx():
    try:
        subprocess.run(NGINX_RELOAD_CMD.split(), check=True, capture_output=True)
    except subprocess.CalledProcessError as e:
        print(f"[warn] nginx reload 失败: {e.stderr.decode()}")
    except FileNotFoundError:
        print("[warn] nginx 命令未找到，跳过 reload")

# ── Docker 操作 ────────────────────────────────────────────────────────────────
def _container_name(username: str) -> str:
    return f"openclaw_{username}"

def _run_container(username: str, api_key: str, base_url: str, model: str, data_path: str, host_port: int, gateway_token: str, robot_config: dict = None):
    name = _container_name(username)
    # 构建完整的docker命令字符串
    cmd_str = f"docker run -d --name {name} --restart unless-stopped --network openclaw-net -p {host_port}:18789 -e NEARAI_API_KEY={api_key} -e NEARAI_API_URL={base_url} -e NEARAI_MODEL={model} -e OPENCLAW_GATEWAY_TOKEN={gateway_token} -e OPENCLAW_GATEWAY_BIND=lan -e OPENCLAW_AUTO_APPROVE_DEVICES=1 -e OPENCLAW_FORCE_CONFIG_REGEN=1"
    
    # 添加机器人配置环境变量
    if robot_config:
        for key, value in robot_config.items():
            if value:
                cmd_str += f" -e OPENCLAW_{key.upper()}={value}"
    
    # 添加数据挂载
    if data_path:
        # 使用用户指定的本地路径
        cmd_str += f" -v openclaw_config_{username}:/home/agent/.openclaw -v {data_path}:/home/agent/openclaw"
    else:
        # 使用默认的volume
        cmd_str += f" -v openclaw_config_{username}:/home/agent/.openclaw -v openclaw_workspace_{username}:/home/agent/openclaw"
    
    cmd_str += f" {WORKER_IMAGE} openclaw gateway run --bind lan --port 18789"
    
    # 打印命令以便调试
    print(f"[debug] 执行命令: {cmd_str}")
    
    # 使用shell=True执行命令
    subprocess.run(cmd_str, shell=True, check=True, capture_output=True)

def _stop_container(username: str):
    name = _container_name(username)
    subprocess.run(["docker", "rm", "-f", name], capture_output=True)
    # 清理 volume
    subprocess.run(["docker", "volume", "rm", "-f",
                    f"openclaw_config_{username}",
                    f"openclaw_workspace_{username}"], capture_output=True)

def _ensure_network():
    result = subprocess.run(
        ["docker", "network", "inspect", "openclaw-net"],
        capture_output=True
    )
    if result.returncode != 0:
        subprocess.run(["docker", "network", "create", "openclaw-net"], check=True)

# ── 等待容器就绪 ───────────────────────────────────────────────────────────────
def _wait_ready(username: str, timeout: int = 60):
    """轮询容器内 18789 端口直到就绪，返回容器的IP地址"""
    name = _container_name(username)
    deadline = time.time() + timeout
    while time.time() < deadline:
        # 检查容器是否就绪
        r = subprocess.run(
            ["docker", "exec", name,
             "curl", "-fsS", "--max-time", "2", "http://localhost:18789/"],
            capture_output=True
        )
        if r.returncode == 0:
            # 获取容器的IP地址
            r_ip = subprocess.run(
                ["docker", "inspect", "--format", "{{.NetworkSettings.Networks.openclaw-net.IPAddress}}", name],
                capture_output=True, text=True
            )
            if r_ip.returncode == 0:
                return r_ip.stdout.strip()
        time.sleep(3)
    return None

# ── Pydantic 模型 ──────────────────────────────────────────────────────────────
class CreateUserRequest(BaseModel):
    username: str
    api_key: str
    base_url: str = "http://localhost:8010/api/v1"
    model: str = "qwen3-max"
    data_path: Optional[str] = None
    # 机器人配置
    telegram_token: Optional[str] = None
    feishu_app_id: Optional[str] = None
    feishu_app_secret: Optional[str] = None
    dingtalk_app_key: Optional[str] = None
    dingtalk_app_secret: Optional[str] = None
    wecom_corp_id: Optional[str] = None
    wecom_agent_id: Optional[str] = None
    wecom_app_secret: Optional[str] = None
    qq_bot_token: Optional[str] = None

class UserInfo(BaseModel):
    username: str
    port: int
    url: str          # 带 token 的完整访问 URL
    status: str

# ── 路由 ───────────────────────────────────────────────────────────────────────
@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/users")
def get_users():
    """获取所有用户列表"""
    with _lock:
        data = _load()
    users = []
    for username, info in data.items():
        # 检查容器是否在运行
        r = subprocess.run(
            ["docker", "inspect", "--format", "{{.State.Running}}", _container_name(username)],
            capture_output=True, text=True
        )
        status = "running" if r.stdout.strip() == "true" else "stopped"
        
        # 构建URL
        if "container_ip" in info and info["container_ip"]:
            url = f"http://{info['container_ip']}:18789/?token={info['gateway_token']}"
        else:
            url = f"http://{HOST_ADDRESS}:{info['port']}/?token={info['gateway_token']}"
        
        users.append({
            "username": username,
            "port": info["port"],
            "url": url,
            "status": status
        })
    return users


@app.post("/users", response_model=UserInfo, status_code=201)
def create_user(req: CreateUserRequest):
    username = req.username.strip()
    if not username.isalnum() or len(username) > 32:
        raise HTTPException(400, "username 只能包含字母数字，最长 32 位")

    with _lock:
        data = _load()
        if username in data:
            raise HTTPException(409, f"用户 {username} 已存在")

        port = _next_port()
        gateway_token = secrets.token_hex(32)

        # 提取机器人配置
        robot_config = {
            "telegram_token": req.telegram_token,
            "feishu_app_id": req.feishu_app_id,
            "feishu_app_secret": req.feishu_app_secret,
            "dingtalk_app_key": req.dingtalk_app_key,
            "dingtalk_app_secret": req.dingtalk_app_secret,
            "wecom_corp_id": req.wecom_corp_id,
            "wecom_agent_id": req.wecom_agent_id,
            "wecom_app_secret": req.wecom_app_secret,
            "qq_bot_token": req.qq_bot_token,
        }

        # 确保 docker 网络存在
        _ensure_network()

        # 启动容器
        try:
            _run_container(username, req.api_key, req.base_url, req.model, req.data_path, port, gateway_token, robot_config)
        except subprocess.CalledProcessError as e:
            raise HTTPException(500, f"启动容器失败: {e.stderr.decode()}")

        # 写 nginx 配置并 reload
        _write_nginx(username, port)
        _reload_nginx()

        # 持久化
        data[username] = {
            "port": port,
            "gateway_token": gateway_token,
            "base_url": req.base_url,
            "model": req.model,
            "data_path": req.data_path,
            "robot_config": robot_config,
        }
        _save(data)

    # 异步等待就绪并获取容器IP地址（不阻塞响应，客户端可轮询 GET）
    def wait_and_update_ip():
        container_ip = _wait_ready(username)
        if container_ip:
            # 更新用户数据中的容器IP
            with _lock:
                data = _load()
                if username in data:
                    data[username]["container_ip"] = container_ip
                    _save(data)
    
    threading.Thread(target=wait_and_update_ip, daemon=True).start()

    # 暂时返回基于端口的URL，后续会通过轮询更新为容器IP
    url = f"http://{HOST_ADDRESS}:{port}/?token={gateway_token}"
    return UserInfo(username=username, port=port, url=url, status="starting")


@app.get("/users/{username}", response_model=UserInfo)
def get_user(username: str):
    with _lock:
        data = _load()
    if username not in data:
        raise HTTPException(404, f"用户 {username} 不存在")

    info = data[username]
    port = info["port"]
    token = info["gateway_token"]

    # 检查容器是否在运行
    r = subprocess.run(
        ["docker", "inspect", "--format", "{{.State.Running}}", _container_name(username)],
        capture_output=True, text=True
    )
    status = "running" if r.stdout.strip() == "true" else "stopped"

    # 如果容器IP可用，使用容器IP构建URL
    if "container_ip" in info and info["container_ip"]:
        url = f"http://{info['container_ip']}:18789/?token={token}"
    else:
        # 否则使用基于端口的URL
        url = f"http://{HOST_ADDRESS}:{port}/?token={token}"

    return UserInfo(username=username, port=port, url=url, status=status)


@app.delete("/users/{username}", status_code=204)
def delete_user(username: str):
    with _lock:
        data = _load()
        if username not in data:
            raise HTTPException(404, f"用户 {username} 不存在")
        _stop_container(username)
        _remove_nginx(username)
        _reload_nginx()
        del data[username]
        _save(data)
