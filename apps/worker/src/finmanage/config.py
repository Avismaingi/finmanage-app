"""Runtime settings, loaded from the environment (see .env.example)."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Supabase / DB
    supabase_url: str = Field(default="", alias="NEXT_PUBLIC_SUPABASE_URL")
    supabase_service_role_key: str = Field(default="", alias="SUPABASE_SERVICE_ROLE_KEY")
    supabase_db_url: str = Field(
        default="postgresql://postgres:postgres@localhost:54322/postgres",
        alias="SUPABASE_DB_URL",
    )

    # worker <-> web
    worker_shared_secret: str = Field(default="", alias="WORKER_SHARED_SECRET")

    # Zerodha
    kite_api_key: str = Field(default="", alias="KITE_API_KEY")
    kite_api_secret: str = Field(default="", alias="KITE_API_SECRET")

    # Google / Gmail
    google_client_id: str = Field(default="", alias="GOOGLE_CLIENT_ID")
    google_client_secret: str = Field(default="", alias="GOOGLE_CLIENT_SECRET")

    # TTS
    tts_provider: str = Field(default="kokoro", alias="TTS_PROVIDER")
    kokoro_model_dir: str = Field(default="/app/models/kokoro", alias="KOKORO_MODEL_DIR")
    kokoro_voice: str = Field(default="af_heart", alias="KOKORO_VOICE")

    # observability
    sentry_dsn: str = Field(default="", alias="SENTRY_DSN_WORKER")

    tz: str = Field(default="Asia/Kolkata", alias="TZ")
    app_base_url: str = Field(default="http://localhost:3000", alias="APP_BASE_URL")


@lru_cache
def get_settings() -> Settings:
    return Settings()
