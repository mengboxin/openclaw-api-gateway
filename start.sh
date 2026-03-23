#!/bin/bash
set -e

echo "=== 步骤 1：创建 Docker 网络（如已存在则跳过）==="
docker network create openclaw-net 2>/dev/null || echo "网络 openclaw-net 已存在，跳过"

echo "=== 步骤 2：构建 worker 镜像 ==="
docker build -t openclaw-general-worker:local ./worker

echo "=== 步骤 3：启动 nginx 容器 ==="
docker compose up -d

echo "=== 步骤 4：启动 manager-api 服务 ==="
echo "请在另一个终端中运行：cd manager-api && python -m uvicorn main:app --host 0.0.0.0 --port 8000"

echo ""
echo "=== 启动完成 ==="
echo "manager-api 地址：http://localhost:8000"
echo "健康检查：curl http://localhost:8000/health"
