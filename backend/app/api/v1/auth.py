from fastapi import APIRouter, Request, Response, status

from app.api.dependencies import AppSettings, CurrentUser, Database
from app.core.security import ACCESS_COOKIE, REFRESH_COOKIE
from app.schemas.auth import (
    AuthResponse,
    LoginRequest,
    RegisterRequest,
    TokenRefreshRequest,
    UpdateProfileRequest,
    UserResponse,
)
from app.services.auth import AuthResult, AuthService

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _auth_response(result: AuthResult) -> AuthResponse:
    # Tokens travel in the response body; the client stores them and
    # sends the access token back as a Bearer header. No cookies are
    # set: the frontend and backend are different sites, so browsers
    # withheld the session cookies and kept logging users out.
    return AuthResponse(
        user=UserResponse.model_validate(result.user),
        access_token=result.access_token,
        refresh_token=result.refresh_token,
    )


def _bearer_token(request: Request) -> str | None:
    authorization = request.headers.get("authorization", "")
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip() or None
    return None


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest, db: Database, settings: AppSettings
) -> AuthResponse:
    return _auth_response(await AuthService(db, settings).register(payload))


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, db: Database, settings: AppSettings) -> AuthResponse:
    return _auth_response(await AuthService(db, settings).login(payload))


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    request: Request,
    db: Database,
    settings: AppSettings,
    payload: TokenRefreshRequest | None = None,
) -> AuthResponse:
    # Primary transport: the refresh token in the payload. A cookie
    # from before the transport switch is still accepted as fallback.
    token = (payload.refresh_token if payload else None) or request.cookies.get(
        REFRESH_COOKIE
    )
    return _auth_response(await AuthService(db, settings).refresh(token))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    db: Database,
    settings: AppSettings,
    payload: TokenRefreshRequest | None = None,
) -> Response:
    access = _bearer_token(request) or request.cookies.get(ACCESS_COOKIE)
    refresh_token = (payload.refresh_token if payload else None) or request.cookies.get(
        REFRESH_COOKIE
    )
    await AuthService(db, settings).logout(access, refresh_token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserResponse)
async def me(user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(user)


@router.patch("/me", response_model=UserResponse)
async def update_me(
    payload: UpdateProfileRequest,
    user: CurrentUser,
    db: Database,
    settings: AppSettings,
) -> UserResponse:
    updated = await AuthService(db, settings).update_profile(user.id, payload)
    return UserResponse.model_validate(updated)
