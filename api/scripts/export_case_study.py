#!/usr/bin/env python3
"""Export case study CSV for any carrier and date range.

Usage:
    uv run scripts/export_case_study.py --carrier-id <uuid> --start 2026-06-01 --end 2026-06-30 --output case_study.csv

Connects to the database using DATABASE_URL from the environment (or .env file).
Queries tenant_metrics_daily for the carrier and date range, exports CSV, and
prints summary stats to stdout.
"""

import argparse
import csv
import os
import sys
from datetime import date
from decimal import Decimal

# Load .env if present (for local dev)
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

import psycopg2  # type: ignore[import-untyped]


def main() -> None:
    parser = argparse.ArgumentParser(description="Export case study CSV from tenant_metrics_daily")
    parser.add_argument("--carrier-id", required=True, help="Carrier UUID")
    parser.add_argument("--start", required=True, help="Start date (YYYY-MM-DD)")
    parser.add_argument("--end", required=True, help="End date (YYYY-MM-DD)")
    parser.add_argument("--output", default="case_study.csv", help="Output CSV file path")
    args = parser.parse_args()

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        print("ERROR: DATABASE_URL environment variable is not set.", file=sys.stderr)
        sys.exit(1)

    # Ensure we use psycopg2-compatible URL (no asyncpg)
    database_url = database_url.replace("postgresql+asyncpg://", "postgresql://", 1)

    try:
        start_date = date.fromisoformat(args.start)
        end_date = date.fromisoformat(args.end)
    except ValueError as e:
        print(f"ERROR: Invalid date format: {e}", file=sys.stderr)
        sys.exit(1)

    if start_date > end_date:
        print("ERROR: start date must be <= end date.", file=sys.stderr)
        sys.exit(1)

    conn = psycopg2.connect(database_url)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT
                date,
                emails_processed,
                emails_auto_replied,
                emails_drafted,
                emails_escalated,
                CASE WHEN emails_processed > 0
                     THEN ROUND(emails_auto_replied::numeric / emails_processed, 3)
                     ELSE 0 END AS approval_rate,
                median_reply_latency_ms,
                total_llm_cost_usd,
                total_sms_cost_usd,
                ROUND((total_llm_cost_usd + total_sms_cost_usd)::numeric, 4) AS total_cogs,
                loads_booked,
                drafts_approved,
                drafts_edited,
                drafts_rejected
            FROM tenant_metrics_daily
            WHERE carrier_id = %s
              AND date >= %s
              AND date <= %s
            ORDER BY date
            """,
            (args.carrier_id, start_date, end_date),
        )
        rows = cur.fetchall()
        columns = [
            "date",
            "emails_processed",
            "auto_replied",
            "drafted",
            "escalated",
            "approval_rate",
            "median_latency_ms",
            "llm_cost",
            "sms_cost",
            "total_cogs",
            "loads_booked",
            "drafts_approved",
            "drafts_edited",
            "drafts_rejected",
        ]

        # Write CSV
        with open(args.output, "w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(columns)
            for row in rows:
                writer.writerow([
                    v.isoformat() if isinstance(v, date) else (
                        float(v) if isinstance(v, Decimal) else v
                    )
                    for v in row
                ])

        print(f"Exported {len(rows)} days to {args.output}")
        print()

        # Summary stats
        if rows:
            total_processed = sum(r[1] for r in rows)
            total_auto = sum(r[2] for r in rows)
            total_drafted = sum(r[3] for r in rows)
            total_escalated = sum(r[4] for r in rows)
            total_llm = sum(float(r[7] or 0) for r in rows)
            total_sms = sum(float(r[8] or 0) for r in rows)
            total_loads = sum(r[10] for r in rows)
            total_approved = sum(r[11] for r in rows)
            total_edited = sum(r[12] for r in rows)
            total_rejected = sum(r[13] for r in rows)

            latencies = [r[6] for r in rows if r[6] is not None]
            avg_latency = sum(latencies) / len(latencies) if latencies else 0

            print("=== SUMMARY ===")
            print(f"Period:              {start_date} to {end_date} ({len(rows)} days)")
            print(f"Emails processed:    {total_processed}")
            print(f"  Auto-replied:      {total_auto}")
            print(f"  Drafted:           {total_drafted}")
            print(f"  Escalated:         {total_escalated}")
            if total_processed > 0:
                print(f"  Auto-reply rate:   {total_auto / total_processed:.1%}")
            print(f"Avg latency (ms):    {avg_latency:.0f}")
            print(f"Drafts approved:     {total_approved}")
            print(f"Drafts edited:       {total_edited}")
            print(f"Drafts rejected:     {total_rejected}")
            print(f"Loads booked:        {total_loads}")
            print(f"LLM cost:            ${total_llm:.4f}")
            print(f"SMS cost:            ${total_sms:.4f}")
            print(f"Total COGS:          ${total_llm + total_sms:.4f}")
            if total_processed > 0:
                print(f"Cost per email:      ${(total_llm + total_sms) / total_processed:.4f}")
        else:
            print("No metrics data found for the given carrier and date range.")

    finally:
        conn.close()


if __name__ == "__main__":
    main()
