from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore", env_ignore_empty=True)

    database_url: str = "postgresql+psycopg://docintel@127.0.0.1:5432/docintel"
    secret_key: str = Field(min_length=32)
    admin_email: str
    admin_password: str = Field(min_length=12)
    https_only: bool = False

    anthropic_api_key: str | None = None
    gemini_api_key: str | None = None
    llm_model: str = "gemini-3.5-flash-lite"

    data_dir: Path = Path("data")
    max_file_mb: int = 500  # a scan of 1,000 pages is often larger than 100 MB
    max_pages: int = 5000
    ocr_workers: int = 2  # each needs up to 0.8 GB of memory, and more than two were no faster on eight cores
    ai_workers: int = 12

    @property
    def llm_key(self) -> str | None:
        """The key for the chosen model. Without one, or with LLM_MODEL=rules, the built-in rules do the reading."""
        keys = {"gemini": self.gemini_api_key, "claude": self.anthropic_api_key}
        return keys.get(self.llm_model.partition("-")[0])


settings = Settings()
