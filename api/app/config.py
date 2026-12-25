from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore", env_ignore_empty=True)

    database_url: str = "postgresql+psycopg://docintel@127.0.0.1:5432/docintel"
    secret_key: str
    admin_email: str
    admin_password: str
    https_only: bool = False

    anthropic_api_key: str | None = None
    gemini_api_key: str | None = None
    llm_model: str = "claude-opus-5-6"

    data_dir: Path = Path("data")
    max_file_mb: int = 100
    max_pages: int = 5000
    ocr_workers: int = 4
    ai_workers: int = 12

    @property
    def llm_key(self) -> str | None:
        """The key for the chosen model. Without one the built-in rules do the reading."""
        return self.gemini_api_key if self.llm_model.startswith("gemini") else self.anthropic_api_key


settings = Settings()
