from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    data_dir: Path = Path("data")

    embed_model: str = "mlx-community/bge-m3-mlx-8bit"
    embed_max_length: int = 512
    embed_batch_size: int = 32

    chunk_target_tokens: int = 250
    chunk_max_tokens: int = 400
    chunk_overlap_tokens: int = 40

    retrieve_top_k: int = 6
    prompt_chunk_budget: int = 800

    llm_base_url: str = "https://api.deepseek.com"
    llm_api_key: str = ""
    llm_model: str = "deepseek-flash"

    dashscope_api_key: str = ""
    dashscope_base_url: str = "https://dashscope.aliyuncs.com/api/v1"
    tts_model: str = "qwen3-tts-flash"
    asr_model: str = "fun-asr-flash-2026-06-15"
    voice_max_chars: int = 300

    github_client_id: str = ""
    github_client_secret: str = ""
    github_redirect_uri: str = "http://localhost:8000/api/auth/callback"
    jwt_secret: str = ""
    whitelist_logins: str = ""
    dev_login: bool = False
    # 抓取网页与 GitHub 授权走的外发代理；留空表示直连。
    # 不读 NO_PROXY / HTTP_PROXY 环境变量——httpx 0.29 遇到 NO_PROXY 里的 [::1] 会直接抛异常。
    outbound_proxy: str = ""

    daily_question_limit: int = 100
    daily_message_limit: int = 50
    max_stacks_per_user: int = 20
    max_material_bytes_per_user: int = 500 * 1024 * 1024
    url_fetch_per_minute: int = 10


settings = Settings()


def allowed_logins() -> set[str]:
    return {item.strip() for item in settings.whitelist_logins.split(",") if item.strip()}
