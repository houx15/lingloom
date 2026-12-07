import hmac
import os
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, Header, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .analysis import Analyzer, VERSION


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lang: Literal["ja", "es", "fr"]
    sentences: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        min_length=1,
        max_length=20,
    )

    @field_validator("sentences")
    @classmethod
    def sentences_must_not_be_blank(cls, values: list[str]) -> list[str]:
        if any(not value.strip() for value in values):
            raise ValueError("sentences must not be blank")
        return values


def create_app(analyzer_factory=Analyzer) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.analyzer = analyzer_factory()
        yield
        app.state.analyzer = None

    app = FastAPI(title="Lingloom Analyzer", version=VERSION, lifespan=lifespan)

    @app.get("/health")
    def health() -> dict[str, str | bool]:
        return {"ok": True, "version": VERSION}

    @app.post("/analyze")
    def analyze(
        body: AnalyzeRequest,
        request: Request,
        authorization: Annotated[str | None, Header()] = None,
    ) -> dict:
        expected = os.getenv("ANALYZER_TOKEN")
        if expected is not None:
            prefix = "Bearer "
            supplied = authorization[len(prefix) :] if authorization and authorization.startswith(prefix) else ""
            if not hmac.compare_digest(
                supplied.encode("utf-8"),
                expected.encode("utf-8"),
            ):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="unauthorized",
                    headers={"WWW-Authenticate": "Bearer"},
                )
        return request.app.state.analyzer.analyze(body.lang, body.sentences)

    return app


app = create_app()
