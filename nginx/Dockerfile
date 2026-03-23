FROM nginx:1.27-alpine

# 安装 inotifywait 用于监听配置变更（可选热重载）
RUN apk add --no-cache inotify-tools

# 替换默认配置
COPY nginx.conf /etc/nginx/nginx.conf

# 创建动态配置目录
RUN mkdir -p /etc/nginx/stream.d

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
