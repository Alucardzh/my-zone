"""PostgreSQL → SQLite 数据迁移脚本

把旧 PostgreSQL 部署里的 users / categories / websites 三张表并入现在的 SQLite 库。
refresh_tokens 不迁移——迁移后重新登录即可。

用法（在 backend/ 下）::

    uv run python scripts/migrate_from_postgres.py --pg-dsn <DSN>            # 演练：只算不写
    uv run python scripts/migrate_from_postgres.py --pg-dsn <DSN> --apply    # 正式迁移

DSN 也可以放在环境变量 MYNAVI_PG_DSN 里（推荐：密码不出现在命令行参数里。
注意 export MYNAVI_PG_DSN='…密码…' 这条命令本身会进 shell 历史，要避开就用 read -rs 读入再导出）。
可选 --icons-from DIR：把这次插入的网站用到的图标文件从 DIR（旧部署的 icons 目录）拷到 ./icons/。

合并规则（是「并入」不是「覆盖」，冲突时以 SQLite 里已有的为准）：
- users：按 username 匹配。已有同名账号 → 旧 id 映射到已有的 id，保留目标库里的账号与密码；
  没有 → 插入，原 id 空着就沿用，被占用就重新分配。
- categories：按 name 匹配。已有 → 映射；没有 → 插入，created_user_id 换成映射后的用户 id。
- websites：按「同一用户 + 同一 URL」匹配（比较前去掉末尾的斜杠）。已有 → 跳过，保留目标库里的版本；
  没有 → 插入，category_id、owner_id 换成映射后的 id。

这里不 import app.config：它导入时会读 /root/.env，普通用户读不到会抛 PermissionError。
时区按项目约定直接写在下面；目标库路径依次取 --sqlite、环境变量 POSTGRES_SQLITE_DB_PATH、
./db_data/my_navi.sqlite3（只读进程环境，不读 .env 文件），目标库用标准库 sqlite3 读写。
"""

import argparse
import asyncio
import contextlib
import os
import shutil
import sqlite3
import sys
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import SplitResult, urlsplit
from zoneinfo import ZoneInfo

import asyncpg

Row = dict[str, Any]

# 目标库的默认路径：与 app/config.py 里 DatabaseSettings.sqlite_db_path 的默认值一致
DEFAULT_SQLITE_PATH = "./db_data/my_navi.sqlite3"
# 项目时区：与 db_config["timezone"] 一致。库里存的是这个时区的不带时区时间
PROJECT_TZ = ZoneInfo("Asia/Shanghai")
TIME_FORMAT = "%Y-%m-%d %H:%M:%S.%f"
# 应用读写图标的目录（相对工作目录，见 app/tasks/websites.py）和它自带的默认图标
ICONS_DIR = Path("icons")
DEFAULT_ICON = "default.webp"
# --apply 写之前做的备份：放在目标库旁边的 backup/ 目录里
BACKUP_DIR_NAME = "backup"
BACKUP_PREFIX = "before_pg_migration"
# 源库 DSN 的环境变量名
DSN_ENV = "MYNAVI_PG_DSN"
# 目标库路径的环境变量名：与应用的 DatabaseSettings.sqlite_db_path 同名（它的 env_prefix 是 postgres_）
SQLITE_PATH_ENV = "POSTGRES_SQLITE_DB_PATH"
# 目标库被别的连接占着时最多等多少秒。应用的写事务都是毫秒级的，等不了太久就说明是别的情况，报错让人处理
SQLITE_TIMEOUT_SECONDS = 10

EXIT_OK = 0
EXIT_FAILURE = 1
EXIT_INTERRUPTED = 130


class MigrationError(Exception):
    """预期内的失败：带着给使用者看的说明退出，目标库没有被改动"""


@dataclass(frozen=True)
class Column:
    """一列的定义：源库、目标库、模型三处同名。

    required 为真表示源库必须有这一列；否则源库缺这一列（或值为空）时用 default。
    """

    name: str
    default: Any = None
    required: bool = True


# 旧库的列与旧模型一致。websites 的 heat / heat_at 是后来加的，旧库没有：缺列时取 0 / NULL
USER_COLUMNS = (
    Column("id"),
    Column("username"),
    Column("password_hash"),
    Column("created_at"),
)
CATEGORY_COLUMNS = (
    Column("id"),
    Column("name"),
    Column("description", None, required=False),
    Column("icon", "bookmark", required=False),
    Column("sort_order", 0, required=False),
    Column("created_user_id"),
    Column("created_at"),
)
WEBSITE_COLUMNS = (
    Column("id"),
    Column("name"),
    Column("url"),
    Column("back_url", None, required=False),
    Column("description", None, required=False),
    Column("sort_order", 0, required=False),
    Column("icon", DEFAULT_ICON, required=False),
    Column("category_id", None, required=False),
    Column("owner_id"),
    Column("created_at"),
    Column("heat", 0, required=False),
    Column("heat_at", None, required=False),
)
# 顺序即插入顺序：先 users，再引用它的 categories，最后引用前两者的 websites
TABLES: tuple[tuple[str, tuple[Column, ...]], ...] = (
    ("users", USER_COLUMNS),
    ("categories", CATEGORY_COLUMNS),
    ("websites", WEBSITE_COLUMNS),
)
TIME_COLUMNS = frozenset({"created_at", "heat_at"})


# ---------------------------------------------------------------- 源库 DSN


def split_dsn(dsn: str) -> SplitResult | None:
    """把 DSN 当 URL 拆开；写得不规范时返回 None。

    asyncpg 只认 postgresql://用户:密码@主机:端口/库名 这种 URL。密码里有没做 URL 编码的
    / ? # 时，真正的主机会被挤到「路径」「查询串」里去，拆出来的「主机」「端口」其实是密码的片段；
    密码里有 @ 时，这里的拆法（按最后一个 @ 切）又和 asyncpg（按第一个 @ 切）对不上——这里看着主机是对的，
    asyncpg 解析出来的却是「密码的后半截@主机」，连接失败后给出的原因对不上号。
    这些 DSN 既不能拿来显示，报错原文里也可能带着密码，一律按不可信处理。
    """
    if "://" not in dsn:
        return None
    rest = dsn.split("://", 1)[1]
    at = rest.rfind("@")
    # 最后一个 @ 之前是「用户:密码」，里面不该出现 / ? # @
    if at >= 0 and any(ch in rest[:at] for ch in "/?#@"):
        return None
    try:
        parts = urlsplit(dsn)
        parts.port  # 端口不是数字时这里会抛 ValueError
    except ValueError:
        return None
    return parts if parts.scheme else None


def describe_source(dsn: str) -> str:
    """显示源库时用的写法：只留用户、主机、端口、库名，密码一律不带"""
    parts = split_dsn(dsn)
    if parts is None or not parts.hostname:
        return "（DSN 的写法不规范，内容已隐藏）"
    user = f"{parts.username}@" if parts.username else ""
    port = f":{parts.port}" if parts.port else ""
    return f"{parts.scheme}://{user}{parts.hostname}{port}{parts.path}"


# ---------------------------------------------------------------- 读源库


def to_local_time_text(value: Any) -> str | None:
    """时间列的存库写法：项目时区的不带时区时间，YYYY-MM-DD HH:MM:SS.ffffff

    PostgreSQL 的时间列带时区，asyncpg 把它读成带 UTC 时区的 datetime：先换成项目时区，
    再去掉时区。不带时区的值当作已经是项目时区，不做换算。
    """
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if not isinstance(value, datetime):
        raise MigrationError(f"认不出的时间值 {value!r}，没法写进目标库")
    if value.tzinfo is not None:
        value = value.astimezone(PROJECT_TZ).replace(tzinfo=None)
    return value.strftime(TIME_FORMAT)


def pick_columns(table: str, record: Mapping[str, Any], columns: Sequence[Column]) -> Row:
    """从 SELECT * 的一行里只取已知列；缺列、或值为空时用列定义里的默认值"""
    row: Row = {}
    for col in columns:
        if col.name in record:
            value = record[col.name]
        elif col.required:
            raise MigrationError(
                f"源库 {table} 表没有 {col.name} 列，不像 MyZone 的数据库，请检查 DSN"
            )
        else:
            value = col.default
        # 目标库里带默认值的列不允许为空，所以源库里的空值也按默认值补上
        if value is None and not col.required:
            value = col.default
        row[col.name] = to_local_time_text(value) if col.name in TIME_COLUMNS else value
    return row


async def read_source(dsn: str) -> dict[str, list[Row]]:
    """用 SELECT * 读出源库的三张表（按 id 排序），每行只留已知列"""
    try:
        conn = await asyncpg.connect(dsn=dsn, timeout=30)
    except Exception as exc:  # 连接阶段什么异常都可能有：网络、认证、DSN 写错
        if split_dsn(dsn) is None or isinstance(
            exc, (ValueError, asyncpg.exceptions.ClientConfigurationError)
        ):
            # DSN 写错了。这时不照搬异常原文：里面可能带着密码的片段
            raise MigrationError(
                "源库 DSN 的写法不对，连不上。要写成 postgresql://用户:密码@主机:端口/库名，"
                "密码里的特殊字符要做 URL 编码（例如 @ 写成 %40）"
            ) from exc
        raise MigrationError(
            f"连不上源库 {describe_source(dsn)}（{type(exc).__name__}: {exc}）"
        ) from exc
    try:
        tables: dict[str, list[Row]] = {}
        for table, columns in TABLES:
            try:
                records = await conn.fetch(f'SELECT * FROM "{table}" ORDER BY "id"')
            except asyncpg.UndefinedTableError as exc:
                raise MigrationError(
                    f"源库里没有 {table} 表：请确认 DSN 指向的是旧的 MyZone 数据库"
                ) from exc
            except asyncpg.PostgresError as exc:
                raise MigrationError(f"读源库 {table} 表失败（{exc}）") from exc
            tables[table] = [pick_columns(table, record, columns) for record in records]
    finally:
        await conn.close()
    return tables


def check_source(source: Mapping[str, list[Row]]) -> None:
    """源库自己的外键必须是齐的，否则没法确定并进目标库后该挂在谁下面"""
    user_ids = {row["id"] for row in source["users"]}
    for row in source["categories"]:
        if row["created_user_id"] not in user_ids:
            raise MigrationError(
                f"源库分类「{row['name']}」（id {row['id']}）的 created_user_id="
                f"{row['created_user_id']} 在 users 表里不存在。请先在旧库里处理这条数据，再迁移。"
            )
    category_ids = {row["id"] for row in source["categories"]}
    for row in source["websites"]:
        if row["owner_id"] not in user_ids:
            raise MigrationError(
                f"源库网站「{row['name']}」（id {row['id']}）的 owner_id="
                f"{row['owner_id']} 在 users 表里不存在。请先在旧库里处理这条数据，再迁移。"
            )
        if row["category_id"] is not None and row["category_id"] not in category_ids:
            raise MigrationError(
                f"源库网站「{row['name']}」（id {row['id']}）的 category_id="
                f"{row['category_id']} 在 categories 表里不存在。请先在旧库里处理这条数据，再迁移。"
            )


# ---------------------------------------------------------------- 目标库


def open_target(path: str, *, apply: bool) -> sqlite3.Connection:
    """打开目标库：演练用只读连接（从数据库层面就写不进去），--apply 才用读写连接"""
    if not Path(path).is_file():
        raise MigrationError(
            f"找不到目标库 {path}。请先启动一次后端再迁移（它会建好数据库和表）。"
        )
    try:
        if apply:
            conn = sqlite3.connect(path, isolation_level=None, timeout=SQLITE_TIMEOUT_SECONDS)
        else:
            # as_uri() 会转义路径里的特殊字符，后面再拼 SQLite 的 URI 参数
            conn = sqlite3.connect(
                f"{Path(path).resolve().as_uri()}?mode=ro",
                uri=True,
                isolation_level=None,
                timeout=SQLITE_TIMEOUT_SECONDS,
            )
    except sqlite3.Error as exc:
        raise MigrationError(f"打不开目标库 {path}（{exc}）") from exc
    try:
        # 与应用一致：外键约束开着，外键插错了会被数据库直接拒绝
        conn.execute("PRAGMA foreign_keys = ON")
    except sqlite3.Error as exc:
        conn.close()
        raise MigrationError(f"打不开目标库 {path}（{exc}）") from exc
    return conn


def check_target_schema(conn: sqlite3.Connection, path: str) -> None:
    """目标库的表结构必须是最新的：缺表、缺列都说明后端还没在这个库上启动过，拒绝迁移"""
    for table, columns in TABLES:
        try:
            present = {row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')}
        except sqlite3.DatabaseError as exc:
            raise MigrationError(f"打不开目标库 {path}（{exc}）") from exc
        if not present:
            problem = f"里没有 {table} 表"
        else:
            missing = [col.name for col in columns if col.name not in present]
            if not missing:
                continue
            problem = f"的 {table} 表缺少列：{'、'.join(missing)}"
        raise MigrationError(
            f"目标库 {path} {problem}。请先启动一次后端再迁移，然后重新运行本脚本。"
        )


class IdPool:
    """目标库里某张表已占用的 id 和它的自增序列：负责「原 id 空着就沿用，被占用就重新分配」"""

    def __init__(self, used: Iterable[int], sequence: int) -> None:
        self.used = set(used)
        # sqlite_sequence 里的当前值；表里从没插过行时没有这条记录，按 0 算
        self.sequence = sequence

    def take(self, original: int) -> tuple[int, bool]:
        """给一行旧数据定下它在目标库里的 id。返回（新 id，是否重新分配过）"""
        if original > 0 and original not in self.used:
            new_id = original
        else:
            # 与 SQLite 自增的口径一致：比「用过的最大 id」和「序列当前值」都大
            new_id = max(max(self.used, default=0), self.sequence) + 1
        self.used.add(new_id)
        return new_id, new_id != original


@dataclass
class TargetState:
    """目标库的现状——算合并方案要用的那部分。方案推进时同步更新，后面的行能看到前面刚插入的行"""

    users: IdPool
    categories: IdPool
    websites: IdPool
    user_id_by_name: dict[str, int]
    category_id_by_name: dict[str, int]
    # （用户 id，去掉末尾斜杠的 URL）→ 网站 id
    website_id_by_key: dict[tuple[int, str], int]


def normalize_url(url: str) -> str:
    """判断「是不是同一个网站」用的 URL：去掉末尾的斜杠再比"""
    return url.rstrip("/")


def load_state(conn: sqlite3.Connection) -> TargetState:
    """把目标库里与合并有关的现状读进内存（导航站的数据量不大，整表读没问题）"""
    sequences = dict(conn.execute('SELECT "name", "seq" FROM "sqlite_sequence"'))
    website_id_by_key: dict[tuple[int, str], int] = {}
    # 按 id 升序：目标库里本来就有重复时，取 id 最小的那条
    for website_id, owner_id, url in conn.execute(
        'SELECT "id", "owner_id", "url" FROM "websites" ORDER BY "id"'
    ):
        website_id_by_key.setdefault((owner_id, normalize_url(url)), website_id)
    return TargetState(
        users=IdPool(
            (row[0] for row in conn.execute('SELECT "id" FROM "users"')),
            sequences.get("users", 0),
        ),
        categories=IdPool(
            (row[0] for row in conn.execute('SELECT "id" FROM "categories"')),
            sequences.get("categories", 0),
        ),
        websites=IdPool(
            (row[0] for row in conn.execute('SELECT "id" FROM "websites"')),
            sequences.get("websites", 0),
        ),
        user_id_by_name=dict(conn.execute('SELECT "username", "id" FROM "users"')),
        category_id_by_name=dict(conn.execute('SELECT "name", "id" FROM "categories"')),
        website_id_by_key=website_id_by_key,
    )


# ---------------------------------------------------------------- 合并方案


@dataclass
class TableStats:
    """一张表的统计"""

    inserted: int = 0
    skipped: int = 0
    mapped: int = 0  # 跳过的行里，旧 id 映射到已有记录的数量
    reassigned: int = 0  # 插入的行里，原 id 被占用而重新分配的数量


@dataclass
class Plan:
    """合并方案：演练和 --apply 算出来的是同一份"""

    rows: dict[str, list[Row]] = field(default_factory=dict)  # 表名 → 要插入的行
    stats: dict[str, TableStats] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)  # --verbose 时逐条输出


def build_plan(source: Mapping[str, list[Row]], state: TargetState) -> Plan:
    """算出合并方案：哪些行插入（id、外键都已换成目标库的）、哪些跳过。只动内存，不碰数据库。

    调用前要先过 check_source，所以行里的外键一定能在 source 里找到对应的行。
    方案推进时同步更新 state——刚插入的行也算「目标库已有」，所以旧库里重复的同名账号、
    同用户同 URL 的网站只有第一行会被插入。
    """
    plan = Plan(
        rows={table: [] for table, _ in TABLES},
        stats={table: TableStats() for table, _ in TABLES},
    )
    user_ids: dict[int, int] = {}  # 旧用户 id → 目标库用户 id
    category_ids: dict[int, int] = {}  # 旧分类 id → 目标库分类 id

    def insert(table: str, row: Row, label: str, pool: IdPool) -> Row:
        """记下一行待插入的数据并定好 id。row 里的外键由调用方先换成目标库的 id"""
        new_id, reassigned = pool.take(row["id"])
        new_row = {**row, "id": new_id}
        plan.rows[table].append(new_row)
        plan.stats[table].inserted += 1
        plan.stats[table].reassigned += int(reassigned)
        note = f"[{table}] 插入 {label}（id {new_id}"
        if reassigned:
            note += f"，原 id {row['id']} 已被占用"
        plan.notes.append(note + "）")
        return new_row

    for row in source["users"]:
        existing = state.user_id_by_name.get(row["username"])
        if existing is not None:
            user_ids[row["id"]] = existing
            plan.stats["users"].skipped += 1
            plan.stats["users"].mapped += 1
            plan.notes.append(
                f"[users] 跳过 {row['username']}：目标库已有同名账号（id {existing}），"
                f"旧 id {row['id']} → {existing}，保留目标库里的账号与密码"
            )
            continue
        new_row = insert("users", row, row["username"], state.users)
        user_ids[row["id"]] = new_row["id"]
        state.user_id_by_name[row["username"]] = new_row["id"]

    for row in source["categories"]:
        existing = state.category_id_by_name.get(row["name"])
        if existing is not None:
            category_ids[row["id"]] = existing
            plan.stats["categories"].skipped += 1
            plan.stats["categories"].mapped += 1
            plan.notes.append(
                f"[categories] 跳过 {row['name']}：目标库已有同名分类（id {existing}），"
                f"旧 id {row['id']} → {existing}"
            )
            continue
        new_row = insert(
            "categories",
            {**row, "created_user_id": user_ids[row["created_user_id"]]},
            row["name"],
            state.categories,
        )
        category_ids[row["id"]] = new_row["id"]
        state.category_id_by_name[row["name"]] = new_row["id"]

    # 本次方案里刚插入的网站：撞上它们说明是源库里自己有重复，不是目标库里早就有
    inserted_keys: set[tuple[int, str]] = set()
    for row in source["websites"]:
        owner_id = user_ids[row["owner_id"]]
        category_id = row["category_id"]
        key = (owner_id, normalize_url(row["url"]))
        existing_id = state.website_id_by_key.get(key)
        if existing_id is not None:
            plan.stats["websites"].skipped += 1
            if key in inserted_keys:
                # 旧库对「同一用户同 URL」没有唯一约束，这种重复是可能出现的；源库按 id 排序读出，先读到的那条 id 小
                plan.notes.append(
                    f"[websites] 跳过 {row['name']}（{row['url']}）：源库里前一条"
                    f"是同一用户的同一个 URL，只保留源库 id 小的那条"
                )
            else:
                plan.notes.append(
                    f"[websites] 跳过 {row['name']}（{row['url']}）：目标库里该用户（id {owner_id}）"
                    f"已有去掉末尾斜杠后相同的 URL（网站 id {existing_id}），"
                    "保留目标库里的版本"
                )
            continue
        new_row = insert(
            "websites",
            {
                **row,
                "owner_id": owner_id,
                "category_id": category_ids[category_id] if category_id is not None else None,
            },
            f"{row['name']}（{row['url']}）",
            state.websites,
        )
        state.website_id_by_key[key] = new_row["id"]
        inserted_keys.add(key)

    return plan


# ---------------------------------------------------------------- 写入目标库


def insert_rows(
    conn: sqlite3.Connection, table: str, columns: Sequence[Column], rows: list[Row]
) -> None:
    """把方案里一张表的行整批插入；行里的值只有整数、浮点、文本、NULL 四种"""
    if not rows:
        return
    column_list = ", ".join(f'"{col.name}"' for col in columns)
    placeholders = ", ".join("?" for _ in columns)
    conn.executemany(
        f'INSERT INTO "{table}" ({column_list}) VALUES ({placeholders})',
        [tuple(row[col.name] for col in columns) for row in rows],
    )


def bump_sequence(conn: sqlite3.Connection, table: str) -> None:
    """把 sqlite_sequence 里这张表的自增序列抬到当前最大 id（只升不降）

    显式写 id 时 SQLite 通常会自己更新序列，这里是再兜一道：保证之后应用新建的记录
    不会撞上迁进来的 id。
    """
    max_id = conn.execute(f'SELECT MAX("id") FROM "{table}"').fetchone()[0] or 0
    row = conn.execute('SELECT "seq" FROM "sqlite_sequence" WHERE "name" = ?', (table,)).fetchone()
    if row is None:
        if max_id > 0:
            conn.execute(
                'INSERT INTO "sqlite_sequence" ("name", "seq") VALUES (?, ?)', (table, max_id)
            )
    elif row[0] < max_id:
        conn.execute('UPDATE "sqlite_sequence" SET "seq" = ? WHERE "name" = ?', (max_id, table))


def execute_plan(conn: sqlite3.Connection, plan: Plan) -> None:
    """按 users → categories → websites 的顺序写入（外键依赖决定顺序），每张表写完抬一下自增序列"""
    for table, columns in TABLES:
        insert_rows(conn, table, columns, plan.rows[table])
        bump_sequence(conn, table)


def backup_target(conn: sqlite3.Connection, sqlite_path: str) -> Path:
    """--apply 写之前给目标库做一份在线备份：目标库旁边的 backup/before_pg_migration_<时间>.sqlite3

    文件名带时间；同一秒里跑两次也不覆盖上一次的备份。
    """
    backup_dir = Path(sqlite_path).parent / BACKUP_DIR_NAME
    stamp = datetime.now(PROJECT_TZ).strftime("%Y%m%d_%H%M%S")
    path = backup_dir / f"{BACKUP_PREFIX}_{stamp}.sqlite3"
    serial = 1
    while path.exists():
        path = backup_dir / f"{BACKUP_PREFIX}_{stamp}_{serial}.sqlite3"
        serial += 1
    dest: sqlite3.Connection | None = None
    try:
        backup_dir.mkdir(parents=True, exist_ok=True)
        dest = sqlite3.connect(path)
        conn.backup(dest)
    except BaseException as exc:
        # 没做完整的备份留着只会误导人，删掉；此时目标库还一行没动
        with contextlib.suppress(OSError):
            path.unlink(missing_ok=True)
        if isinstance(exc, (OSError, sqlite3.Error)):
            raise MigrationError(f"备份目标库失败，没有写入任何数据（{exc}）") from exc
        raise
    finally:
        if dest is not None:
            dest.close()
    return path


# ---------------------------------------------------------------- 图标


@dataclass
class IconResult:
    """图标的处理结果（列的都是 websites.icon 里的文件名）"""

    copied: list[str] = field(default_factory=list)  # 本次拷进 ./icons/ 的；失败回滚时要删掉
    to_copy: list[str] = field(default_factory=list)  # 演练时算出来会拷的
    existing: list[str] = field(default_factory=list)  # 目标里已有，没有覆盖
    missing: list[str] = field(default_factory=list)  # 源目录里没有
    invalid: list[str] = field(default_factory=list)  # 不是文件名（带了路径等），没法当文件拷


def is_plain_filename(name: str) -> bool:
    """icon 字段正常是一个文件名；带路径分隔符的不当文件名用，免得拷到 icons/ 外面去"""
    return bool(name) and name not in {".", ".."} and Path(name).name == name and "\\" not in name


def icon_names_of(rows: Iterable[Row]) -> list[str]:
    """一批网站用到的图标文件名（去掉应用自带的默认图标；排序后输出稳定）"""
    names = {row["icon"] for row in rows if isinstance(row["icon"], str)}
    names.discard(DEFAULT_ICON)
    names.discard("")
    return sorted(names)


def copy_icons(result: IconResult, names: Sequence[str], icons_from: Path, *, apply: bool) -> None:
    """把网站用到的图标从旧目录拷进 ./icons/，结果记进 result。目标里已有的不覆盖；演练只算不拷。

    调用方要先把 result 建好再调这里：拷到一半出错时，回滚靠 result.copied 里的名单把已拷的删掉。
    """
    if names and apply:
        ICONS_DIR.mkdir(parents=True, exist_ok=True)
    for name in names:
        if not is_plain_filename(name):
            result.invalid.append(name)
            continue
        source, target = icons_from / name, ICONS_DIR / name
        if target.exists():
            result.existing.append(name)
        elif not source.is_file():
            result.missing.append(name)
        elif apply:
            # 先记名单再拷：拷到一半失败会留下不完整的文件，回滚时按名单删掉就是原样
            result.copied.append(name)
            shutil.copy2(source, target)
        else:
            result.to_copy.append(name)


def icon_notes(icons: IconResult) -> list[str]:
    """--verbose 时图标的逐条说明"""
    verb = "已拷入" if icons.copied else "将拷入"
    notes = [f"[icons] {verb} {name}" for name in icons.copied or icons.to_copy]
    notes += [f"[icons] 目标里已有，没有覆盖 {name}" for name in icons.existing]
    notes += [f"[icons] 源目录里没有 {name}" for name in icons.missing]
    notes += [f"[icons] 不是文件名，跳过 {name}" for name in icons.invalid]
    return notes


def describe_icons(icons: IconResult, icons_from: Path, *, apply: bool) -> str:
    copied = len(icons.copied) if apply else len(icons.to_copy)
    text = (
        f"图标（--icons-from {icons_from}）：{'拷贝' if apply else '将拷贝'} {copied} 个，"
        f"目标里已有、没有覆盖 {len(icons.existing)} 个，源目录里缺 {len(icons.missing)} 个"
    )
    if icons.invalid:
        text += f"，不是文件名、没法拷贝 {len(icons.invalid)} 个"
    return text


# ---------------------------------------------------------------- 主流程


def resolve_dsn(cli_dsn: str | None) -> str:
    dsn = (cli_dsn or os.environ.get(DSN_ENV) or "").strip()
    if not dsn:
        raise MigrationError(
            f"没有提供源库 DSN：用 --pg-dsn 给，或者设环境变量 {DSN_ENV}"
            "（推荐：密码不出现在命令行参数里）"
        )
    return dsn


def resolve_sqlite_path(cli_path: str | None) -> str:
    """目标库路径：--sqlite 优先，其次环境变量 POSTGRES_SQLITE_DB_PATH，都没给用项目默认路径

    环境变量只从进程环境里读，空串按没给处理。这个脚本不读 .env 文件，uv run 也不会替它加载。
    """
    path = (cli_path or os.environ.get(SQLITE_PATH_ENV) or "").strip()
    return path or DEFAULT_SQLITE_PATH


def resolve_icons_dir(value: str | None) -> Path | None:
    if value is None:
        return None
    icons_from = Path(value)
    if not icons_from.is_dir():
        raise MigrationError(f"--icons-from 指的目录不存在：{value}")
    return icons_from


def undo_writes(conn: sqlite3.Connection, icons: IconResult) -> bool:
    """出错后的收尾：回滚事务、删掉这一轮拷进 ./icons/ 的图标。

    拷图标从不覆盖已有文件，所以把这些文件删掉，icons/ 目录就是原样。
    """
    cleaned = True
    try:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
    except sqlite3.Error:
        cleaned = False
    for name in icons.copied:
        try:
            (ICONS_DIR / name).unlink(missing_ok=True)
        except OSError:
            cleaned = False
    return cleaned


def merge(
    conn: sqlite3.Connection,
    source: Mapping[str, list[Row]],
    icons_from: Path | None,
    *,
    apply: bool,
) -> tuple[Plan, IconResult | None]:
    """在一个事务里并入三张表（顺带拷图标）；任何一步出错就回滚，目标库保持原样。

    --apply 用 BEGIN IMMEDIATE：一开始就拿到写锁，算方案时不会有别的连接往目标库里写。
    图标不是数据库里的东西，回滚不了，所以在提交之前拷：拷失败了就连同事务一起回滚，
    并把这一轮拷进去的图标删掉（见 undo_writes）。
    """
    icons: IconResult | None = None
    try:
        conn.execute("BEGIN IMMEDIATE" if apply else "BEGIN")
        plan = build_plan(source, load_state(conn))
        if apply:
            execute_plan(conn, plan)
        if icons_from is not None:
            # result 先建好：copy_icons 中途出错时，已经拷了哪些要能从这里看出来
            icons = IconResult()
            copy_icons(icons, icon_names_of(plan.rows["websites"]), icons_from, apply=apply)
        conn.execute("COMMIT" if apply else "ROLLBACK")
        return plan, icons
    except BaseException as exc:
        if not undo_writes(conn, icons or IconResult()):
            raise MigrationError(
                "迁移出错，且回滚或清理图标也失败了：请先核对目标库，必要时用备份还原"
            ) from exc
        if apply:
            # 出错时连回滚的结果一起说清楚，别让人去猜目标库现在是什么状态
            fail("出错，已回滚：目标库和 icons/ 目录保持原样。")
        raise


def print_summary(
    plan: Plan,
    *,
    apply: bool,
    backup_path: Path | None,
    icons_from: Path | None,
    icons: IconResult | None,
) -> None:
    print()
    print("迁移完成：" if apply else "演练结果（没有写目标库）：")
    for table, _ in TABLES:
        stats = plan.stats[table]
        line = f"  {table:<11} 插入 {stats.inserted}"
        if stats.reassigned:
            line += f"（其中 {stats.reassigned} 行原 id 被占用，已重新分配）"
        line += f"，跳过 {stats.skipped}"
        if table != "websites":
            what = "账号" if table == "users" else "分类"
            line += f"，映射 {stats.mapped}（跳过的行映射到目标库已有的{what}）"
        print(line)
    print("  refresh_tokens 不迁移：迁移后重新登录即可")
    if icons_from is not None and icons is not None:
        print("  " + describe_icons(icons, icons_from, apply=apply))
    if backup_path is not None:
        print(f"  备份：{backup_path}")
    if not apply:
        print("确认无误后，加 --apply 正式迁移。")


def run(args: argparse.Namespace) -> None:
    dsn = resolve_dsn(args.pg_dsn)
    icons_from = resolve_icons_dir(args.icons_from)
    sqlite_path = resolve_sqlite_path(args.sqlite)

    print(f"源库：{describe_source(dsn)}")
    print(f"目标库：{sqlite_path}")
    print("模式：正式迁移（--apply）" if args.apply else "模式：演练（不写目标库）")

    conn = open_target(sqlite_path, apply=args.apply)
    try:
        # 表结构不对就退出：这一步之前没有写过任何东西
        check_target_schema(conn, sqlite_path)
        # 只有读源库这一步是异步的，事件循环只开在这一步里。备份、事务、拷图标都留在下面的同步流程里：
        # 这样 Ctrl-C 是 Python 的默认语义（立刻抛 KeyboardInterrupt，走 merge 的回滚），
        # 而不是只给主任务打一个取消标记、同步段照常跑完
        source = asyncio.run(read_source(dsn))
        check_source(source)
        print(
            "源库读到："
            + "，".join(f"{table} {len(rows)} 行" for table, rows in source.items())
        )
        # --apply 写之前先备份
        backup_path = backup_target(conn, sqlite_path) if args.apply else None
        plan, icons = merge(conn, source, icons_from, apply=args.apply)
        if args.apply:
            print("迁移已提交。")
    finally:
        conn.close()

    if args.verbose:
        for note in plan.notes:
            print(note)
        if icons is not None:
            for note in icon_notes(icons):
                print(note)
    print_summary(
        plan,
        apply=args.apply,
        backup_path=backup_path,
        icons_from=icons_from,
        icons=icons,
    )


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "把旧 PostgreSQL 部署里的 users / categories / websites 并入 SQLite。"
            "默认只演练（不写目标库），加 --apply 才写，写之前会自动备份。"
        )
    )
    parser.add_argument(
        "--pg-dsn",
        metavar="DSN",
        help=(
            "源库 DSN，例如 postgresql://用户:密码@主机:5432/库名。"
            f"不填则读环境变量 {DSN_ENV}（推荐：密码不出现在命令行参数里）"
        ),
    )
    parser.add_argument(
        "--sqlite",
        metavar="PATH",
        default=None,
        help=(
            f"目标 SQLite 文件。不填依次读环境变量 {SQLITE_PATH_ENV}、{DEFAULT_SQLITE_PATH}"
            "（只读进程环境，不读 .env 文件）"
        ),
    )
    parser.add_argument(
        "--icons-from",
        metavar="DIR",
        help="旧部署的 icons 目录：把这次插入的网站用到的图标拷到 ./icons/，已有的不覆盖",
    )
    parser.add_argument(
        "--verbose", action="store_true", help="逐条列出插入了什么、跳过了什么"
    )
    parser.add_argument(
        "--apply", action="store_true", help="正式写入目标库（默认只演练）"
    )
    return parser.parse_args(argv)


def fail(message: str) -> None:
    """把失败原因写到 stderr。先刷掉 stdout：输出被管道接走时它不是行缓冲的，不然报错会跑到前面的说明文字之前"""
    sys.stdout.flush()
    print(message, file=sys.stderr)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        run(args)
    except MigrationError as exc:
        fail(f"错误：{exc}")
        return EXIT_FAILURE
    except (sqlite3.Error, OSError) as exc:
        fail(f"错误：{type(exc).__name__}: {exc}")
        if isinstance(exc, sqlite3.OperationalError) and "locked" in str(exc):
            # 多半是别的连接正拿着写锁（比如正在运行的后端在写数据）
            fail("目标库被其它连接占用：请稍后再试，或者先停掉后端再迁移。")
        return EXIT_FAILURE
    except KeyboardInterrupt:
        fail("已中断。")
        return EXIT_INTERRUPTED
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
