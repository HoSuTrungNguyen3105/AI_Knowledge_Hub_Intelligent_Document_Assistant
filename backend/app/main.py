import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from app.api.v1 import (
    agents,
    ai_usage,
    analytics,
    approvals,
    auth,
    chat,
    code_analyzer,
    collab,
    compare,
    credential_bindings,
    dashboard,
    evaluations,
    health,
    n8n_factory,
    n8n_platform,
    notifications,
    providers,
    projects,
    resources,
    seed,
    service_keys,
    studio_projects,
    workflow_schedules,
    workflow_templates,
    workflows,
    workspaces,
)
from app.core.config import Settings, get_settings
from app.core.database import get_database, lifespan_mongo
from app.core.middleware import RateLimiter, SecurityMiddleware
from app.services.ai.base_provider import ProviderError
from app.services.schedule_runner import run_scheduler_loop

logger = logging.getLogger(__name__)

def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        async with lifespan_mongo(settings) as client:
            _app.state.mongo_client = client
            scheduler_task = asyncio.create_task(
                run_scheduler_loop(get_database(client, settings), settings)
            )
            _app.state.scheduler_task = scheduler_task
            try:
                yield
            finally:
                scheduler_task.cancel()

    application = FastAPI(
        title="AI Knowledge Hub API",
        version="0.1.0",
        description="Phase 1: authentication, database readiness, and user dashboard.",
        lifespan=lifespan,
    )
    application.state.settings = settings
    application.state.rate_limiter = RateLimiter(settings)
    application.add_middleware(
        SecurityMiddleware, settings=settings, limiter=application.state.rate_limiter
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "Authorization"],
    )

    @application.exception_handler(ProviderError)
    async def provider_error(_request: Request, exc: ProviderError):
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    @application.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, exc: RequestValidationError):
        path = _request.url.path
        if "/ai/agent-teams" in path or "/ai/agent-workflows" in path or "/ai/n8n-factory" in path:
            # These payloads carry no secrets (team/workflow metadata only), so
            # the caller gets a *sanitised* field list — loc/msg/type only,
            # never input/ctx/url — instead of the generic masked code that
            # made a too-long title surface as "invalid_provider_configuration".
            fields = [
                {"type": e["type"], "loc": list(e["loc"]), "msg": e["msg"]}
                for e in exc.errors()
            ]
            return JSONResponse(
                status_code=422,
                content={
                    "detail": {
                        "code": "validation_error",
                        "message": "The submitted data is invalid.",
                        "fields": fields,
                    }
                },
            )
        if path.startswith("/api/v1/ai"):
            # Never echo submitted keys, passwords, extra field names or parser context.
            error = ProviderError("invalid_provider_configuration")
            return JSONResponse(status_code=error.status_code, content={"detail": error.detail})
        # Pydantic's default input/ctx fields can echo submitted passwords.
        errors = [
            {"type": error["type"], "loc": list(error["loc"]), "msg": error["msg"]}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": errors})

    @application.exception_handler(PyMongoError)
    async def database_error(_request: Request, exc: PyMongoError):
        logger.error("Database request failed (%s)", type(exc).__name__)
        return JSONResponse(status_code=503, content={"detail": "Database unavailable"})

    @application.exception_handler(Exception)
    async def unexpected_error(_request: Request, exc: Exception):
        # Full traceback, server-side only: logging just the exception
        # type made production 500s undiagnosable (the analytics overview
        # and provider-sync failures could not be traced without it).
        # The response body stays the same generic message.
        logger.exception(
            "Request failed (%s) at %s", type(exc).__name__, _request.url.path
        )
        if _request.url.path.startswith("/api/v1/ai"):
            return JSONResponse(
                status_code=500,
                content={
                    "detail": {"code": "internal_server_error", "message": "Internal server error."}
                },
                headers={"Cache-Control": "no-store"},
            )
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})

    for router in (
        health.router,
        auth.router,
        dashboard.router,
        providers.router,
        projects.router,
        resources.router,
        chat.router,
        collab.router,
        compare.router,
        evaluations.router,
        code_analyzer.router,
        agents.router,
        workflows.router,
        workflow_schedules.router,
        n8n_factory.router,
        n8n_platform.router,
        credential_bindings.router,
        service_keys.router,
        workflow_templates.router,
        notifications.router,
        seed.router,
        studio_projects.router,
        workspaces.router,
        analytics.router,
        ai_usage.router,
        approvals.router,
    ):
        application.include_router(router, prefix="/api/v1")
    return application


app = create_app()