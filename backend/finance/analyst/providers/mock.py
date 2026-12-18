"""A scripted provider for automated tests: no keys, no network.

Each ``generate`` call pops the next scripted item: a ``ProviderReply`` is
returned, an exception is raised. Calls are recorded for assertions.
"""

from __future__ import annotations

import copy
import json
from typing import Any

from .base import ProviderReply, Turn


def reply(data: Any, *, finish: str = "complete", model: str = "mock-model") -> ProviderReply:
    """A reply whose text is ``data`` (a dict is JSON-encoded)."""
    text = data if isinstance(data, str) or data is None else json.dumps(data)
    return ProviderReply(text=text, finish=finish, model=model)  # type: ignore[arg-type]


class MockProvider:
    def __init__(
        self,
        *script: ProviderReply | Exception,
        name: str = "mock",
        label: str = "Mock provider",
        model: str = "mock-model",
        configured: bool = True,
    ) -> None:
        self.name = name
        self.label = label
        self.model = model
        self._configured = configured
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []

    def configured(self) -> bool:
        return self._configured

    def generate(self, *, system: str, turns: list[Turn], schema: dict[str, Any], max_output_tokens: int) -> ProviderReply:
        self.calls.append(
            {"system": system, "turns": list(turns), "schema": copy.deepcopy(schema), "max_output_tokens": max_output_tokens}
        )
        if not self.script:
            raise AssertionError(f"{self.name}: no scripted reply left")
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item
