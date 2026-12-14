FROM python:3.13-slim


# 配置 Debian 清华源
RUN sed -i 's/deb.debian.org/mirrors.tuna.tsinghua.edu.cn/g' /etc/apt/sources.list.d/debian.sources 2>/dev/null || \
    (echo "deb https://mirrors.tuna.tsinghua.edu.cn/debian/ bookworm main contrib non-free non-free-firmware" > /etc/apt/sources.list && \
     echo "deb https://mirrors.tuna.tsinghua.edu.cn/debian/ bookworm-updates main contrib non-free non-free-firmware" >> /etc/apt/sources.list && \
     echo "deb https://mirrors.tuna.tsinghua.edu.cn/debian/ bookworm-backports main contrib non-free non-free-firmware" >> /etc/apt/sources.list && \
     echo "deb https://mirrors.tuna.tsinghua.edu.cn/debian-security bookworm-security main contrib non-free non-free-firmware" >> /etc/apt/sources.list)

# 设置Pypi源，注释采用官方默认，一般很慢，需要自行修改Pypi的源
ARG PYPI=https://mirrors.tuna.tsinghua.edu.cn/pypi/web/simple

# curl 给 compose 健康检查用；procps 给 gunicorn 信号处理用（2026-12-14：去 nginx，
# 前端静态由宿主机 Caddy 直接服务）
RUN apt update && apt install curl procps dos2unix -y && \
    apt-get clean && rm -rf /var/lib/apt/lists/*
COPY .env /root/.env
# uv 版本与本地生成 uv.lock 的版本保持一致（本地 uv 0.9.11）。
# 若升级本地 uv，需同步改此版本号并重新生成 backend/uv.lock，否则 --locked 校验会失败。
ARG UV_VERSION=0.9.11
RUN curl -LsSf https://astral.sh/uv/install.sh | env UV_VERSION=$UV_VERSION sh && \
    export PATH="/root/.local/bin:$PATH" && \
    uv venv /root/.venv
ENV PATH="/root/.local/bin:$PATH"

# 设置工作目录
WORKDIR /app

# uv安装依赖,若注释了$PYPI设置，RUN最后的$PYPI也需要注释掉
# 必须连同 uv.lock 一起拷贝并使用 --locked 安装：
# 之前的 `uv lock`（无锁文件全新解析）会在新版本发布后拉到不兼容的依赖
# （例：tortoise-orm 1.x 移除了默认全局状态，运行时报 No TortoiseContext is currently active）
COPY backend/pyproject.toml backend/uv.lock /app/
RUN uv venv --clear /root/.venv && \
    export UV_INDEX_URL=$PYPI && \
    export UV_PROJECT_ENVIRONMENT=/root/.venv && \
    export PATH="/root/.venv/bin:$PATH" && \
    . /root/.venv/bin/activate && \
    cd /app && \
    uv sync --locked --active

# 设置环境变量
ENV PYTHONPATH=/root/.venv/bin
ENV PYTHONUNBUFFERED=1

# 使用uv安装依赖
# RUN pip install -r requirements.txt
COPY ./depends/backend/start.sh /docker-entrypoint.sh
RUN mkdir -p /docker-entrypoint.d
COPY ./depends/backend/docker-entrypoint.d/start_app.sh /docker-entrypoint.d/start_app.sh

RUN dos2unix /docker-entrypoint.sh /docker-entrypoint.d/*.sh 2>/dev/null || true && \
    chmod +x /docker-entrypoint.sh /docker-entrypoint.d/*.sh
# 8000 = gunicorn 监听端口（宿主机 Caddy 反代 /api 到这里）
EXPOSE 8000


# 启动命令
ENTRYPOINT [ "/docker-entrypoint.sh" ]