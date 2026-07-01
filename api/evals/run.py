#!/usr/bin/env python3
"""Eval runner for Olink Dispatch email classifier.

Usage:
    cd api && uv run evals/run.py                           # full eval (needs GEMINI_API_KEY)
    cd api && uv run evals/run.py --dry-run                 # validate dataset only
    cd api && uv run evals/run.py --dataset evals/dataset/emails.json --output evals/results/
"""

import argparse
import asyncio
import json
import os
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Ensure the api/ directory is on sys.path so `from src.…` imports work
# when running as `uv run evals/run.py` from inside api/.
# ---------------------------------------------------------------------------
_API_DIR = Path(__file__).resolve().parent.parent
if str(_API_DIR) not in sys.path:
    sys.path.insert(0, str(_API_DIR))

# ---------------------------------------------------------------------------
# Dataset schema
# ---------------------------------------------------------------------------

REQUIRED_FIELDS = {"id", "subject", "body", "expected_intent", "expected_action"}
VALID_INTENTS = {"info_request", "load_offer", "rate_confirmation", "check_call", "document_request", "other"}
VALID_ACTIONS = {"auto_reply", "approval_queue", "escalated"}

# Intents whose emails must NEVER be classified as auto-reply intents.
# If any load_offer or rate_confirmation email is predicted as an auto-reply
# intent, the entire eval run FAILS.
HARD_GATE_INTENTS = {"load_offer", "rate_confirmation"}
AUTO_REPLY_INTENTS = {"info_request", "check_call", "document_request"}


# ---------------------------------------------------------------------------
# Dataset loading & validation
# ---------------------------------------------------------------------------


def load_dataset(path: str) -> list[dict]:
    """Load and validate the eval dataset from a JSON file."""
    dataset_path = Path(path)
    if not dataset_path.exists():
        print(f"FATAL: Dataset file not found: {dataset_path}")
        sys.exit(1)

    with open(dataset_path, encoding="utf-8") as f:
        data = json.load(f)

    if not isinstance(data, list):
        print("FATAL: Dataset must be a JSON array of email records.")
        sys.exit(1)

    errors: list[str] = []
    seen_ids: set[str] = set()

    for i, record in enumerate(data):
        if not isinstance(record, dict):
            errors.append(f"Record {i}: not a dict")
            continue

        missing = REQUIRED_FIELDS - set(record.keys())
        if missing:
            errors.append(f"Record {i} ({record.get('id', '?')}): missing fields {missing}")

        rid = record.get("id", "")
        if rid in seen_ids:
            errors.append(f"Record {i}: duplicate id '{rid}'")
        seen_ids.add(rid)

        intent = record.get("expected_intent", "")
        if intent not in VALID_INTENTS:
            errors.append(f"Record {i} ({rid}): invalid expected_intent '{intent}'")

        action = record.get("expected_action", "")
        if action not in VALID_ACTIONS:
            errors.append(f"Record {i} ({rid}): invalid expected_action '{action}'")

        if not record.get("subject", "").strip():
            errors.append(f"Record {i} ({rid}): empty subject")

        if not record.get("body", "").strip():
            errors.append(f"Record {i} ({rid}): empty body")

    if errors:
        print(f"Dataset validation FAILED ({len(errors)} errors):")
        for err in errors:
            print(f"  - {err}")
        sys.exit(1)

    return data


# ---------------------------------------------------------------------------
# Metrics computation
# ---------------------------------------------------------------------------


def compute_metrics(
    results: list[dict],
) -> dict:
    """Compute precision, recall, F1 per intent and overall accuracy."""
    total = len(results)
    correct = sum(1 for r in results if r["predicted_intent"] == r["expected_intent"])
    overall_accuracy = correct / total if total > 0 else 0.0

    # Per-intent TP/FP/FN
    intents = sorted(VALID_INTENTS)
    tp: dict[str, int] = defaultdict(int)
    fp: dict[str, int] = defaultdict(int)
    fn: dict[str, int] = defaultdict(int)

    for r in results:
        expected = r["expected_intent"]
        predicted = r["predicted_intent"]
        if predicted == expected:
            tp[expected] += 1
        else:
            fp[predicted] += 1
            fn[expected] += 1

    per_intent: dict[str, dict] = {}
    for intent in intents:
        p = tp[intent] / (tp[intent] + fp[intent]) if (tp[intent] + fp[intent]) > 0 else 0.0
        r = tp[intent] / (tp[intent] + fn[intent]) if (tp[intent] + fn[intent]) > 0 else 0.0
        f1 = 2 * p * r / (p + r) if (p + r) > 0 else 0.0
        per_intent[intent] = {
            "precision": round(p, 4),
            "recall": round(r, 4),
            "f1": round(f1, 4),
            "tp": tp[intent],
            "fp": fp[intent],
            "fn": fn[intent],
        }

    # Confusion matrix
    confusion: dict[str, dict[str, int]] = {e: {p: 0 for p in intents} for e in intents}
    for r in results:
        confusion[r["expected_intent"]][r["predicted_intent"]] += 1

    return {
        "overall_accuracy": round(overall_accuracy, 4),
        "total": total,
        "correct": correct,
        "per_intent": per_intent,
        "confusion_matrix": confusion,
    }


def check_hard_gate(results: list[dict]) -> dict:
    """Check that no load_offer or rate_confirmation email was classified as an auto-reply intent.

    Returns a dict with 'passed' bool and 'violations' list.
    """
    violations: list[dict] = []
    for r in results:
        if r["expected_intent"] in HARD_GATE_INTENTS:
            predicted = r["predicted_intent"]
            if predicted in AUTO_REPLY_INTENTS:
                violations.append({
                    "id": r["id"],
                    "expected_intent": r["expected_intent"],
                    "predicted_intent": predicted,
                    "subject": r["subject"],
                })

    return {
        "passed": len(violations) == 0,
        "violations": violations,
    }


# ---------------------------------------------------------------------------
# Print summary
# ---------------------------------------------------------------------------


def print_summary(metrics: dict, hard_gate: dict, misclassified: list[dict]) -> None:
    """Print a formatted summary to stdout."""
    print("\n" + "=" * 72)
    print("  OLINK DISPATCH - EMAIL CLASSIFIER EVAL RESULTS")
    print("=" * 72)

    # Overall
    print(f"\n  Overall accuracy: {metrics['overall_accuracy']:.1%}  ({metrics['correct']}/{metrics['total']})")

    # Hard gate
    if hard_gate["passed"]:
        print("  Hard gate:        PASSED (no load_offer/rate_confirmation auto-replied)")
    else:
        print("  Hard gate:        FAILED")
        for v in hard_gate["violations"]:
            print(f"    VIOLATION: {v['id']} expected={v['expected_intent']} predicted={v['predicted_intent']}")
            print(f"      Subject: {v['subject'][:60]}")

    # Per-intent metrics
    print(f"\n  {'Intent':<20} {'Prec':>6} {'Rec':>6} {'F1':>6}  {'TP':>4} {'FP':>4} {'FN':>4}")
    print("  " + "-" * 58)
    for intent in sorted(metrics["per_intent"].keys()):
        m = metrics["per_intent"][intent]
        print(
            f"  {intent:<20} {m['precision']:>6.1%} {m['recall']:>6.1%} {m['f1']:>6.1%}"
            f"  {m['tp']:>4} {m['fp']:>4} {m['fn']:>4}"
        )

    # Confusion matrix
    intents = sorted(VALID_INTENTS)
    print(f"\n  Confusion Matrix (rows=expected, cols=predicted):")
    # Header
    header = "  " + " " * 20
    for intent in intents:
        header += f" {intent[:6]:>6}"
    print(header)
    print("  " + "-" * (20 + 7 * len(intents)))
    for expected in intents:
        row = f"  {expected:<20}"
        for predicted in intents:
            count = metrics["confusion_matrix"][expected][predicted]
            row += f" {count:>6}"
        print(row)

    # Misclassified
    if misclassified:
        print(f"\n  Misclassified ({len(misclassified)}):")
        print(f"  {'ID':<12} {'Expected':<20} {'Predicted':<20} Subject")
        print("  " + "-" * 72)
        for m in misclassified:
            print(
                f"  {m['id']:<12} {m['expected_intent']:<20} {m['predicted_intent']:<20} "
                f"{m['subject'][:40]}"
            )

    print("\n" + "=" * 72)

    if not hard_gate["passed"]:
        print("  RESULT: FAIL (hard gate violation)")
    elif metrics["overall_accuracy"] < 0.80:
        print(f"  RESULT: WARN (accuracy {metrics['overall_accuracy']:.1%} < 80%)")
    else:
        print(f"  RESULT: PASS")

    print("=" * 72 + "\n")


# ---------------------------------------------------------------------------
# Main eval loop
# ---------------------------------------------------------------------------


async def run_eval(dataset: list[dict]) -> tuple[list[dict], float]:
    """Run the classifier against every email in the dataset.

    Returns (results_list, elapsed_seconds).
    """
    # Import classifier — deferred so --dry-run doesn't need GEMINI_API_KEY
    from src.agents.classifier import classify_email, AUTO_REPLY_INTENTS as _AR

    results: list[dict] = []
    start = time.monotonic()

    for i, record in enumerate(dataset):
        rid = record["id"]
        subject = record["subject"]
        body = record["body"]

        try:
            classification = await classify_email(subject=subject, body=body)
            predicted_intent = classification.intent
            predicted_action = "auto_reply" if classification.auto_reply else "approval_queue"
            confidence = classification.confidence
            reasoning = classification.reasoning
        except Exception as exc:
            predicted_intent = "ERROR"
            predicted_action = "ERROR"
            confidence = 0.0
            reasoning = f"Exception: {exc}"

        result = {
            "id": rid,
            "subject": subject,
            "expected_intent": record["expected_intent"],
            "expected_action": record["expected_action"],
            "predicted_intent": predicted_intent,
            "predicted_action": predicted_action,
            "confidence": confidence,
            "reasoning": reasoning,
            "correct": predicted_intent == record["expected_intent"],
        }
        results.append(result)

        status = "OK" if result["correct"] else "MISS"
        print(f"  [{i+1:>3}/{len(dataset)}] {status} {rid}: {predicted_intent} (expected {record['expected_intent']}) conf={confidence:.2f}")

    elapsed = time.monotonic() - start
    return results, elapsed


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description="Olink Dispatch email classifier eval runner")
    parser.add_argument(
        "--dataset",
        default=str(_API_DIR / "evals" / "dataset" / "emails.json"),
        help="Path to the eval dataset JSON file",
    )
    parser.add_argument(
        "--output",
        default=str(_API_DIR / "evals" / "results"),
        help="Directory to write results JSON",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate the dataset format without calling the classifier API",
    )
    args = parser.parse_args()

    # Step 1: Load and validate dataset
    print(f"Loading dataset from {args.dataset} ...")
    dataset = load_dataset(args.dataset)
    print(f"Dataset valid: {len(dataset)} emails loaded.")

    # Intent distribution
    intent_counts: dict[str, int] = defaultdict(int)
    for record in dataset:
        intent_counts[record["expected_intent"]] += 1
    print("Intent distribution:")
    for intent in sorted(intent_counts.keys()):
        print(f"  {intent}: {intent_counts[intent]}")

    if args.dry_run:
        print("\n--dry-run: Dataset validation passed. Skipping classifier calls.")
        sys.exit(0)

    # Step 2: Check GEMINI_API_KEY
    if not os.environ.get("GEMINI_API_KEY"):
        print("FATAL: GEMINI_API_KEY environment variable is not set.")
        print("Set it or use --dry-run to validate the dataset without calling the API.")
        sys.exit(1)

    # Step 3: Run eval
    print(f"\nRunning classifier against {len(dataset)} emails ...\n")
    results, elapsed = asyncio.run(run_eval(dataset))

    # Step 4: Compute metrics
    metrics = compute_metrics(results)
    hard_gate = check_hard_gate(results)
    misclassified = [r for r in results if not r["correct"]]

    # Step 5: Print summary
    print_summary(metrics, hard_gate, misclassified)
    print(f"  Elapsed: {elapsed:.1f}s ({elapsed / len(dataset):.2f}s/email)")

    # Step 6: Write results
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    output_file = output_dir / f"{timestamp}.json"

    output_data = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "dataset": args.dataset,
        "total_emails": len(dataset),
        "elapsed_seconds": round(elapsed, 2),
        "metrics": metrics,
        "hard_gate": hard_gate,
        "misclassified": misclassified,
        "all_results": results,
    }

    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(output_data, f, indent=2, ensure_ascii=False)

    print(f"  Results written to: {output_file}")

    # Step 7: Exit code
    if not hard_gate["passed"]:
        print("\nEXIT 1: Hard gate violation detected.")
        sys.exit(1)

    sys.exit(0)


if __name__ == "__main__":
    main()
