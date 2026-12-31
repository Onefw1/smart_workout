from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass

import httpx
from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.coach import LLMCoachReply
from app.schemas.enums import FallbackReason
from app.schemas.plans import LLMPlanProposal, WeeklyLLMSynthesis

HARD_TIMEOUT_CAP_SECONDS = 2.9
WEEKLY_HARD_TIMEOUT_CAP_SECONDS = 7.9
COACH_HARD_TIMEOUT_CAP_SECONDS = 3.9


@dataclass(frozen=True)
class LLMCallResult:
    proposal: LLMPlanProposal | None
    fallback_reason: FallbackReason | None


@dataclass(frozen=True)
class WeeklyLLMCallResult:
    synthesis: WeeklyLLMSynthesis | None
    fallback_reason: FallbackReason | None


@dataclass(frozen=True)
class CoachLLMCallResult:
    reply: LLMCoachReply | None
    fallback_reason: FallbackReason | None


class OpenAICompatibleLLMClient:
    """Async OpenAI-compatible LLM client with <= 3.0s hard timeout & zero-crash fallback."""

    def __init__(
        self,
        settings: Settings,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport

    def is_configured(self) -> bool:
        return self._settings.llm_enabled and bool(self._settings.llm_api_key.strip())

    async def request_plan_proposal(
        self,
        *,
        system_prompt: str,
        user_payload: dict[str, object],
    ) -> LLMCallResult:
        if not self.is_configured():
            return LLMCallResult(proposal=None, fallback_reason=FallbackReason.API_KEY_MISSING)

        budget = min(float(self._settings.llm_timeout_seconds), HARD_TIMEOUT_CAP_SECONDS)
        if budget <= 0:
            budget = HARD_TIMEOUT_CAP_SECONDS

        endpoint = f"{self._settings.llm_base_url.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._settings.llm_api_key.strip()}",
            "Content-Type": "application/json",
        }
        request_body = {
            "model": self._settings.llm_model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
            ],
        }

        timeout_cfg = httpx.Timeout(timeout=budget, connect=min(1.5, budget))
        try:
            async with httpx.AsyncClient(
                timeout=timeout_cfg,
                transport=self._transport,
            ) as client:
                response = await asyncio.wait_for(
                    client.post(endpoint, headers=headers, json=request_body),
                    timeout=budget,
                )
        except (TimeoutError, httpx.TimeoutException):
            return LLMCallResult(proposal=None, fallback_reason=FallbackReason.TIMEOUT)
        except httpx.RequestError:
            return LLMCallResult(proposal=None, fallback_reason=FallbackReason.NETWORK_ERROR)

        if response.status_code < 200 or response.status_code >= 300:
            return LLMCallResult(proposal=None, fallback_reason=FallbackReason.HTTP_ERROR)

        try:
            raw_body = json.loads(response.text)
        except json.JSONDecodeError:
            return LLMCallResult(proposal=None, fallback_reason=FallbackReason.INVALID_JSON)

        if not isinstance(raw_body, dict):
            return LLMCallResult(
                proposal=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        candidate: object
        if "choices" in raw_body:
            choices = raw_body.get("choices")
            if not isinstance(choices, list) or not choices:
                return LLMCallResult(
                    proposal=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            first = choices[0]
            if not isinstance(first, dict):
                return LLMCallResult(
                    proposal=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            message = first.get("message")
            if not isinstance(message, dict) or not isinstance(message.get("content"), str):
                return LLMCallResult(
                    proposal=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            content_str = message["content"].strip()
            try:
                candidate = json.loads(content_str)
            except json.JSONDecodeError:
                return LLMCallResult(proposal=None, fallback_reason=FallbackReason.INVALID_JSON)
        else:
            candidate = raw_body

        try:
            proposal = LLMPlanProposal.model_validate(candidate)
        except ValidationError:
            return LLMCallResult(
                proposal=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        return LLMCallResult(proposal=proposal, fallback_reason=None)

    async def request_weekly_synthesis(
        self,
        *,
        system_prompt: str,
        user_payload: dict[str, object],
    ) -> WeeklyLLMCallResult:
        """Call OpenAI-compatible chat endpoint with <= 8.0s budget for weekly synthesis."""
        if not self.is_configured():
            return WeeklyLLMCallResult(
                synthesis=None,
                fallback_reason=FallbackReason.API_KEY_MISSING,
            )

        budget = min(
            float(self._settings.weekly_llm_timeout_seconds),
            WEEKLY_HARD_TIMEOUT_CAP_SECONDS,
        )
        if budget <= 0:
            budget = WEEKLY_HARD_TIMEOUT_CAP_SECONDS

        endpoint = f"{self._settings.llm_base_url.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._settings.llm_api_key.strip()}",
            "Content-Type": "application/json",
        }
        request_body = {
            "model": self._settings.llm_model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
            ],
        }

        timeout_cfg = httpx.Timeout(timeout=budget, connect=min(1.5, budget))
        try:
            async with httpx.AsyncClient(
                timeout=timeout_cfg,
                transport=self._transport,
            ) as client:
                response = await asyncio.wait_for(
                    client.post(endpoint, headers=headers, json=request_body),
                    timeout=budget,
                )
        except (TimeoutError, httpx.TimeoutException):
            return WeeklyLLMCallResult(synthesis=None, fallback_reason=FallbackReason.TIMEOUT)
        except httpx.RequestError:
            return WeeklyLLMCallResult(
                synthesis=None,
                fallback_reason=FallbackReason.NETWORK_ERROR,
            )

        if response.status_code < 200 or response.status_code >= 300:
            return WeeklyLLMCallResult(synthesis=None, fallback_reason=FallbackReason.HTTP_ERROR)

        try:
            raw_body = json.loads(response.text)
        except json.JSONDecodeError:
            return WeeklyLLMCallResult(
                synthesis=None,
                fallback_reason=FallbackReason.INVALID_JSON,
            )

        if not isinstance(raw_body, dict):
            return WeeklyLLMCallResult(
                synthesis=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        candidate: object
        if "choices" in raw_body:
            choices = raw_body.get("choices")
            if not isinstance(choices, list) or not choices:
                return WeeklyLLMCallResult(
                    synthesis=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            first = choices[0]
            if not isinstance(first, dict):
                return WeeklyLLMCallResult(
                    synthesis=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            message = first.get("message")
            if not isinstance(message, dict) or not isinstance(message.get("content"), str):
                return WeeklyLLMCallResult(
                    synthesis=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            content_str = message["content"].strip()
            try:
                candidate = json.loads(content_str)
            except json.JSONDecodeError:
                return WeeklyLLMCallResult(
                    synthesis=None,
                    fallback_reason=FallbackReason.INVALID_JSON,
                )
        else:
            candidate = raw_body

        try:
            synthesis = WeeklyLLMSynthesis.model_validate(candidate)
        except ValidationError:
            return WeeklyLLMCallResult(
                synthesis=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        return WeeklyLLMCallResult(synthesis=synthesis, fallback_reason=None)

    async def request_coach_reply(
        self,
        *,
        system_prompt: str,
        user_payload: dict[str, object],
    ) -> CoachLLMCallResult:
        """Call OpenAI-compatible endpoint with <= 4.0s (capped 3.9s) budget for Coach chat."""
        if not self.is_configured():
            return CoachLLMCallResult(
                reply=None,
                fallback_reason=FallbackReason.API_KEY_MISSING,
            )

        budget = min(
            float(self._settings.coach_llm_timeout_seconds),
            COACH_HARD_TIMEOUT_CAP_SECONDS,
        )
        if budget <= 0:
            budget = COACH_HARD_TIMEOUT_CAP_SECONDS

        endpoint = f"{self._settings.llm_base_url.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._settings.llm_api_key.strip()}",
            "Content-Type": "application/json",
        }
        request_body = {
            "model": self._settings.llm_model,
            "temperature": 0.3,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
            ],
        }

        timeout_cfg = httpx.Timeout(timeout=budget, connect=min(1.5, budget))
        try:
            async with httpx.AsyncClient(
                timeout=timeout_cfg,
                transport=self._transport,
            ) as client:
                response = await asyncio.wait_for(
                    client.post(endpoint, headers=headers, json=request_body),
                    timeout=budget,
                )
        except (TimeoutError, httpx.TimeoutException):
            return CoachLLMCallResult(reply=None, fallback_reason=FallbackReason.TIMEOUT)
        except httpx.RequestError:
            return CoachLLMCallResult(
                reply=None,
                fallback_reason=FallbackReason.NETWORK_ERROR,
            )

        if response.status_code < 200 or response.status_code >= 300:
            return CoachLLMCallResult(reply=None, fallback_reason=FallbackReason.HTTP_ERROR)

        try:
            raw_body = json.loads(response.text)
        except json.JSONDecodeError:
            return CoachLLMCallResult(
                reply=None,
                fallback_reason=FallbackReason.INVALID_JSON,
            )

        if not isinstance(raw_body, dict):
            return CoachLLMCallResult(
                reply=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        candidate: object
        if "choices" in raw_body:
            choices = raw_body.get("choices")
            if not isinstance(choices, list) or not choices:
                return CoachLLMCallResult(
                    reply=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            first = choices[0]
            if not isinstance(first, dict):
                return CoachLLMCallResult(
                    reply=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            message = first.get("message")
            if not isinstance(message, dict) or not isinstance(message.get("content"), str):
                return CoachLLMCallResult(
                    reply=None,
                    fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
                )
            content_str = message["content"].strip()
            try:
                candidate = json.loads(content_str)
            except json.JSONDecodeError:
                return CoachLLMCallResult(
                    reply=None,
                    fallback_reason=FallbackReason.INVALID_JSON,
                )
        else:
            candidate = raw_body

        try:
            reply = LLMCoachReply.model_validate(candidate)
        except ValidationError:
            return CoachLLMCallResult(
                reply=None,
                fallback_reason=FallbackReason.SCHEMA_VALIDATION_FAILED,
            )

        return CoachLLMCallResult(reply=reply, fallback_reason=None)
