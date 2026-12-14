# 生产 Caddy 配置片段（麦粽 / MyZone）

> 前提：`docker compose up -d --build` 起了 `mynavi-api` 容器（只映射 `127.0.0.1:8000`），
> 前端构建产物在服务器仓库的 `frontend/dist/` 下。

把下面的站点块并进你的生产 Caddyfile（域名按实际改），替换掉原来指向
Nginx / 8380 的那部分。

```caddyfile
mynavi.example.com {
    # 前端静态文件：直接由 Caddy 服务（不再经过任何 Nginx）
    root * /srv/my-zone/frontend/dist
    encode gzip zstd

    # API 与图标：反代到本机回环的 api 容器
    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }

    # 单页应用回退：其余路径全部回 index.html
    handle {
        try_files {path} /index.html
        file_server
    }

    # 可选：静态资源长缓存（文件名带哈希，安全）
    @immutable path /assets/*
    header @immutable Cache-Control "public, max-age=31536000, immutable"

    # index.html 不缓存（发布新版本立即生效）
    header /index.html Cache-Control "no-cache"
}
```

## 要点

1. **前端**：`root` 指向服务器上 `frontend/dist` 的绝对路径（按你的部署目录改）。
   `handle` 的顺序保证 `/api/*` 走反代、其余全部走静态 + SPA 回退。
2. **API**：`reverse_proxy 127.0.0.1:8000` —— compose 已把 api 容器的 8000 映射到宿主机
   回环，不对公网暴露。
3. **图标**：`/api/icons/*` 也在 `/api/*` 里，直接随反代进后端（后端自己读
   `backend/icons/`），不需要单独的静态配置。
4. **健康检查**：`/health` 也是后端路由；如果你不想让它对外暴露，可以在 Caddy 加
   `respond /health 200` 或用 `@blocked not remote_ip` 限内网——按需。

## 对应的仓库改动（本次一并提交）

- `Dockerfile`：去掉 nginx 安装与配置；`EXPOSE 8000`；gunicorn 直接监听 TCP。
- `backend/gunicorn.py`：`bind = "0.0.0.0:8000"`（原 unix socket 随 Nginx 移除）。
- `depends/backend/docker-entrypoint.d/start_app.sh`：去掉 nginx 启动行。
- `docker-compose.yml`：api 服务去掉 nginx conf 与 `frontend/dist` 挂载，
  端口改 `127.0.0.1:8000:8000`，healthcheck 打 `http://localhost:8000/health`。
- 删除整个 `web`（nginx）注释段与 `depends/nginx/nginx-frontend.conf` 的引用。
