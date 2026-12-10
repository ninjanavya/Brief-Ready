from typing import Literal

from pydantic import BaseModel, Field, ValidationError, field_validator

from gemini_client import generate_structured_json

RequirementClassification = Literal["Confirmed", "Unclear", "Missing"]

ANALYSIS_SYSTEM_INSTRUCTION = """You are a senior software requirements analyst for BriefReady.
Analyze the user's project_request and extract atomic, distinct project requirements classified into:
- Confirmed: Clearly stated, unambiguous, non-contradictory functional or scope requirements explicitly supported by an exact quote from project_request.
- Unclear: Mentioned or implied requirements in project_request that use subjective, vague, or underspecified terms, or directly conflict with another requirement in project_request and need clarification, supported by an exact quote from project_request.
- Missing: Important project requirements or specifications NOT provided anywhere in project_request (for example: target audience, specific pages/content, branding/assets, CMS or tech stack, hosting, timeline, budget, integrations).

Strict rules:
1. Separate explicit requirements from vague descriptive terms instead of bundling them together. For example, in "modern portfolio website": "portfolio website" is Confirmed (with supporting_quote "portfolio website"), while "modern" / modern design is Unclear (with supporting_quote "modern").
2. Never convert an unspecified implementation detail into a Confirmed requirement. Keep Confirmed requirements strictly at the level stated in the text: for example, "let clients reach out" confirms a client contact mechanism (Confirmed), not a specific implementation such as a contact form, email link, or booking widget (the specific contact method remains Unclear or Missing).
3. Detect mutually incompatible or contradictory requirements. When requirements directly conflict with each other (for example, requesting both a "one-page website" and "five separate pages", or "no navigation menu" alongside "easily navigate between all pages"), mark ALL directly conflicting requirements as Unclear—never mark one side Confirmed—and explain the conflict in each finding's explanation. Keep unrelated, clearly stated, non-conflicting requirements (such as building a "website") Confirmed.
4. For Confirmed and Unclear findings, supporting_quote MUST be an exact, verbatim substring copied character-for-character from project_request (same capitalization, spacing, and punctuation). Never paraphrase, fix typos, truncate with ellipses, or invent quotes.
5. For Missing findings, supporting_quote MUST be null.
6. Every finding must include a concise requirement name/statement, its classification, supporting_quote, and a clear explanation.
7. Do not invent facts or assumptions not grounded in project_request."""


class AnalysisValidationError(ValueError):
    """Raised when Gemini analysis output fails structure or quote validation."""


class AnalyzeRequest(BaseModel):
    """Request payload for BriefReady project requirement analysis."""

    project_request: str = Field(..., min_length=1)

    @field_validator("project_request")
    @classmethod
    def require_non_whitespace(cls, value: str) -> str:
        """Reject whitespace-only requests while preserving the original string verbatim."""
        if not value.strip():
            raise ValueError("project_request must contain non-whitespace characters.")
        return value


class RequirementFinding(BaseModel):
    """Single extracted requirement finding with provenance quote."""

    requirement: str = Field(..., min_length=1)
    classification: RequirementClassification
    supporting_quote: str | None = None
    explanation: str = Field(..., min_length=1)


class GeminiAnalysisPayload(BaseModel):
    """Structured JSON schema expected from Gemini."""

    findings: list[RequirementFinding] = Field(..., min_length=1)


class AnalyzeResponse(BaseModel):
    """Validated analysis response preserving the original request."""

    project_request: str
    findings: list[RequirementFinding]


def validate_analysis_response(raw_text: str, original_request: str) -> AnalyzeResponse:
    """Parse Gemini JSON output, validate schema, and enforce exact-quote provenance."""
    try:
        payload = GeminiAnalysisPayload.model_validate_json(raw_text)
    except ValidationError as exc:
        raise AnalysisValidationError(f"Invalid Gemini analysis structure: {exc}") from exc

    for index, finding in enumerate(payload.findings):
        quote = finding.supporting_quote
        if finding.classification == "Missing":
            if quote is not None:
                raise AnalysisValidationError(
                    f"Finding {index} is Missing and must have supporting_quote=null."
                )
            continue

        if quote is None or not quote:
            raise AnalysisValidationError(
                f"Finding {index} ({finding.classification}) must include a non-empty supporting_quote."
            )
        if quote not in original_request:
            raise AnalysisValidationError(
                f"Finding {index} supporting_quote is not an exact substring of the original request: {quote!r}"
            )

    return AnalyzeResponse(
        project_request=original_request,
        findings=payload.findings,
    )


def analyze_project_request(project_request: str) -> AnalyzeResponse:
    """Analyze a project request with Gemini and validate all extracted findings."""
    prompt = (
        "Analyze the following project_request and extract Confirmed, Unclear, and Missing "
        "requirements.\n\n"
        f"project_request:\n{project_request}"
    )
    raw_text, _ = generate_structured_json(
        prompt=prompt,
        response_schema=GeminiAnalysisPayload,
        system_instruction=ANALYSIS_SYSTEM_INSTRUCTION,
    )
    return validate_analysis_response(raw_text=raw_text, original_request=project_request)
