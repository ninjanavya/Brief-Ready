import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import analysis  # noqa: E402
import clarifications  # noqa: E402
import deliverables  # noqa: E402
import main  # noqa: E402
from rate_limiter import ai_rate_limiter  # noqa: E402


class AnalysisFutureTentativeScopeTests(unittest.TestCase):
    """Regression tests keeping future-phase and tentative scope out of Confirmed."""

    GLOWNEST_FUTURE_REQUEST = (
        "In a future phase, we may add a loyalty program and personalized product recommendations."
    )

    def test_prompt_instructs_never_confirming_future_or_tentative_scope(self):
        prompt_text = analysis.ANALYSIS_SYSTEM_INSTRUCTION.lower()
        self.assertIn("future-phase", prompt_text)
        self.assertIn("tentative", prompt_text)
        self.assertIn("loyalty program", prompt_text)
        self.assertIn("personalized product recommendations", prompt_text)
        self.assertIn("never classify", prompt_text)

    def test_glownest_future_tentative_findings_downgraded_preserving_exact_quotes(self):
        mock_payload = json.dumps(
            {
                "findings": [
                    {
                        "requirement": "Loyalty program",
                        "classification": "Confirmed",
                        "supporting_quote": "loyalty program",
                        "explanation": "Requested loyalty feature.",
                    },
                    {
                        "requirement": "Personalized product recommendations",
                        "classification": "Confirmed",
                        "supporting_quote": "personalized product recommendations",
                        "explanation": "Requested product recommendation engine.",
                    },
                ]
            }
        )

        with patch.object(
            analysis,
            "generate_structured_json",
            return_value=(mock_payload, "gemini-2.5-flash"),
        ):
            res = analysis.analyze_project_request(self.GLOWNEST_FUTURE_REQUEST)

        self.assertEqual(res.project_request, self.GLOWNEST_FUTURE_REQUEST)
        self.assertEqual(len(res.findings), 2)
        for finding in res.findings:
            self.assertEqual(finding.classification, "Unclear")
            self.assertIn(finding.supporting_quote, self.GLOWNEST_FUTURE_REQUEST)
            self.assertIn("future or tentative scope", finding.explanation.lower())

        self.assertEqual(res.findings[0].supporting_quote, "loyalty program")
        self.assertEqual(
            res.findings[1].supporting_quote,
            "personalized product recommendations",
        )

        # Ensure /api/analyze response schema and FastAPI integration remain preserved.
        ai_rate_limiter.reset()
        self.addCleanup(ai_rate_limiter.reset)
        client = TestClient(main.app)
        with patch.object(
            analysis,
            "generate_structured_json",
            return_value=(mock_payload, "gemini-2.5-flash"),
        ):
            resp = client.post(
                "/api/analyze",
                json={"project_request": self.GLOWNEST_FUTURE_REQUEST},
            )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["project_request"], self.GLOWNEST_FUTURE_REQUEST)
        self.assertEqual(
            [item["classification"] for item in body["findings"]],
            ["Unclear", "Unclear"],
        )

        # Downstream clarifications ask about downgraded Unclear findings, and deliverables
        # cannot treat those future/tentative items as Confirmed deliverables.
        clarif_raw = json.dumps(
            {
                "questions": [
                    {
                        "question": "Should the loyalty program stay out of v1 or be added to current scope?",
                        "target_requirement": "Loyalty program",
                        "classification": "Unclear",
                        "priority": "High",
                        "reason": "Clarifies phase boundary.",
                    }
                ]
            }
        )
        clarif_res = clarifications.validate_clarifications_response(
            raw_text=clarif_raw,
            actionable_findings=res.findings,
        )
        self.assertEqual(len(clarif_res.questions), 1)
        self.assertEqual(clarif_res.questions[0].classification, "Unclear")

        deliv_raw = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Loyalty Program",
                        "description": "Build the loyalty program.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Loyalty program",
                    }
                ]
            }
        )
        deliv_res = deliverables.validate_deliverables_response(
            raw_text=deliv_raw,
            original_request=self.GLOWNEST_FUTURE_REQUEST,
            findings=res.findings,
        )
        self.assertEqual(deliv_res.deliverables[0].status, "Requires Confirmation")
        self.assertTrue(deliv_res.deliverables[0].requires_confirmation)

    def test_mixed_sentences_and_clauses_keep_current_phase_confirmed(self):
        mixed_requests = [
            (
                "Build a GlowNest e-commerce skincare store with Fly.io hosting. "
                "In a future phase, we may add a loyalty program and personalized product recommendations."
            ),
            (
                "Build a GlowNest e-commerce skincare store with Fly.io hosting, "
                "and in a future phase we may add a loyalty program and personalized product recommendations."
            ),
            (
                "Build a GlowNest e-commerce skincare store with Fly.io hosting and maybe add a loyalty program; "
                "later we might include personalized product recommendations."
            ),
            (
                "In a future phase, we may add a loyalty program and personalized product recommendations, "
                "while for launch we need a GlowNest e-commerce skincare store with Fly.io hosting."
            ),
        ]

        for request in mixed_requests:
            raw_payload = json.dumps(
                {
                    "findings": [
                        {
                            "requirement": "E-commerce skincare store",
                            "classification": "Confirmed",
                            "supporting_quote": "e-commerce skincare store",
                            "explanation": "Explicit current-phase storefront requirement.",
                        },
                        {
                            "requirement": "Fly.io hosting",
                            "classification": "Confirmed",
                            "supporting_quote": "Fly.io",
                            "explanation": "Explicit current-phase hosting platform.",
                        },
                        {
                            "requirement": "Loyalty program",
                            "classification": "Confirmed",
                            "supporting_quote": "loyalty program",
                            "explanation": "Mentioned as potential future feature.",
                        },
                        {
                            "requirement": "Personalized product recommendations",
                            "classification": "Confirmed",
                            "supporting_quote": "personalized product recommendations",
                            "explanation": "Mentioned as potential future feature.",
                        },
                    ]
                }
            )
            with self.subTest(request=request):
                res = analysis.validate_analysis_response(raw_payload, request)
                by_req = {f.requirement: f for f in res.findings}
                self.assertEqual(by_req["E-commerce skincare store"].classification, "Confirmed")
                self.assertEqual(by_req["Fly.io hosting"].classification, "Confirmed")
                self.assertEqual(by_req["Loyalty program"].classification, "Unclear")
                self.assertEqual(
                    by_req["Personalized product recommendations"].classification,
                    "Unclear",
                )

    def test_single_clause_dotted_domain_does_not_mask_trailing_tentative_feature(self):
        request = (
            "In a future phase, we may add Fly.io hosting and personalized product recommendations."
        )
        raw_payload = json.dumps(
            {
                "findings": [
                    {
                        "requirement": "Fly.io hosting",
                        "classification": "Confirmed",
                        "supporting_quote": "Fly.io",
                        "explanation": "Hosting platform.",
                    },
                    {
                        "requirement": "Personalized product recommendations",
                        "classification": "Confirmed",
                        "supporting_quote": "personalized product recommendations",
                        "explanation": "Product recommendations.",
                    },
                ]
            }
        )
        res = analysis.validate_analysis_response(raw_payload, request)
        self.assertEqual([f.classification for f in res.findings], ["Unclear", "Unclear"])

    def test_legitimate_confirmed_requirements_with_permissions_or_optional_fields_not_downgraded(self):
        request = (
            "Build a GlowNest skincare storefront where customers may upload review photos, "
            "checkout supports an optional promo code field, and users can add items to their wishlist. "
            "In a future phase, we may add a loyalty program."
        )
        raw_payload = json.dumps(
            {
                "findings": [
                    {
                        "requirement": "Skincare storefront",
                        "classification": "Confirmed",
                        "supporting_quote": "skincare storefront",
                        "explanation": "Core storefront requirement.",
                    },
                    {
                        "requirement": "Customer review photo uploads",
                        "classification": "Confirmed",
                        "supporting_quote": "upload review photos",
                        "explanation": "Permitted customer upload capability.",
                    },
                    {
                        "requirement": "Optional promo code checkout field",
                        "classification": "Confirmed",
                        "supporting_quote": "optional promo code field",
                        "explanation": "Explicit checkout form field.",
                    },
                    {
                        "requirement": "Customer wishlist feature",
                        "classification": "Confirmed",
                        "supporting_quote": "add items to their wishlist",
                        "explanation": "Explicit current storefront feature.",
                    },
                    {
                        "requirement": "Loyalty program",
                        "classification": "Confirmed",
                        "supporting_quote": "loyalty program",
                        "explanation": "Deferred feature.",
                    },
                ]
            }
        )

        res = analysis.validate_analysis_response(raw_payload, request)
        by_req = {f.requirement: f for f in res.findings}
        for current_req in (
            "Skincare storefront",
            "Customer review photo uploads",
            "Optional promo code checkout field",
            "Customer wishlist feature",
        ):
            self.assertEqual(by_req[current_req].classification, "Confirmed", current_req)

        self.assertEqual(by_req["Loyalty program"].classification, "Unclear")
        self.assertEqual(by_req["Loyalty program"].supporting_quote, "loyalty program")

    def test_long_explanation_respects_max_length_on_downgrade(self):
        request = self.GLOWNEST_FUTURE_REQUEST
        long_explanation = "x" * analysis.MAX_EXPLANATION_LENGTH
        raw_payload = json.dumps(
            {
                "findings": [
                    {
                        "requirement": "Loyalty program",
                        "classification": "Confirmed",
                        "supporting_quote": "loyalty program",
                        "explanation": long_explanation,
                    }
                ]
            }
        )
        res = analysis.validate_analysis_response(raw_payload, request)
        self.assertEqual(res.findings[0].classification, "Unclear")
        self.assertLessEqual(
            len(res.findings[0].explanation),
            analysis.MAX_EXPLANATION_LENGTH,
        )


if __name__ == "__main__":
    unittest.main()
