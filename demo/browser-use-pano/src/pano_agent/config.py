"""Configuration management for Pano Agent."""

from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class PanoAgentConfig(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # LLM
    anthropic_api_key: str = Field(default="", description="Anthropic API key")
    anthropic_model: str = Field(default="claude-3-5-sonnet-20241022", description="Anthropic model name")
    anthropic_api_url: str = Field(default="", description="Anthropic-compatible API base URL (e.g. http://10.118.131.164:xxxx/v1)")

    # Browser
    browser_headless: bool = Field(default=False, description="Run browser in headless mode")
    browser_use_vision: bool = Field(default=True, description="Enable vision for browser-use Agent")
    browser_window_width: int = Field(default=1280, description="Browser window width")
    browser_window_height: int = Field(default=720, description="Browser window height")

    # Recording
    recordings_dir: Path = Field(default=Path("recordings"), description="Directory to store recordings")
    screenshot_enabled: bool = Field(default=True, description="Enable screenshot capture")

    @field_validator("recordings_dir", mode="before")
    @classmethod
    def _ensure_path(cls, value: str | Path) -> Path:
        return Path(value).expanduser().resolve()

    def ensure_dirs(self) -> None:
        """Create required directories if they do not exist."""
        self.recordings_dir.mkdir(parents=True, exist_ok=True)
