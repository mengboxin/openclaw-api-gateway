# OpenClaw API Gateway

FastAPI + Docker + Traefik 动态容器管理系统

## 功能特性

- ✅ POST 请求创建容器（传入用户名、API Key、Base URL）
- ✅ GET 请求获取访问 URL（带令牌验证）
- ✅ 自动端口分配（9000-10000）
- ✅ Traefik 反向代理自动分发
- ✅ 容器隔离（每用户独立容器）
- ✅ 无数据库（JSON 文件存储）

## 快速开始

### 1. 克隆仓库
```bash
git clone https://github.com/mengboxin/openclaw-api-gateway.git
cd openclaw-api-gateway
```

### 2. 启动所有服务
```bash
docker-compose up -d
```

### 3. 验证服务
```bash
curl http://localhost:8000/health
```

## API 文档

### 1. 创建容器 (POST)

**请求：**
```bash
curl -X POST http://localhost:8000/api/create \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "apikey": "your-api-key-123",
    "baseurl": "https://your-server.com"
  }'
```

**响应：**
```json
{
  "status": "success",
  "username": "testuser",
  "container_id": "abc123def456",
  "port": 9000,
  "access_url": "http://localhost:9000/openclaw?token=your-api-key-123&user=testuser",
  "message": "容器创建成功，访问地址: http://localhost:9000/openclaw?token=your-api-key-123&user=testuser"
}
```

### 2. 获取访问信息 (GET)

**请求：**
```bash
curl http://localhost:8000/api/access/testuser
```

**响应：**
```json
{
  "status": "success",
  "username": "testuser",
  "port": 9000,
  "access_url": "http://localhost:9000/openclaw?token=your-api-key-123&user=testuser",
  "container_id": "abc123def456",
  "message": "用户 testuser 的访问地址"
}
```

### 3. 删除容器 (DELETE)

**请求：**
```bash
curl -X DELETE http://localhost:8000/api/delete/testuser
```

**响应：**
```json
{
  "status": "success",
  "username": "testuser",
  "message": "容器已删除"
}
```

### 4. 列出所有容器 (GET)

**请求：**
```bash
curl http://localhost:8000/api/list
```

**响应：**
```json
{
  "status": "success",
  "total": 2,
  "containers": [
    {
      "username": "testuser",
      "port": 9000,
      "access_url": "http://localhost:9000/openclaw?token=your-api-key-123&user=testuser",
      "status": "running"
    },
    {
      "username": "user2",
      "port": 9001,
      "access_url": "http://localhost:9001/openclaw?token=another-key&user=user2",
      "status": "running"
    }
  ]
}
```

### 5. 健康检查 (GET)

**请求：**
```bash
curl http://localhost:8000/health
```

**响应：**
```json
{
  "status": "ok",
  "docker_connected": true,
  "containers_tracked": 2
}
```

## 生产环境部署

### 使用 Nginx 作为前置反向代理

```nginx
upstream api_gateway {
    server api-gateway:8000;
}

upstream user_containers {
    # 动态添加用户容器地址
    server 127.0.0.1:9000;
    server 127.0.0.1:9001;
    # ...
}

server {
    listen 80;
    server_name api.yourdomain.com;

    location / {
        proxy_pass http://api_gateway;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}

server {
    listen 80;
    server_name ~^(?<user>\\w+)\.yourdomain\.com$;

    location / {
        proxy_pass http://127.0.0.1:9000;  # 根据用户动态选择端口
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
}
```

## 配置说明

### 环境变量

```bash
BASE_URL=http://localhost          # 外网访问地址
DOCKER_IMAGE=openclaw:latest       # OpenClaw 镜像名称
```

### 修改监听端口范围

编辑 `app.py` 中的 `find_available_port()` 函数：

```python
def find_available_port(start_port: int = 9000, max_port: int = 10000) -> int:
    # 修改 start_port 和 max_port
```

### 修改容器内部端口

编辑 `app.py` 中的 `CONTAINER_PORT`：

```python
CONTAINER_PORT = 8080  # 改为你的 OpenClaw 应用端口
```

## 故障排查

### 1. Docker 连接失败

```bash
# 检查 Docker 守护进程
docker ps

# 检查 Docker socket 权限
ls -l /var/run/docker.sock
```

### 2. 端口被占用

```bash
# 查找占用端口的进程
lsof -i :9000

# 修改端口范围（docker-compose.yml）
ports:
  - "9100-10100:9100-10100"
```

### 3. 容器创建失败

```bash
# 查看 API Gateway 日志
docker logs openclaw-api-gateway

# 查看 Docker 事件
docker events
```

## 项目结构

```
openclaw-api-gateway/
├── app.py                    # FastAPI 主程序
├── requirements.txt          # Python 依赖
├── Dockerfile               # API Gateway 容器
├── docker-compose.yml       # 完整服务编排
├── traefik.yml             # Traefik 静态配置
├── traefik-dynamic.yml     # Traefik 动态配置
├── containers.json         # 容器映射存储（自动生成）
└── README.md               # 本文档
```

## 工作流程

```
1. 用户发送 POST /api/create 请求
   ↓
2. API Gateway 接收用户名、apikey、baseurl
   ↓
3. 查找可用端口（9000-10000）
   ↓
4. Docker 启动容器并映射到该端口
   ↓
5. 生成访问 URL（带令牌验证）
   ↓
6. 保存用户-容器映射到 containers.json
   ↓
7. 返回访问 URL 给用户
   ↓
8. 用户通过 GET /api/access/{username} 获取访问信息
   ↓
9. 用户访问 http://localhost:{port}/openclaw?token=xxx&user=xxx
   ↓
10. Traefik 反向代理到对应的容器
```

## 安全建议

1. **启用 HTTPS**
   - 使用 Certbot + Let's Encrypt
   - 或在 Nginx/Traefik 中配置 SSL

2. **API 认证**
   - 添加 API Key 验证
   - 使用 JWT Token

3. **资源限制**
   - 在 docker-compose.yml 中添加 CPU/内存限制
   ```yaml
   services:
     openclaw-container:
       resources:
         limits:
           cpus: '1'
           memory: 1G
   ```

4. **日志记录**
   - 记录所有 API 请求
   - 定期备份 containers.json

## 许可证

MIT

## 支持

有问题？提交 Issue 或 PR！