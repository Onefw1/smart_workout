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

    llm_enabled: bool = True
    llm_api_key: str = ""
    llm_base_url: str = "https://api.deepseek.com/v1"
    llm_model: str = "deepseek-chat"
    llm_timeout_seconds: float = 3.0

    @field_validator("llm_timeout_seconds")
    @classmethod
    def clamp_llm_timeout(cls, value: float) -> float:
        if value <= 0:
            return 3.0
        return min(value, 3.0)

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def llm_mode(self) -> Literal["hybrid_llm", "rule_only"]:
        if self.llm_enabled and bool(self.llm_api_key.strip()):
            return "hybrid_llm"
        return "rule_only"


@lru_cache
def get_settings() -> Settings:
    return Settings()
