"""
# @ Author: Alucard
# @ Create Time: 2025-09-30 15:08:38
# @ Modified by: Alucard
# @ Modified time: 2025-10-10 16:21:36
# @ Description:
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks
from tortoise.expressions import CombinedExpression, Connector, F
from fastapi.responses import JSONResponse
from app.db.models import Website, Category, User
from app.heat import apply_heat_decay, local_now
from app.schemas import WebsiteCreate, WebsiteUpdate, WebsiteOut, WebsiteVisitOut
from app.security import get_current_user
from app.tasks.websites import download_favicon


router = APIRouter(prefix="/websites", tags=["websites"])


@router.get("/", response_model=List[WebsiteOut])
async def list_websites(
    q: Optional[str] = Query(default=None, description="按名称搜索"),
    category_id: Optional[int] = Query(default=None, description="按分类筛选"),
):
    """查询webiste列表"""
    records = await Website.list_websites(q=q, cid=category_id)
    return [WebsiteOut.model_validate(r) for r in records]


@router.post("/", response_model=WebsiteOut)
async def create_website(
    payload: WebsiteCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
) -> WebsiteOut:
    """新建website"""
    record = await Website.new_data(payload=payload, user=user)
    if record is False:
        raise HTTPException(status_code=404, detail="未发现分类")
    # 添加后台任务下载favicon
    background_tasks.add_task(download_favicon, record.id)

    return WebsiteOut.model_validate(record)


@router.get("/{website_id}", response_model=WebsiteOut)
async def get_website(website_id: int) -> WebsiteOut:
    """查询website"""
    record = await Website.get_or_none(id=website_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Website not found")
    return WebsiteOut.model_validate(record)


@router.put("/{website_id}", response_model=WebsiteOut)
async def update_website(
    website_id: int,
    payload: WebsiteUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
) -> WebsiteOut:
    """更新网址"""
    record = await Website.get_or_none(id=website_id, owner_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Website not found")

    new_data = payload.model_dump(exclude_unset=True)
    if "url" in new_data and new_data["url"] is not None:
        new_data["url"] = str(new_data["url"])  # AnyUrl -> str
    if "back_url" in new_data and new_data["back_url"] is not None:
        new_data["back_url"] = str(new_data["back_url"])  # AnyUrl -> str
    if "icon_url" in new_data and new_data["icon_url"] is not None:
        new_data["icon_url"] = str(new_data["icon_url"])  # AnyUrl -> str

    if "category_id" in new_data:
        category = None
        if new_data["category_id"] is not None:
            category = await Category.get_or_none(id=new_data["category_id"])
            if category is None:
                raise HTTPException(status_code=404, detail="未发现分类")
        new_data.pop("category_id")
        record.category = category

    for k, v in new_data.items():
        setattr(record, k, v)
    await record.save()
    # 添加后台任务下载favicon
    background_tasks.add_task(download_favicon, record.id)
    return WebsiteOut.model_validate(record)


@router.delete("/{website_id}")
async def delete_website(
    website_id: int, user: User = Depends(get_current_user)
) -> JSONResponse:
    """删除website"""
    record = await Website.get_or_none(id=website_id, owner_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Website not found")
    await record.delete()
    return JSONResponse(content={"status": "deleted"}, status_code=200)


@router.post("/{website_id}/refresh-icon", response_model=WebsiteOut)
async def refresh_website_icon(
    website_id: int, user: User = Depends(get_current_user)
) -> WebsiteOut:
    """重新抓取网站图标：创建/编辑时的下载是后台任务，失败后 icon 停留在 default.webp，
    提供一个手动重试入口。同步执行（先主 URL 后 back_url 的探测逻辑不变），
    抓到就返回带新 icon 的记录，没抓到返回原记录——前端直接拿返回值更新界面。"""
    record = await Website.get_or_none(id=website_id, owner_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Website not found")

    # 手动重试：失败保留旧图标（reset_on_fail=False），不把已有的 icon 抹成 default
    new_icon = await download_favicon(record.id, reset_on_fail=False)
    if new_icon:
        await record.refresh_from_db(fields=["icon"])
    return WebsiteOut.model_validate(record)


@router.post("/{website_id}/visit", response_model=WebsiteVisitOut)
async def visit_website(
    website_id: int, user: User = Depends(get_current_user)
) -> WebsiteVisitOut:
    """上报一次访问：旧热度折算到当前后累加 1 分，并记录本次点击时间"""
    # 只认自己的网站：这是写接口，与增删改一样按属主过滤
    record = await Website.get_or_none(id=website_id, owner_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Website not found")
    # 时间统一用项目时区（Asia/Shanghai）的不带时区时间，与 Tortoise 读写口径一致
    now = local_now()
    # 热度在数据库里原地更新（旧热度 × 衰减系数 + 1），只写 heat / heat_at 两列：
    # - 不用 save() 整行写回：那会把刚读到的 name、url 等旧值一并写回，与一次编辑重叠就会盖掉刚改好的内容；
    # - 不是「读出来、算、写回」：两次并发点击各加各的分。
    # F / CombinedExpression / Connector 取自 tortoise.expressions，只是生成 SQL 表达式，不依赖数据库的数学函数。
    # 最外层的「+ 1」要显式拼出来：只有 F 带算术运算符，F("heat") * factor 得到的是 CombinedExpression，
    # 它自己不带运算符，连着写「F("heat") * factor + 1」在构造表达式时就会抛 TypeError（接口返回 500）。
    # 所以先做乘法，再用 CombinedExpression 把加法接上；仍然是一条 UPDATE，heat 与 heat_at 一起写入
    factor = apply_heat_decay(1.0, record.heat_at, now)
    await Website.filter(id=record.id).update(
        heat=CombinedExpression(F("heat") * factor, Connector.add, 1), heat_at=now
    )
    await record.refresh_from_db()
    return WebsiteVisitOut(id=record.id, heat=record.heat)
