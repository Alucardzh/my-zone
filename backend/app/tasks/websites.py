"""
# @ Author: Alucard
# @ Create Time: 2025-10-09 12:24:02
# @ Modified by: Alucard
# @ Modified time: 2025-10-10 16:52:59
# @ Description:
"""

__all__ = ["download_favicon", "restore_data"]

from os import chmod
from pathlib import Path
from typing import Dict
from uuid import uuid4
from urllib.parse import urljoin
import re

import aiofiles
import httpx
from app.db.models import Website, Category, User
from app.logging import setup_logging, INFO

logger = setup_logging(logger_name=__name__, level=INFO, backup_count=1)

# 抓取超时（2026-12-16 用户反馈：慢站会让同步接口长时间 pending）。
# 手动「重新获取图标」是同步接口，用户在等——几秒级超时足够判断站点可达性；
# 分项设置：连接 3s / 写超时 3s / 读 5s（下载大图标也够），整体不拖泥带水。
FETCH_TIMEOUT = httpx.Timeout(connect=3.0, write=3.0, read=5.0, pool=3.0)

# 浏览器请求头：必须在 AsyncClient 层面带上（HEAD 探测也一样）——
# 相当多站点/WAF 对 httpx 默认 UA 直接 403（实测 zwdt.sh.gov.cn/favicon.ico：
# 无 UA 403、带浏览器 UA 200），之前 HEAD 探测没带 UA，四条路径全被判死
BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
}


def _looks_like_image(content_type: str, content: bytes) -> bool:
    """判断下载到的内容是不是图片：有的 SPA 站点对任意路径都回 200 + index.html
    （兜底路由），只看状态码会把 HTML 存成图标文件。先看 content-type，
    再看魔数（部分服务器把 .ico 标成 application/octet-stream）。"""
    if content_type.lower().startswith("image/"):
        return True
    if content_type and "html" in content_type.lower():
        return False
    head = content[:64]
    if head.startswith(b"\x89PNG\r\n\x1a\n") or head.startswith(b"\xff\xd8\xff"):
        return True
    if head.startswith((b"GIF87a", b"GIF89a", b"\x00\x00\x01\x00")):
        return True
    if head[:4] == b"RIFF" and b"WEBP" in content[:16]:
        return True
    return b"<svg" in content[:1024].lower()


async def _fetch_html_head(
    client: httpx.AsyncClient, url: str
) -> tuple[str, str] | None:
    """取页面 HTML 的前段：读到 </head> 或 128KB 上限就停。
    大首页（github 538KB / 5s+）全量下载又慢又贴着读超时，
    而 <link rel="icon"> 总在 </head> 之前。返回 (最终 URL, HTML 文本)；
    请求失败或非 200 返回 None。"""
    try:
        async with client.stream("GET", url) as response:
            if response.status_code != 200:
                return None
            chunks = bytearray()
            async for chunk in response.aiter_bytes():
                chunks.extend(chunk)
                if len(chunks) >= 128 * 1024 or b"</head>" in chunks:
                    break
            return str(response.url), chunks.decode(response.encoding or "utf-8", errors="ignore")
    except Exception as e:
        logger.error("获取网站 %s 首页时出错: %s", url, e)
        return None


async def get_favicon(
    favicon_url: str, filename: str, file_path: str, website: Website
) -> bool:
    """下载图标，保存成功返回 True"""
    async with httpx.AsyncClient(
        timeout=FETCH_TIMEOUT, follow_redirects=True, headers=BROWSER_HEADERS
    ) as client:
        try:
            response = await client.get(favicon_url)
            if response.status_code == 200:
                content_type = response.headers.get("content-type", "")
                if not _looks_like_image(content_type, response.content):
                    logger.error(
                        "网站 %s 的图标地址返回的不是图片（content-type=%s），跳过",
                        website.id,
                        content_type or "未知",
                    )
                    return False
                # 保存文件
                async with aiofiles.open(file_path, "wb") as f:
                    await f.write(response.content)

                # 设置文件权限为777
                try:
                    chmod(file_path, 0o777)
                except OSError as e:
                    logger.error("设置文件权限失败 %s: %s", file_path, e)

                # 更新数据库中的icon字段
                website.icon = filename
                await website.save()
                logger.info("网站 %s 的图标已保存: %s", website.id, website.icon)
                return True
            logger.error(
                "下载网站 %s 的图标失败: HTTP %s", website.id, response.status_code
            )
            return False
        except Exception as e:
            logger.error("下载网站 %s 的图标时出错: %s", website.id, e)
            return False


async def download_favicon(website_id: int, reset_on_fail: bool = True) -> str | None:
    """
    后台任务：下载网站的favicon并保存到本地。成功返回新的图标文件名。

    reset_on_fail：没找到 favicon 地址时是否把 icon 置回 default.webp。
    创建/编辑的后台任务保持原行为（置回 default）；手动「重新获取图标」传 False，
    失败时保留旧图标（站点临时不可达不应该抹掉已有图标）。
    返回 None 表示没有抓到新图标（含下载失败）。
    """
    try:
        # 获取网站信息
        w = await Website.get_or_none(id=website_id)
        if not w:
            logger.error("未找到网站 %s", website_id)
            return None

        # 确保icons文件夹存在
        icons_dir = Path("icons")
        icons_dir.mkdir(parents=True, exist_ok=True)

        # 生成唯一的文件名
        filename = f"{uuid4().hex}.ico"
        file_path = icons_dir / filename

        # 尝试获取favicon：优先站点自声明的 icon_url（内网自建服务等与主站
        # 不同源的图标，自动探测链发现不了——2026-12-16 用户需求），
        # 没填再走自动链（先主URL后back_url）
        favicon_url: str | None = None
        if w.icon_url:
            favicon_url = str(w.icon_url)
            logger.info("网站 %s 使用声明的图标地址: %s", website_id, favicon_url)
        if not favicon_url:
            favicon_url = await get_favicon_url(str(w.url))

        # 自动链：主URL没找到且存在back_url时，尝试back_url
        if not favicon_url and w.back_url:
            logger.info(
                "尝试使用备用链接获取网站 %s 的图标: %s", website_id, w.back_url
            )
            favicon_url = await get_favicon_url(str(w.back_url))
        if favicon_url:
            # 下载favicon
            if await get_favicon(
                favicon_url=favicon_url,
                filename=filename,
                file_path=file_path,
                website=w,
            ):
                return filename
            # 找到了 favicon 地址但下载失败：保留原 icon（与原行为一致）
            logger.info("网站 %s 的图标下载失败，保留原图标", website_id)
            return None

        if reset_on_fail:
            w.icon = "default.webp"
            await w.save()
        logger.info("未找到网站 %s 的图标", website_id)
        return None

    except Exception as e:
        logger.error("下载网站 %s 图标任务出错: %s", website_id, e)
        return None


async def _probe_icon_url(client: httpx.AsyncClient, favicon_url: str) -> bool:
    """探测一个候选图标地址是否可用：200 且内容不是 HTML。

    先 HEAD（轻）；HEAD 不给 200 而且不是 404/410 时用流式 GET 复核——
    有的 WAF/服务器拒 HEAD 只放 GET（实测 www.shzfgjj.cn：HEAD 403，GET 200 image/x-icon）。
    """
    try:
        response = await client.head(favicon_url)
        content_type = response.headers.get("content-type", "").lower()
        if response.status_code == 200 and "html" not in content_type:
            return True
        # 404/410：明确不存在，不必再 GET
        if response.status_code in (404, 410):
            return False
    except Exception as e:
        logger.error("获取网站 %s 的图标URL时出错(HEAD): %s", favicon_url, e)

    # HEAD 被拒/异常：流式 GET 复核（只读响应头，正文不下载）
    try:
        async with client.stream("GET", favicon_url) as response:
            content_type = response.headers.get("content-type", "").lower()
            return response.status_code == 200 and "html" not in content_type
    except Exception as e:
        logger.error("获取网站 %s 的图标URL时出错(GET): %s", favicon_url, e)
        return False


async def get_favicon_url(base_url: str) -> str | None:
    """
    获取网站的favicon URL
    """
    async with httpx.AsyncClient(
        timeout=FETCH_TIMEOUT, follow_redirects=True, headers=BROWSER_HEADERS
    ) as client:
        # 先解析首页 HTML 里声明的 icon（<link rel="icon" href="...">）：
        # 很多站点不提供 /favicon.ico 而用 .png / .svg / 带查询串的地址，浏览器用的就是这条声明。
        # 只读 HTML 前段（读到 </head> 或 128KB 停）：大首页（github 538KB/5s+）
        # 全量下载慢且贴着读超时，而 <link> 总在 head 里
        head_html = await _fetch_html_head(client, base_url)
        if head_html is not None:
            page_url, html = head_html
            favicon_url = _extract_icon_from_html(page_url, html)
            if favicon_url:
                return favicon_url

        # 回退：探测常见的 favicon 路径。follow_redirects=True 必须开着——
        # 相当多站点（实测 aimodeling.com）把裸域 301 到 www 或加路径，
        # httpx 默认不跟随，HEAD 全部 301 → 路径全判死 → 图标永远抓不到。
        # UA 也必须在 client 层带上（见 BROWSER_HEADERS）：
        # 实测 zwdt.sh.gov.cn 无 UA 时 HEAD /favicon.ico 返回 403，带浏览器 UA 返回 200
        common_paths = [
            "/favicon.ico",
            "/favicon.png",
            "/favicon.svg",
            "/apple-touch-icon.png",
            "/apple-touch-icon-precomposed.png",
            # 站点把图标放在 logo.png 的不少（如 register.ccopyright.com.cn——
            # 其首页对非浏览器返回 403，HTML 声明拿不到，只能靠路径兜底）
            "/logo.png",
        ]

        for path in common_paths:
            favicon_url = urljoin(base_url, path)
            if await _probe_icon_url(client, favicon_url):
                return favicon_url

    return None


def _extract_icon_from_html(page_url: str, html: str) -> str | None:
    """从 HTML 里抠 <link rel="...icon..."> 的 href，绝对化后返回。
    只用正则不引解析器：页面可能不是合法 HTML，且依赖越少越好。
    属性值同时兼容带引号与不带引号两种写法——实测 www.gds.org.cn 的 HTML 是
    `<link rel=icon href=/favicon.ico type=image/x-icon>` 这种无引号压缩写法，
    原来的正则只认引号写法，整条声明会被漏掉。"""
    if not html:
        return None
    # 逐条 <link ...> 解析属性：属性名大小写不敏感，值支持双引号 / 单引号 / 无引号
    attr_re = re.compile(
        r"""([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))"""
    )
    candidates: list[str] = []
    for tag_match in re.finditer(r"<link\b[^>]*>", html, re.IGNORECASE):
        attrs: dict[str, str] = {}
        for m in attr_re.finditer(tag_match.group(0)):
            value = (
                m.group(2)
                if m.group(2) is not None
                else m.group(3)
                if m.group(3) is not None
                else m.group(4)
            )
            attrs[m.group(1).lower()] = value or ""
        rel = attrs.get("rel", "").lower()
        href = (attrs.get("href") or "").strip()
        # rel="icon" / "shortcut icon" / "apple-touch-icon" / "mask-icon" 都算
        if "icon" in rel and href:
            candidates.append(href)

    for href in candidates:
        url = urljoin(page_url, href)
        if url.startswith(("http://", "https://")):
            return url
    return None


async def restore_data(data: Dict, user: User) -> None:
    """恢复数据的后台任务"""
    imported_categories = 0
    # 导入分类数据
    cid_mapping = {}  # 用于映射旧ID到新ID
    for cat_data in data.get("categories", []):
        # 检查是否已存在同名分类
        existing_category = await Category.filter(
            name=cat_data["name"], websites__owner_id=user.id
        ).first()

        if not existing_category:
            new_category = await Category.create(
                name=cat_data["name"],
                description=cat_data.get("description"),
                icon=cat_data.get("icon", "bookmark"),
                sort_order=cat_data.get("sort_order", 0),
                created_user=user,
            )
            cid_mapping[cat_data["id"]] = new_category.id
            imported_categories += 1
        else:
            cid_mapping[cat_data["id"]] = existing_category.id

        # 导入网站数据
    imported_website_ids = []  # 记录导入的网站ID，用于后台下载图标
    for w in data.get("websites", []):
        # 检查是否已存在同名网站
        existing_website = await Website.filter(
            name=w["name"], owner_id=user.id
        ).first()

        if not existing_website:
            # 映射分类ID
            category_id = None
            if w.get("category_id") and w["category_id"] in cid_mapping:
                category_id = cid_mapping[w["category_id"]]

            new_website = await Website.create(
                name=w["name"],
                url=w["url"],
                back_url=w.get("back_url"),
                description=w.get("description"),
                sort_order=w.get("sort_order", 0),
                is_public=w.get("is_public", True),
                icon=w.get("icon"),
                category_id=category_id,
                owner=user,
            )
            imported_website_ids.append(new_website.id)

        # 为导入的网站添加后台任务下载图标
    for website_id in imported_website_ids:
        await download_favicon(website_id=website_id)
