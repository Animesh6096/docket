"""Stand-in for app.llm.ask that uses a signed-in Claude Code CLI, for measuring without an API key.
Same prompts, same schema, same images. Not used by the application."""

import json
import subprocess
import tempfile
import time

from pydantic import BaseModel

from app import llm


def ask[T: BaseModel](prompt: str, content: list, answer: type[T]) -> tuple[T, dict]:
    command = [
        "claude", "-p", "--model", llm.settings.llm_model, "--effort", "low", "--tools", "", "--setting-sources", "",
        "--strict-mcp-config", "--no-session-persistence", "--verbose",
        "--input-format", "stream-json", "--output-format", "stream-json",
        "--system-prompt", (llm.PROMPTS / f"{prompt}.md").read_text(),
        "--json-schema", json.dumps(answer.model_json_schema()),
    ]  # fmt: skip
    message = json.dumps({"type": "user", "message": {"role": "user", "content": llm.claude_blocks(content)}}) + "\n"
    for attempt in range(3):
        run = subprocess.run(
            command, input=message, capture_output=True, text=True, cwd=tempfile.gettempdir(), timeout=600
        )
        events = [json.loads(line) for line in run.stdout.splitlines() if line.startswith("{")]
        result = next((e for e in reversed(events) if e.get("type") == "result"), {})
        if output := result.get("structured_output"):
            usage = next(iter(result["modelUsage"].values()))
            sent = usage["inputTokens"] + usage["cacheReadInputTokens"] + usage["cacheCreationInputTokens"]
            tokens = {"input_tokens": sent, "output_tokens": usage["outputTokens"], "cost": result["total_cost_usd"]}
            return answer.model_validate(output), {"model": llm.settings.llm_model} | tokens
        time.sleep(5 * (attempt + 1))
    raise llm.Declined((result.get("result") or run.stderr or "no answer")[:300])
