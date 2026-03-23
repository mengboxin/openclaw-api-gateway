# OpenClaw 多租户管理服务

![GitHub](https://img.shields.io/github/license/openclaw/openclaw-maas)
![GitHub last commit](https://img.shields.io/github/last-commit/openclaw/openclaw-maas)
![Docker](https://img.shields.io/badge/docker-required-blue)
![Python](https://img.shields.io/badge/python-3.8%2B-blue)

基于 OpenClaw 项目改造，实现通过 HTTP API 动态创建隔离的 OpenClaw 用户容器，并通过 nginx stream 代理为每个用户分配独立端口。

## 目录

- [项目结构](#项目结构)
- [快速开始](#快速开始)
  - [1. 配置环境变量](#1-配置环境变量)
  - [2. 构建镜像](#2-构建镜像)
  - [3. 安装并配置 nginx](#3-安装并配置-nginx)
  - [4. 启动服务](#4-启动服务)
  - [5. 创建用户容器](#5-创建用户容器)
  - [6. 查询用户信息](#6-查询用户信息)
  - [7. 删除用户容器](#7-删除用户容器)
- [API 说明](#api-说明)
  - [POST /users 参数说明](#post-users-参数说明)
- [架构说明](#架构说明)
- [扩展端口范围](#扩展端口范围)
- [本地测试](#本地测试)
- [故障排查](#故障排查)

## 项目结构

```
.
├── worker/              # OpenClaw worker 镜像（来自原项目）
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── openclaw.json.template
│   ├── streaming.json
│   └── patch-streaming.js
├── manager-api/         # 管理 API（Python FastAPI）
│   ├── main.py
│   ├── Dockerfile
│   └── requirements.txt
├── nginx/               # nginx stream 代理配置
│   └── stream.d/        # 自动生成的用户配置目录
├── docker-compose.yml   # 仅用于创建网络
├── .env.example
├── build.sh
└── start.sh             # 启动脚本
```

## 快速开始

### 1. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env，填写服务器 IP（本地测试填写 localhost）
```

### 2. 构建镜像

```bash
chmod +x build.sh start.sh
./build.sh
```

### 3. 安装并配置 nginx

在服务器上安装 nginx，并确保 nginx 配置包含 stream 模块。

### 4. 启动服务

#### 启动 manager-api 服务
在一个终端中运行：

```bash
cd manager-api
python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

### 5. 创建用户容器

**注意**：创建用户容器时，API会立即返回响应，此时服务可能尚未完全启动。建议通过轮询GET请求来检查服务是否准备就绪。

#### 基本创建

```bash
curl -X POST http://localhost:8000/users \
  -H "Content-Type: application/json" \
  -d '{
    "username": "alice",
    "api_key": "your-api-key",
    "base_url": "https://api.example.com/v1"
  }'
```

#### 带机器人配置创建

```bash
curl -X POST http://localhost:8000/users \
  -H "Content-Type: application/json" \
  -d '{
    "username": "alice",
    "api_key": "your-api-key",
    "base_url": "https://api.example.com/v1",
    "telegram_token": "your-telegram-bot-token",
    "feishu_app_id": "your-feishu-app-id",
    "feishu_app_secret": "your-feishu-app-secret",
    "dingtalk_app_key": "your-dingtalk-app-key",
    "dingtalk_app_secret": "your-dingtalk-app-secret",
    "wecom_corp_id": "your-wecom-corp-id",
    "wecom_agent_id": "your-wecom-agent-id",
    "wecom_app_secret": "your-wecom-app-secret",
    "qq_bot_token": "your-qq-bot-token"
  }'
```

响应示例：
```json
{
  "username": "alice",
  "port": 19000,
  "url": "http://your.server.ip:19000/?token=abc123...",
  "status": "starting"
}
```

### 6. 查询用户信息（获取带 token 的访问 URL）

**轮询检查服务状态**：建议通过定期查询用户信息来检查服务是否准备就绪。当`status`字段变为`running`时，表示服务已完全启动，可以访问。

```bash
curl http://localhost:8000/users/alice
```

响应示例（服务启动中）：
```json
{
  "username": "alice",
  "port": 19000,
  "url": "http://your.server.ip:19000/?token=abc123...",
  "status": "starting"
}
```

响应示例（服务已启动）：
```json
{
  "username": "alice",
  "port": 19000,
  "url": "http://your.server.ip:19000/?token=abc123...",
  "status": "running"
}
```

### 7. 删除用户容器

```bash
curl -X DELETE http://localhost:8000/users/alice
```

## API 说明

| 方法   | 路径                  | 说明                                      |
|--------|-----------------------|-------------------------------------------|
| GET    | /health               | 健康检查                                  |
| POST   | /users                | 创建用户容器（username, api_key, base_url, 机器人配置）|
| GET    | /users/{username}     | 查询用户信息，返回带 token 的访问 URL      |
| DELETE | /users/{username}     | 删除用户容器及数据                        |

### POST /users 参数说明

| 参数                | 类型   | 必填 | 说明                              |
|---------------------|--------|------|-----------------------------------|
| username            | string | 是   | 用户名，只能包含字母数字，最长 32 位 |
| api_key             | string | 是   | API Key                    |
| base_url            | string | 否   | API URL，默认 http://localhost:8010/api/v1 |
| telegram_token      | string | 否   | Telegram 机器人 token             |
| feishu_app_id       | string | 否   | 飞书应用 ID                        |
| feishu_app_secret   | string | 否   | 飞书应用密钥                      |
| dingtalk_app_key    | string | 否   | 钉钉应用 Key                      |
| dingtalk_app_secret | string | 否   | 钉钉应用密钥                      |
| wecom_corp_id       | string | 否   | 企业微信 Corp ID                  |
| wecom_agent_id      | string | 否   | 企业微信 Agent ID                 |
| wecom_app_secret    | string | 否   | 企业微信应用密钥                  |
| qq_bot_token        | string | 否   | QQ 机器人 token                   |

## 架构说明

```
客户端
  │
  ├─ POST /users ──► manager-api（主机） ──► docker run openclaw_{username}
  │                       │
  │                       └──► 写入 nginx/stream.d/openclaw_{username}.conf
  │                            nginx -s reload
  │
  └─ GET /users/{username} ──► 返回 http://HOST:PORT/?token=TOKEN
                                        │
                                        ▼
                               服务器上的 nginx（stream 代理）
                                        │
                                        ▼
                               容器内 openclaw gateway:18789
```

每个用户容器完全隔离，拥有独立的：
- Docker 容器（`openclaw_{username}`）
- 宿主机端口（19000~19099，可配置）
- openclaw 配置和工作区 volume
- gateway token（已嵌入返回的 URL 中）

## 扩展端口范围

默认支持 100 个用户（19000-19099）。如需更多，更新 `.env` 中的 `PORT_END` 值：

```
PORT_END=19499  # 支持 500 个用户
```

同时确保服务器上的 nginx 配置正确监听这些端口。

## 本地测试

在本地测试时，只需将 `.env` 文件中的 `HOST_ADDRESS` 设置为 `localhost`：

```
HOST_ADDRESS=localhost
```

这样，创建用户时返回的 URL 会使用 `localhost` 作为主机名，方便在本地访问。

## 故障排查

1. **用户容器启动失败**：检查 `docker logs openclaw_{username}` 查看容器日志
2. **访问 URL 显示空白**：检查 nginx 配置文件是否生成在 `nginx/stream.d/` 目录下，以及 nginx 是否正确配置
3. **manager-api 启动失败**：确保 Python 环境已安装，且依赖已安装 `pip install -r manager-api/requirements.txt`
4. **nginx 配置错误**：检查 nginx 错误日志，确保配置文件语法正确

## 许可证

本项目采用 MIT 许可证 - 详见 [LICENSE](LICENSE) 文件

## 贡献

欢迎提交 Issue 和 Pull Request 来改进这个项目！