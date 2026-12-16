"""
# @ Author: Alucard
# @ Create Time: 2025-09-30 14:49:55
# @ Modified by: Alucard
# @ Modified time: 2025-10-10 15:36:03
# @ Description:
"""

__all__ = ["init_db", "close_db", "ensure_website_heat_columns"]

import sys
from typing import Dict
from tortoise import Tortoise
from tortoise.transactions import in_transaction
from tortoise.exceptions import IntegrityError
from app.config import admin_config as admin
from app.logging import setup_logging, INFO
from app.security import get_password_hash
from .models import User


logger = setup_logging(logger_name=__name__, level=INFO, backup_count=1)


async def ensure_website_heat_columns() -> None:
    """给已有的 websites 表补 heat / heat_at 列（仅 SQLite）

    generate_schemas 只在建表时写入列，对旧库没有影响，
    因此这里按 PRAGMA 查出已有列名，缺哪列补哪列。
    失败只告警、不抛出，并同时输出到控制台：补列失败不应阻断服务启动，
    但失败后模型查询与库表不一致，网站相关接口会报错，原因必须直接可见。
    """
    try:
        conn = Tortoise.get_connection("default")
        rows = await conn.execute_query_dict('PRAGMA table_info("websites")')
        columns = {row["name"] for row in rows}
        if "heat" not in columns:
            await conn.execute_script(
                'ALTER TABLE "websites" ADD COLUMN "heat" REAL NOT NULL DEFAULT 0'
            )
            logger.info("已为 websites 表补列 heat")
        if "heat_at" not in columns:
            await conn.execute_script(
                'ALTER TABLE "websites" ADD COLUMN "heat_at" TIMESTAMP'
            )
            logger.info("已为 websites 表补列 heat_at")
        if "icon_url" not in columns:
            await conn.execute_script(
                'ALTER TABLE "websites" ADD COLUMN "icon_url" VARCHAR(1024)'
            )
            logger.info("已为 websites 表补列 icon_url")
    except Exception as e:  # noqa: BLE001 补列失败不阻断启动
        logger.warning("websites 表热度列补列失败: %s", e)
        # 控制台也留一条：补列失败后所有网站接口都会报错，docker logs 里要看得见原因
        print(f"ERROR: websites 表热度列补列失败，网站相关接口将报错: {e}", file=sys.stderr)


async def init_db(config: Dict) -> None:
    """初始化数据库"""
    await Tortoise.init(config=config)
    # 不生成模式，避免约束冲突
    try:
        await Tortoise.generate_schemas(safe=True)
        # 旧库补热度列（新库由 generate_schemas 直接建出，补列是幂等跳过）
        await ensure_website_heat_columns()
        superadmin = await User.get_or_none(username=admin.name)
        if not superadmin:
            try:
                async with in_transaction():
                    hashed_password = get_password_hash(f"{admin.password_value}")
                    await User.create(
                        username=admin.name, password_hash=hashed_password
                    )
                    print("Superadmin account created.")
                    print(f"Superadmin: {admin.name}")
                    print("Superadmin Password: ", admin.password_value)
            except IntegrityError:
                pass
    except IntegrityError:
        pass


async def close_db() -> None:
    """关闭数据库连接"""
    await Tortoise.close_connections()
