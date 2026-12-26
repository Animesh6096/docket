"""The only module that talks to the language model."""

import base64
import io
from functools import cache
from pathlib import Path
from threading import Lock

import anthropic
from google import genai
from google.genai import types
from PIL import Image
from pydantic import BaseModel, ValidationError

from app.config import settings

PROMPTS = Path(__file__).parent / "prompts"
_starting = Lock()


class TooLong(Exception):
    """The answer did not fit. The caller can retry with fewer pages."""


class Declined(Exception):
    """The model gave no usable answer."""


def explain(error: Exception) -> str:
    """Why a request failed for good, in words a reviewer can act on."""
    code = getattr(error, "code", None) or getattr(error, "status_code", None)
    if code in (429, 503, 529):
        return "The AI service is busy or its quota is used up. Reprocess this document later."
    if code in (401, 403):
        return "The AI service refused the API key."
    return f"Stopped after repeated tries: {type(error).__name__}."


def ask[T: BaseModel](prompt: str, content: list[str | Image.Image], answer: type[T]) -> tuple[T, dict]:
    """The model's answer in the given shape, and what it cost in tokens. The model's name picks the provider."""
    connect, provider = (
        (_gemini_client, _gemini) if settings.llm_model.startswith("gemini") else (_claude_client, _claude)
    )
    with _starting:  # threads must share one client: Gemini's closes its connections when a spare is dropped
        client = connect()
    return provider(client, (PROMPTS / f"{prompt}.md").read_text(), content, answer)


@cache
def _claude_client() -> anthropic.Anthropic:
    return anthropic.Anthropic(api_key=settings.llm_key, max_retries=4, timeout=300)


def _claude[T: BaseModel](
    client: anthropic.Anthropic, system: str, content: list[str | Image.Image], answer: type[T]
) -> tuple[T, dict]:
    try:
        response = client.messages.parse(
            model=settings.llm_model,
            max_tokens=16_000,
            system=system,
            messages=[{"role": "user", "content": claude_blocks(content)}],
            output_format=answer,
            output_config={"effort": "low"},
        )
    except ValidationError as error:  # parse() raises on a cut-short answer before its stop reason can be read
        raise TooLong from error
    if response.stop_reason == "max_tokens":
        raise TooLong
    if response.stop_reason != "end_turn" or response.parsed_output is None:
        raise Declined(response.stop_reason)
    return response.parsed_output, _usage(response.usage.input_tokens, response.usage.output_tokens)


def claude_blocks(content: list[str | Image.Image]) -> list[dict]:
    def block(part: str | Image.Image) -> dict:
        if isinstance(part, str):
            return {"type": "text", "text": part}
        data = base64.standard_b64encode(_webp(part)).decode()
        return {"type": "image", "source": {"type": "base64", "media_type": "image/webp", "data": data}}

    return [block(part) for part in content]


@cache
def _gemini_client() -> genai.Client:
    retry = types.HttpRetryOptions(attempts=5, initial_delay=2, max_delay=60)
    return genai.Client(api_key=settings.llm_key, http_options=types.HttpOptions(timeout=300_000, retry_options=retry))


def _gemini[T: BaseModel](
    client: genai.Client, system: str, content: list[str | Image.Image], answer: type[T]
) -> tuple[T, dict]:
    response = client.models.generate_content(
        model=settings.llm_model,
        contents=[
            part if isinstance(part, str) else types.Part.from_bytes(data=_webp(part), mime_type="image/webp")
            for part in content
        ],
        config=types.GenerateContentConfig(
            system_instruction=system,
            max_output_tokens=16_000,
            response_mime_type="application/json",
            response_json_schema=answer.model_json_schema(),
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
        ),
    )
    reason = response.candidates[0].finish_reason if response.candidates else "blocked"
    if reason == types.FinishReason.MAX_TOKENS:
        raise TooLong
    if reason != types.FinishReason.STOP or not response.text:
        raise Declined(str(reason))
    tokens = response.usage_metadata
    written = (tokens.candidates_token_count or 0) + (tokens.thoughts_token_count or 0)
    try:
        return answer.model_validate_json(response.text), _usage(tokens.prompt_token_count or 0, written)
    except ValidationError as error:
        raise Declined("answer did not match the schema") from error


def _usage(read: int, written: int) -> dict:
    return {"model": settings.llm_model, "input_tokens": read, "output_tokens": written}


def _webp(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=80)
    return buffer.getvalue()
