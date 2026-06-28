from __future__ import annotations

import argparse
import csv
import json
import re
from datetime import datetime
from pathlib import Path

from clickhouse_client import ClickHouseClient


DEFAULT_SOURCE_DIR = Path(r"c:\Users\canos\OneDrive\Desktop\Data ingestion\Cattlyst\R2 Bulls Demo")
DEFAULT_GENERATED_DIR = Path("mock_benchmark_data")

DEMO_SESSION_METADATA = {
    "r2-bull-2wire": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-bulls-backflat": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-bulls-chicory": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-bulls-fescues": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-bulls-hv-front": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-bulls-lost": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-p-side": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-pete-face": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-rock-garden": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-top-charolais": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
    "r2-vyrnes": {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island"},
}


def normalize_text(value: str) -> str | None:
    text = (value or "").strip()
    return text or None


def normalize_numeric(value: str) -> float | None:
    text = normalize_text(value)
    return float(text) if text is not None else None


def slugify(stem: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")


def titleize_session(stem: str) -> str:
    words = re.split(r"\s+", stem.strip())
    return " ".join(word.capitalize() for word in words if word)


def load_directory_metadata(source_dir: Path) -> dict[str, dict]:
    metadata_path = source_dir / "session_metadata.json"
    if not metadata_path.exists():
        return {}
    return json.loads(metadata_path.read_text(encoding="utf-8"))


def load_rows(source_dirs: list[Path]) -> list[dict]:
    rows: list[dict] = []

    for source_dir in source_dirs:
        directory_metadata = load_directory_metadata(source_dir)
        for csv_path in sorted(source_dir.glob("*.csv")):
            session_name = titleize_session(csv_path.stem)
            session_slug = slugify(csv_path.stem)
            metadata = (
                directory_metadata.get(csv_path.stem)
                or directory_metadata.get(session_slug)
                or DEMO_SESSION_METADATA.get(
                    session_slug,
                    {"farm_name": "Ywari Farms", "district": "Waikato Central", "region": "Waikato", "island": "North Island", "stock_class": "R2 Bulls"},
                )
            )

            with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
                reader = csv.DictReader(handle)
                for line_number, row in enumerate(reader, start=2):
                    event_date = normalize_text(row.get("Date", ""))
                    event_time = normalize_text(row.get("Time", ""))
                    session_at = None
                    if event_date and event_time:
                        session_at = datetime.fromisoformat(f"{event_date}T{event_time}")

                    eid = normalize_text(row.get("EID", ""))
                    normalized_eid = eid.replace(" ", "") if eid else None
                    vid = normalize_text(row.get("VID", ""))
                    nait = normalize_text(row.get("NAIT", ""))

                    rows.append(
                        {
                            "source_file": csv_path.name,
                            "session_name": session_name,
                            "session_slug": session_slug,
                            "farm_name": metadata["farm_name"],
                            "stock_class": metadata.get("stock_class", "R2 Bulls"),
                            "district": metadata["district"],
                            "region": metadata["region"],
                            "island": metadata["island"],
                            "line_number": line_number,
                            "vid": vid,
                            "eid": eid,
                            "normalized_eid": normalized_eid,
                            "nait": nait,
                            "event_date": event_date,
                            "event_time": event_time,
                            "session_at": session_at.strftime("%Y-%m-%d %H:%M:%S") if session_at else None,
                            "draft": normalize_text(row.get("Draft", "")),
                            "notes": normalize_text(row.get("Notes", "")),
                            "live_weight": normalize_numeric(row.get("Live Weight (kg)", "")),
                            "average_daily_gain": normalize_numeric(row.get("Average Daily Gain (kg/d)", "")),
                            "overall_daily_gain": normalize_numeric(row.get("Overall Daily Gain (kg/d)", "")),
                            "status": normalize_text(row.get("Status", "")),
                        }
                    )

    return rows


def create_schema(client: ClickHouseClient) -> None:
    schema_sql = Path("sql/schema.sql").read_text(encoding="utf-8")
    bootstrap_client = ClickHouseClient(base_url=client.base_url, database=None)
    statements = [part.strip() for part in schema_sql.split(";") if part.strip()]
    if statements:
        bootstrap_client.execute(statements[0])
    for statement in statements[1:]:
        client.execute(statement)


def reset_tables(client: ClickHouseClient) -> None:
    client.execute("DROP TABLE IF EXISTS raw_measurements")


def insert_rows(client: ClickHouseClient, rows: list[dict]) -> None:
    if not rows:
        return

    batch_size = 200
    prefix = """
    INSERT INTO raw_measurements
    (
      source_file,
      session_name,
      session_slug,
      farm_name,
      stock_class,
      district,
      region,
      island,
      line_number,
      vid,
      eid,
      normalized_eid,
      nait,
      event_date,
      event_time,
      session_at,
      draft,
      notes,
      live_weight,
      average_daily_gain,
      overall_daily_gain,
      status
    )
    FORMAT JSONEachRow
    """.strip()

    for start in range(0, len(rows), batch_size):
        batch = rows[start:start + batch_size]
        payload = prefix + "\n" + "\n".join(json.dumps(item) for item in batch)
        client.execute(payload)


def main() -> None:
    parser = argparse.ArgumentParser(description="Import demo cattle CSVs into ClickHouse.")
    parser.add_argument("--source-dir", action="append", type=Path, dest="source_dirs")
    parser.add_argument("--reset", action="store_true", help="Truncate the raw table before importing.")
    args = parser.parse_args()

    source_dirs = args.source_dirs or [DEFAULT_SOURCE_DIR]
    if DEFAULT_GENERATED_DIR.exists():
        source_dirs.append(DEFAULT_GENERATED_DIR)

    client = ClickHouseClient()
    if args.reset:
        reset_tables(client)
    create_schema(client)

    rows = load_rows(source_dirs)
    insert_rows(client, rows)
    joined_sources = ", ".join(str(path) for path in source_dirs)
    print(f"Imported {len(rows)} records from {joined_sources}")


if __name__ == "__main__":
    main()
