from fastapi import APIRouter, HTTPException, status

from app.schemas_catchup import (
    CatchUpAskRequest,
    CatchUpAskResponse,
    CatchUpSummaryRequest,
    CatchUpSummaryResponse,
)
from app.services.catchup import answer_catchup_question, generate_catchup_summary
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)

router = APIRouter(prefix="/api/v1/catchup", tags=["catchup"])


def _handle_sarvam_error(exc: Exception) -> HTTPException:
    if isinstance(exc, SarvamConfigError):
        return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    if isinstance(exc, SarvamRateLimitError):
        return HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc))
    if isinstance(exc, SarvamTimeoutError):
        return HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc))
    if isinstance(exc, SarvamAPIError):
        return HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))
    return HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Unexpected AI error.")


@router.post("/summary", response_model=CatchUpSummaryResponse)
async def catchup_summary(payload: CatchUpSummaryRequest) -> CatchUpSummaryResponse:
    """Generate a grounded Catch-Up AI summary for the supplied conversation messages."""
    if not payload.messages:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Conversation has no messages to analyze.",
        )
    try:
        return await generate_catchup_summary(payload)
    except (SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamAPIError) as exc:
        raise _handle_sarvam_error(exc) from exc


@router.post("/ask", response_model=CatchUpAskResponse)
async def catchup_ask(payload: CatchUpAskRequest) -> CatchUpAskResponse:
    """Answer a follow-up question grounded strictly in the supplied family messages."""
    if not payload.messages:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Conversation has no messages to search.",
        )
    try:
        return await answer_catchup_question(payload)
    except (SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamAPIError) as exc:
        raise _handle_sarvam_error(exc) from exc
