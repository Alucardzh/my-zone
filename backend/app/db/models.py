"""
# @ Author: Alucard
# @ Create Time: 2025-09-30 14:49:53
# @ Modified by: Alucard
# @ Modified time: 2025-10-10 15:35:27
# @ Description:
"""

__all__ = [
    "User",
    "RefreshToken",
    "Category",
    "Website",
]
from typing import List, Dict, Union
from datetime import datetime
from tortoise import fields
from tortoise.models import Model
from tortoise.expressions import Q
from app.schemas import CategoryCreate, WebsiteCreate


SORT_RULE = ["-sort_order", "created_at"]


class User(Model):
    """用户模型"""

    id = fields.IntField(pk=True)
    username = fields.CharField(max_length=64, unique=True, index=True)
    password_hash = fields.CharField(max_length=255)
    created_at = fields.DatetimeField(auto_now_add=True)

    class Meta:
        """用户模型元数据"""

        table = "users"


class RefreshToken(Model):
    """RefreshToken 模型 - 用于存储可撤销的刷新令牌"""

    id = fields.IntField(pk=True)
    token = fields.CharField(max_length=512, unique=True, index=True)
    user: fields.ForeignKeyRelation[User] = fields.ForeignKeyField(
        "models.User", related_name="refresh_tokens", on_delete=fields.CASCADE
    )
    expires_at = fields.DatetimeField()
    created_at = fields.DatetimeField(auto_now_add=True)
    revoked = fields.BooleanField(default=False)

    class Meta:
        """RefreshToken 模型元数据"""

        table = "refresh_tokens"

    @classmethod
    async def create_token(cls, token: str, user: User, expires_at) -> "RefreshToken":
        """创建新的 refresh token"""
        return await cls.create(token=token, user=user, expires_at=expires_at)

    @classmethod
    async def get_valid_token(cls, token: str) -> Union["RefreshToken", None]:
        """获取有效的 refresh token"""
        record = await cls.get_or_none(token=token)
        if record is None or record.revoked or record.expires_at < datetime.now():
            return None
        return record

    async def revoke(self):
        """撤销当前 token"""
        self.revoked = True
        await self.save()


class Category(Model):
    """分类模型"""

    id = fields.IntField(pk=True)
    name = fields.CharField(max_length=64, unique=True, index=True)
    description = fields.TextField(null=True)
    icon = fields.CharField(max_length=128, default="bookmark")
    sort_order = fields.IntField(default=0)
    created_at = fields.DatetimeField(auto_now_add=True)
    created_user = fields.ForeignKeyRelation(
        "models.User", related_name="categories", on_delete=fields.CASCADE
    )

    class Meta:
        """分类模型元数据"""

        table = "categories"

    @classmethod
    async def get_list_categories(cls, q: str) -> List["Category"]:
        """通过 name 过滤类别"""
        f = Q(name__icontains=q) if q else Q()
        return await cls.filter(f).order_by(*SORT_RULE)

    @classmethod
    async def clean(cls, category_id: int):
        """清理当前分类内容"""
        record = await cls.get_or_none(id=category_id)
        if record is None:
            return False
        websites = await Website.filter(category_id=category_id)
        if websites:
            for website in websites:
                await website.delete()
        await record.delete()
        return True

    @classmethod
    async def dumpdata(cls, user: User) -> List[Dict]:
        """导出分类数据"""
        data = await cls.filter(created_user=user).distinct().all()
        return [
            {
                "id": c.id,
                "name": c.name,
                "description": c.description,
                "icon": c.icon,
                "sort_order": c.sort_order,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in data
        ]

    @classmethod
    async def new_data(
        cls, payload: CategoryCreate, user: User
    ) -> Union[bool, "Category"]:
        """创建新的分类"""
        if await cls.get_or_none(name=payload.name):
            return False
        return await cls.create(
            name=payload.name,
            description=payload.description,
            icon=payload.icon,
            sort_order=payload.sort_order,
            created_user=user,
        )


class Website(Model):
    """网站模型"""

    id = fields.IntField(pk=True)
    name = fields.CharField(max_length=128, index=True)
    url = fields.CharField(max_length=255)
    back_url = fields.CharField(max_length=255, null=True)
    description = fields.TextField(null=True)
    sort_order = fields.IntField(default=0)
    icon = fields.CharField(max_length=255, default="default.webp")
    # 站点自声明的图标地址（可选）：内网自建服务等图标与主站不同源的场景，
    # 自动探测链发现不了，填了则抓取时最优先用它（2026-12-16 用户需求）
    icon_url = fields.CharField(max_length=1024, null=True)
    category = fields.ForeignKeyField(
        "models.Category", related_name="websites", on_delete=fields.RESTRICT, null=True
    )
    owner: fields.ForeignKeyRelation[User] = fields.ForeignKeyField(
        "models.User", related_name="websites", on_delete=fields.CASCADE
    )

    created_at = fields.DatetimeField(auto_now_add=True)

    # 热度：随时间衰减的访问热度（星图布局用），heat_at 为上次点击时间（项目时区的不带时区时间）
    heat = fields.FloatField(default=0)
    heat_at = fields.DatetimeField(null=True)

    class Meta:
        """网站模型元数据"""

        table = "websites"

    @classmethod
    async def dumpdata(cls, user: User) -> List[Dict]:
        """导出网址数据"""
        data = await cls.filter(owner_id=user.id).all()
        return [
            {
                "id": w.id,
                "name": w.name,
                "url": str(w.url),
                "back_url": str(w.back_url) if w.back_url else None,
                "description": w.description,
                "sort_order": w.sort_order,
                "icon": w.icon,
                "icon_url": w.icon_url,
                "category_id": w.category_id,
                "created_at": w.created_at.isoformat() if w.created_at else None,
            }
            for w in data
        ]

    @classmethod
    async def new_data(
        cls, payload: WebsiteCreate, user: User
    ) -> Union[bool, "Website"]:
        """创建website"""
        category = None
        if payload.category_id:
            category = await Category.get_or_none(id=payload.category_id)
            if category is None:
                return False
        return await Website.create(
            name=payload.name,
            url=str(payload.url),
            back_url=str(payload.back_url) if payload.back_url else None,
            description=payload.description,
            sort_order=payload.sort_order,
            icon=payload.icon if payload.icon else "default.webp",
            icon_url=str(payload.icon_url) if payload.icon_url else None,
            category=category,
            owner=user,
        )

    @classmethod
    async def list_websites(cls, q: str = "", cid: int = 0) -> List["Website"]:
        """查询网址列表"""
        f = Q()
        if q:
            f &= Q(name__icontains=q)
        if cid:
            f &= Q(category_id=cid)
        return await cls.filter(f).order_by(*SORT_RULE)
