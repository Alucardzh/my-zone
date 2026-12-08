"""
# @ Author: Alucard
# @ Create Time: 2025-09-30 15:08:26
# @ Modified by: Alucard
# @ Modified time: 2025-10-10 15:37:50
# @ Description:
"""

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from tortoise.exceptions import IntegrityError

from app.db.models import User, RefreshToken
from app.schemas import UserCreate, UserLogin, Token, RefreshRequest
from app.security import (
    get_password_hash,
    verify_password,
    create_access_token,
    create_refresh_token,
    get_current_user,
    decode_token,
)


router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=Token)
async def register(payload: UserCreate) -> Token:
    """注册用户接口(不适用，仅保留)

    Args:
        payload (UserCreate): 用户注册信息

    Raises:
        HTTPException: 用户名已存在时抛出

    Returns:
        Token: 包含 access_token 和 refresh_token
    """
    try:
        user = await User.create(
            username=payload.username,
            password_hash=get_password_hash(payload.password),
        )
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Username already exists"
        ) from exc

    # 创建 access token
    access_token = create_access_token(subject=user.username)

    # 创建 refresh token 并存储到数据库
    refresh_token_str, expires_at = create_refresh_token(subject=user.username)
    await RefreshToken.create_token(
        token=refresh_token_str, user=user, expires_at=expires_at
    )

    return Token(access_token=access_token, refresh_token=refresh_token_str)


@router.post("/login", response_model=Token)
async def login(payload: UserLogin) -> Token:
    """登录接口，返回 access_token 和 refresh_token

    Args:
        payload (UserLogin): 登录凭证

    Raises:
        HTTPException: 认证失败时抛出

    Returns:
        Token: 包含 access_token 和 refresh_token
    """
    user = await User.get_or_none(username=payload.username)
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials"
        )

    # 创建 access token
    access_token = create_access_token(subject=user.username)

    # 创建 refresh token 并存储到数据库
    refresh_token_str, expires_at = create_refresh_token(subject=user.username)
    await RefreshToken.create_token(
        token=refresh_token_str, user=user, expires_at=expires_at
    )

    return Token(access_token=access_token, refresh_token=refresh_token_str)


@router.get("/me")
async def me(user: User = Depends(get_current_user)) -> JSONResponse:
    """根据token查询当前用户信息

    Args:
        user (User, optional): Defaults to Depends(get_current_user).

    Returns:
        JSONResponse: _description_
    """
    return JSONResponse(
        content={"id": user.id, "username": user.username}, status_code=200
    )


@router.post("/refresh", response_model=Token)
async def refresh(payload: RefreshRequest) -> Token:
    """使用 refresh_token 刷新 access_token

    Args:
        payload (RefreshRequest): 包含 refresh_token 的请求

    Raises:
        HTTPException: refresh_token 无效或已过期时抛出

    Returns:
        Token: 新的 access_token 和 refresh_token（refresh token 轮换）
    """
    # 验证 refresh token 格式
    token_payload = decode_token(payload.refresh_token)
    if token_payload is None or token_payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token"
        )

    username = token_payload.get("sub")
    if username is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token"
        )

    # 检查 refresh token 是否在数据库中且有效
    refresh_token_record = await RefreshToken.get_valid_token(payload.refresh_token)
    if refresh_token_record is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    # 获取用户
    user = await User.get(username=username)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found"
        )

    # 创建新的 access token
    access_token = create_access_token(subject=user.username)

    # 创建新的 refresh token（refresh token 轮换）
    new_refresh_token_str, new_expires_at = create_refresh_token(subject=user.username)
    await RefreshToken.create_token(
        token=new_refresh_token_str, user=user, expires_at=new_expires_at
    )

    # 撤销旧的 refresh token
    await refresh_token_record.revoke()

    return Token(access_token=access_token, refresh_token=new_refresh_token_str)
