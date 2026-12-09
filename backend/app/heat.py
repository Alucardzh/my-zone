"""
# @ Author: Alucard
# @ Create Time: 2026-12-09 00:40:00
# @ Description: 网站热度折算
#
#   热度随时间衰减：每过一个半衰期（HALF_LIFE_DAYS 天），热度减半。
#   供星图布局决定星球到星团核心、星团到星图中心的距离
#   （常点的星球更靠近核心，常点的星团更靠近中心）。
#   与前端 frontend/src/components/galaxy/core/heat.ts 的 decayHeat 保持同一公式。
"""

__all__ = ["HALF_LIFE_DAYS", "local_now", "apply_heat_decay"]

from datetime import datetime
from zoneinfo import ZoneInfo

from app.config import db_settings


# 热度半衰期（天）：每过 30 天热度衰减一半
HALF_LIFE_DAYS = 30

# 秒/天：时间单位换算常量，非可调数值
SECONDS_PER_DAY = 86400

# 项目配置时区（与 Tortoise use_tz=False 的配置同源）：
# 库里读写的时间统一用「该时区的不带时区时间」。Tortoise 回读时会把
# 库里的 naive 值标注为该时区，因此存项目时区时间即可让时刻不发生偏移，
# 也不需要任何换算（存 UTC 反而会在回读时被当成上海时间，偏移 8 小时）
LOCAL_TZ = ZoneInfo(db_settings.db_config["timezone"])


def local_now() -> datetime:
    """当前时间在项目时区下的不带时区表示（与存库口径一致）"""
    return datetime.now(LOCAL_TZ).replace(tzinfo=None)


def apply_heat_decay(heat: float, heat_at: datetime | None, now: datetime) -> float:
    """热度折算：heat × 0.5^(距上次点击天数 / 半衰期天数)

    Args:
        heat: 原始热度
        heat_at: 上次点击时间（项目时区的不带时区时间）；None 表示从未点击，不衰减
        now: 当前时间（项目时区的不带时区时间）

    Returns:
        折算后的热度；时间在未来（时钟偏差）时按 0 天计算，热度不变
    """
    if heat_at is None:
        return heat
    # 带时区的值一律先换成项目时区的不带时区时间再参与计算；
    # 不带时区的值视为已是项目时区时间，原样使用
    if heat_at.tzinfo is not None:
        heat_at = heat_at.astimezone(LOCAL_TZ).replace(tzinfo=None)
    if now.tzinfo is not None:
        now = now.astimezone(LOCAL_TZ).replace(tzinfo=None)
    elapsed_days = max(0, (now - heat_at).total_seconds()) / SECONDS_PER_DAY
    # 0.5 即「半衰」：每过一个半衰期，热度乘一次 0.5
    return heat * (0.5 ** (elapsed_days / HALF_LIFE_DAYS))
