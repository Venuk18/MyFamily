from fastapi import APIRouter, HTTPException, status

from app.schemas_catchup import AssistantChatRequest, AssistantChatResponse
from app.services.catchup import chat_with_family_assistant
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])


@router.post("/chat", response_model=AssistantChatResponse)
async def assistant_chat(payload: AssistantChatRequest) -> AssistantChatResponse:
    """Respond to family planning, announcement drafting, and conversation queries via Sarvam AI."""
    try:
        return await chat_with_family_assistant(payload)
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
