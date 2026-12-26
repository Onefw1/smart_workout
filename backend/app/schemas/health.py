from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok", "degraded"]
    app_version: str
    database: Literal["ok", "error"]
    llm_mode: Literal["hybrid_llm", "rule_only"]
    timestamp: datetime
