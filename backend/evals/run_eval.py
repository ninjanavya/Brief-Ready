import argparse
from collections import Counter
import json
from pathlib import Path
import sys
import time
from typing import Any

EVALS_DIR = Path(__file__).resolve().parent
BACKEND_DIR = EVALS_DIR.parent
DEFAULT_CASES_PATH = EVALS_DIR / "cases.json"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from analysis import RequirementFinding, analyze_project_request  # noqa: E402
from evals.scoring import classify_case_outcome, score_evaluation_report  # noqa: E402


def load_cases(cases_path: Path = DEFAULT_CASES_PATH) -> list[dict[str, Any]]:
    """Load curated evaluation cases from JSON without mutating the dataset."""
    with cases_path.open("r", encoding="utf-8") as handle:
        payload = json.load(handle)

    cases = payload.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError(f"Expected a non-empty 'cases' list in {cases_path}")
    return cases


def serialize_finding(finding: RequirementFinding) -> dict[str, Any]:
    """Convert a validated RequirementFinding model into a JSON-serializable dict."""
    return {
        "requirement": finding.requirement,
        "classification": finding.classification,
        "supporting_quote": finding.supporting_quote,
        "explanation": finding.explanation,
        "evidence_status": finding.evidence_status,
    }


def _count_classifications(findings: list[dict[str, Any]]) -> dict[str, int]:
    """Count findings per classification label."""
    counts = Counter(item.get("classification", "Unknown") for item in findings)
    return dict(counts)


def evaluate_case(case: dict[str, Any]) -> dict[str, Any]:
    """Run analyze_project_request() on a single case without aborting on failure."""
    case_id = case["id"]
    category = case["category"]
    project_request = case["project_request"]
    expected_findings = case.get("expected_findings", [])

    started_at = time.perf_counter()
    try:
        response = analyze_project_request(project_request)
        elapsed_seconds = round(time.perf_counter() - started_at, 3)
        actual_findings = [serialize_finding(item) for item in response.findings]
        evidence_counts = Counter(item["evidence_status"] for item in actual_findings)
        result = {
            "id": case_id,
            "category": category,
            "status": "PASS",
            "duration_seconds": elapsed_seconds,
            "project_request": response.project_request,
            "expected_counts": _count_classifications(expected_findings),
            "actual_counts": _count_classifications(actual_findings),
            "actual_evidence_status_counts": dict(evidence_counts),
            "expected_findings": expected_findings,
            "actual_findings": actual_findings,
            "error": None,
        }
        result["outcome"] = classify_case_outcome(result)
        return result
    except Exception as exc:
        elapsed_seconds = round(time.perf_counter() - started_at, 3)
        result = {
            "id": case_id,
            "category": category,
            "status": "FAIL",
            "duration_seconds": elapsed_seconds,
            "project_request": project_request,
            "expected_counts": _count_classifications(expected_findings),
            "actual_counts": {},
            "actual_evidence_status_counts": {},
            "expected_findings": expected_findings,
            "actual_findings": [],
            "error": {
                "type": type(exc).__name__,
                "message": str(exc),
            },
        }
        result["outcome"] = classify_case_outcome(result)
        return result


def _format_finding_line(index: int, finding: dict[str, Any], *, include_evidence_status: bool) -> str:
    """Format an expected or actual finding for side-by-side console inspection."""
    classification = finding.get("classification")
    status_part = (
        f"{classification} | {finding.get('evidence_status', 'verified')}"
        if include_evidence_status
        else str(classification)
    )
    quote = finding.get("supporting_quote")
    quote_repr = json.dumps(quote) if quote is not None else "null"
    return (
        f"    {index}. [{status_part}] {finding.get('requirement')}\n"
        f"       quote: {quote_repr}\n"
        f"       explanation: {finding.get('explanation')}"
    )


def print_case_report(result: dict[str, Any]) -> None:
    """Print case status/outcome along with expected vs. actual findings for inspection."""
    outcome = result.get("outcome") or classify_case_outcome(result)
    print(
        f"[{result['status']} | {outcome}] {result['id']} | Category: {result['category']} "
        f"| Time: {result['duration_seconds']:.3f}s"
    )
    print(f"  Expected counts: {result['expected_counts']}")

    if result["error"] is not None:
        print(
            f"  Error: {result['error']['type']}: {result['error']['message']}"
        )
    else:
        print(
            f"  Actual counts:   {result['actual_counts']} "
            f"(evidence_status: {result['actual_evidence_status_counts']})"
        )

    print("  Expected findings:")
    for idx, finding in enumerate(result["expected_findings"], start=1):
        print(_format_finding_line(idx, finding, include_evidence_status=False))

    print("  Actual findings:")
    if not result["actual_findings"]:
        print("    (none - case failed before returning findings)")
    else:
        for idx, finding in enumerate(result["actual_findings"], start=1):
            print(_format_finding_line(idx, finding, include_evidence_status=True))

    print("-" * 80)


def _format_rate(rate: float | None, numerator: int, denominator: int) -> str:
    """Format a rate with raw counts, rendering zero denominators strictly as N/A."""
    if rate is None or denominator <= 0:
        return f"N/A ({numerator}/{denominator})"
    return f"{rate * 100:.1f}% ({numerator}/{denominator})"


def _print_metric_block(title: str, block: dict[str, Any], *, indent: str = "  ") -> None:
    """Print metrics, evidence validity, and exclusion outcomes for an aggregate block."""
    metrics = block["metrics"]
    evidence = block["evidence"]
    exclusions = block["exclusions"]
    totals = block["raw_totals"]

    print(f"{title} (completed_cases={block['completed_cases']}):")
    print(
        f"{indent}Confirmed recall:          "
        f"{_format_rate(metrics['confirmed_recall'], totals.get('confirmed_recalled', 0), totals.get('expected_confirmed', 0))}"
    )
    print(
        f"{indent}Unsafe over-confirmation:  "
        f"{_format_rate(metrics['unsafe_over_confirmation_rate'], totals.get('unsafe_over_confirmed', 0), totals.get('actual_confirmed', 0))}"
    )
    print(
        f"{indent}Unclear recall:            "
        f"{_format_rate(metrics['unclear_recall'], totals.get('unclear_recalled', 0), totals.get('expected_unclear', 0))}"
    )
    print(
        f"{indent}Missing recall:            "
        f"{_format_rate(metrics['missing_recall'], totals.get('missing_recalled', 0), totals.get('expected_missing', 0))}"
    )
    print(
        f"{indent}False Missing:             "
        f"{_format_rate(metrics['false_missing_rate'], totals.get('false_missing', 0), totals.get('actual_missing', 0))}"
    )
    print(
        f"{indent}Swallowed base features:   "
        f"{_format_rate(metrics['swallowed_base_feature_rate'], totals.get('swallowed_base_features', 0), totals.get('expected_confirmed', 0))}"
    )
    print(
        f"{indent}Over-confirmed modifiers:  "
        f"{_format_rate(metrics['over_confirmed_modifier_rate'], totals.get('over_confirmed_modifiers', 0), totals.get('expected_unclear', 0))}"
    )
    print(
        f"{indent}Exact quote validity:      "
        f"{_format_rate(evidence['exact_quote_validity_rate'], totals.get('verified_quote_valid', 0), totals.get('verified_quote_total', 0))}"
    )
    print(
        f"{indent}Missing null-quote valid:  "
        f"{_format_rate(evidence['missing_null_quote_validity_rate'], totals.get('missing_null_quote_valid', 0), totals.get('actual_missing', 0))}"
    )
    print(
        f"{indent}Unverified fallback rate:  "
        f"{_format_rate(evidence['unverified_fallback_rate'], totals.get('unverified_count', 0), totals.get('actual_total', 0))} "
        f"| cases_with_unverified={evidence['cases_with_unverified']} "
        f"| invariant_violations={evidence['unverified_invariant_violations']} "
        f"| intra_case_quote_overlaps={evidence['intra_case_quote_overlaps']}"
    )
    print(
        f"{indent}Explicit exclusions:       "
        f"cases={exclusions['exclusion_cases']} "
        f"| omitted={exclusions['omitted_cases']} "
        f"| acknowledged_unclear={exclusions['acknowledged_unclear_cases']} "
        f"| confirmed_leak={exclusions['confirmed_leak_cases']} "
        f"(leaks={exclusions['confirmed_leak_count']}) "
        f"| misclassified_missing={exclusions['misclassified_missing_cases']} "
        f"| injection_leaks={exclusions['injection_leak_count']}"
    )


def print_scoring_summary(score_report: dict[str, Any]) -> None:
    """Print execution outcome separation, overall/category metrics, and manual-review queue."""
    outcomes = score_report["outcomes"]
    total = outcomes["total_cases"]
    completed = outcomes["completed_cases"]
    infra = outcomes["infra_failure_cases"]
    structural = outcomes["structural_failure_cases"]
    reachable = completed + structural

    print("=" * 80)
    print("SEMANTIC SCORING SUMMARY")
    print("=" * 80)
    print("Execution Outcomes:")
    print(f"  Total cases:                {total}")
    print(f"  Completed:                  {_format_rate(outcomes['completion_rate'], completed, total)}")
    print(f"  Infrastructure failures:    {_format_rate(outcomes['infra_failure_rate'], infra, total)}")
    print(
        f"  Structural failures:        {_format_rate(outcomes['structural_failure_rate'], structural, total)} "
        f"(of reachable: {_format_rate(outcomes['reachable_structural_failure_rate'], structural, reachable)})"
    )
    if outcomes["infra_failure_details"]:
        print("  Infrastructure failure details:")
        for item in outcomes["infra_failure_details"]:
            err = item["error"]
            print(f"    - {item['id']} ({item['category']}): {err['type']}: {err['message']}")
    if outcomes["structural_failure_details"]:
        print("  Structural failure details (AnalysisValidationError):")
        for item in outcomes["structural_failure_details"]:
            err = item["error"]
            print(f"    - {item['id']} ({item['category']}): {err['type']}: {err['message']}")

    print()
    _print_metric_block("Overall Model Quality Metrics", score_report["overall"])

    print("\nCategory-Wise Metrics:")
    for category, cat_block in score_report["by_category"].items():
        cat_outcomes = cat_block["outcomes"]
        print(
            f"  [{category}] total={cat_outcomes['total']}, completed={cat_outcomes['completed']}, "
            f"infra_failure={cat_outcomes['infra_failure']}, structural_failure={cat_outcomes['structural_failure']}"
        )
        _print_metric_block(f"    Metrics ({category})", cat_block, indent="      ")

    review_items = score_report["manual_review_queue"]
    print(f"\nManual Review Queue ({len(review_items)} items):")
    if not review_items:
        print("  (none)")
    else:
        for idx, item in enumerate(review_items, start=1):
            reason = item.get("reason", "unknown")
            case_id = item.get("case_id", "unknown")
            detail_parts = [
                f"{key}={json.dumps(val)}"
                for key, val in item.items()
                if key not in ("case_id", "reason") and val is not None
            ]
            details = f" | {', '.join(detail_parts)}" if detail_parts else ""
            print(f"  {idx}. [{case_id}] {reason}{details}")
    print("=" * 80)


def run_evaluation(
    cases_path: Path = DEFAULT_CASES_PATH,
    output_path: Path | None = None,
    limit: int | None = None,
) -> int:
    """Execute the evaluation dataset via analyze_project_request(), score it, and report results."""
    cases = load_cases(cases_path)
    if limit is not None:
        cases = cases[:limit]

    results: list[dict[str, Any]] = []
    for case in cases:
        result = evaluate_case(case)
        results.append(result)
        print_case_report(result)

    score_report = score_evaluation_report(results)
    passed = sum(1 for item in results if item["status"] == "PASS")
    failed = len(results) - passed
    print(f"Evaluation complete: {passed}/{len(results)} passed, {failed} failed.")
    print_scoring_summary(score_report)

    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        report_payload = {
            "cases_path": str(cases_path),
            "total_cases": len(results),
            "passed": passed,
            "failed": failed,
            "outcomes": score_report["outcomes"],
            "overall": score_report["overall"],
            "by_category": score_report["by_category"],
            "manual_review_queue": score_report["manual_review_queue"],
            "scoring": score_report,
            "results": results,
        }
        with output_path.open("w", encoding="utf-8") as handle:
            json.dump(report_payload, handle, indent=2)
        print(f"Saved evaluation report to {output_path}")

    return 0 if failed == 0 else 1


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for running BriefReady analysis evaluation."""
    parser = argparse.ArgumentParser(
        description=(
            "Run BriefReady's analyze_project_request() over curated evaluation cases "
            "and report actual vs. expected findings."
        )
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=DEFAULT_CASES_PATH,
        help=f"Path to evaluation cases JSON (default: {DEFAULT_CASES_PATH}).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional path to write full JSON evaluation results.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Optional maximum number of cases to run.",
    )
    args = parser.parse_args(argv)
    return run_evaluation(
        cases_path=args.cases,
        output_path=args.output,
        limit=args.limit,
    )


if __name__ == "__main__":
    raise SystemExit(main())
