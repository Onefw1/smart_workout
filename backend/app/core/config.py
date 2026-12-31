from functools import lru_cache
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings aligned with docs/06-deployment.md."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "production", "test"] = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    app_version: str = "1.0.0"

    database_url: str = "sqlite:///./data/smart_fitness.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    auto_seed_demo_data: bool = True

    recording_storage_dir: str = "./data/recordings"
    recording_max_bytes: int = 67_108_864
    recording_max_duration_ms: int = 600_000

    llm_enabled: bool = True
    llm_api_key: str = ""
    llm_base_url: str = "https://api.deepseek.com/v1"
    llm_model: str = "deepseek-chat"
    llm_timeout_seconds: float = 3.0
    weekly_llm_timeout_seconds: float = 8.0
    coach_llm_timeout_seconds: float = 3.9

    search_provider: Literal["bocha", "tavily", "none"] = "none"
    search_api_key: str = ""
    xhs_cookie: str = ""
    xhs_allowed_domains: str = "xiaohongshu.com,xhslink.com"
    xhs_allow_http_localhost: bool = False
    xhs_fetch_timeout_seconds: float = 4.0

    @field_validator("llm_timeout_seconds")
    @classmethod
    def clamp_llm_timeout(cls, value: float) -> float:
        if value <= 0:
            return 3.0
        return min(value, 3.0)

    @field_validator("weekly_llm_timeout_seconds")
    @classmethod
    def clamp_weekly_llm_timeout(cls, value: float) -> float:
        if value <= 0:
            return 8.0
        return min(value, 8.0)

    @field_validator("coach_llm_timeout_seconds")
    @classmethod
    def clamp_coach_llm_timeout(cls, value: float) -> float:
        if value <= 0:
            return 3.9
        return min(value, 3.9)

    @field_validator("xhs_fetch_timeout_seconds")
    @classmethod
    def clamp_xhs_fetch_timeout(cls, value: float) -> float:
        if value <= 0:
            return 4.0
        return min(value, 4.0)

    @field_validator("search_provider", mode="before")
    @classmethod
    def normalize_search_provider(cls, value: object) -> object:
        if isinstance(value, str):
            normalized = value.strip().lower()
            return normalized or "none"
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def xhs_allowed_domain_list(self) -> list[str]:
        domains: list[str] = []
        for raw in self.xhs_allowed_domains.split(","):
            domain = raw.strip().lower().rstrip(".")
            if domain.startswith("*."):
                domain = domain[2:]
            domain = domain.lstrip(".")
            if domain and domain not in domains:
                domains.append(domain)
        return domains

    @property
    def llm_mode(self) -> Literal["hybrid_llm", "rule_only"]:
        if self.llm_enabled and bool(self.llm_api_key.strip()):
            return "hybrid_llm"
        return "rule_only"

    @property
    def search_provider_configured(self) -> bool:
        return self.search_provider in ("bocha", "tavily") and bool(self.search_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
