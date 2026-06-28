from __future__ import annotations

import csv
import json
import random
from datetime import datetime, timedelta
from pathlib import Path


SOURCE_DIR = Path(r"c:\Users\canos\OneDrive\Desktop\Data ingestion\Cattlyst\R2 Bulls Demo")
OUTPUT_DIR = Path("mock_benchmark_data")
DISTRICT_TILES_PATH = Path("district-tiles.json")
REGION_GROUPS_PATH = Path("region-groups.json")
FILES_PER_DISTRICT = 100
FUTURE_WEEKS = 3
FILES_PER_DISTRICT_PER_FUTURE_WEEK = 30
SEED = 20260615

CSV_HEADERS = [
    "VID",
    "EID",
    "NAIT",
    "Date",
    "Time",
    "Draft",
    "Notes",
    "Live Weight (kg)",
    "Average Daily Gain (kg/d)",
    "Overall Daily Gain (kg/d)",
    "Status",
]

SOUTH_ISLAND_REGIONS = {
    "Tasman",
    "Nelson",
    "Nelson/Tasman",
    "Marlborough",
    "West Coast",
    "Canterbury",
    "Otago",
    "Southland",
}

REGION_ADG_MULTIPLIERS = {
    "Northland/Auckland": 0.98,
    "Waikato": 1.03,
    "Bay of Plenty": 1.01,
    "Gisborne": 0.96,
    "Hawke's Bay": 1.04,
    "Taranaki": 0.99,
    "Manawatu-Whanganui": 1.02,
    "Wellington": 0.97,
    "Nelson/Tasman": 1.01,
    "Marlborough": 0.99,
    "West Coast": 0.95,
    "Canterbury": 1.05,
    "Otago": 1.00,
    "Southland": 1.02,
    "Chatham Islands": 0.94,
}

REGION_WEIGHT_MULTIPLIERS = {
    "Northland/Auckland": 0.99,
    "Waikato": 1.02,
    "Bay of Plenty": 1.01,
    "Gisborne": 0.97,
    "Hawke's Bay": 1.03,
    "Taranaki": 1.00,
    "Manawatu-Whanganui": 1.01,
    "Wellington": 0.98,
    "Nelson/Tasman": 1.00,
    "Marlborough": 0.99,
    "West Coast": 0.96,
    "Canterbury": 1.04,
    "Otago": 1.00,
    "Southland": 1.01,
    "Chatham Islands": 0.95,
}

REGION_WEEKLY_ADG_TREND = {
    "Northland/Auckland": 0.018,
    "Waikato": 0.030,
    "Bay of Plenty": 0.024,
    "Gisborne": 0.016,
    "Hawke's Bay": 0.032,
    "Taranaki": 0.022,
    "Manawatu-Whanganui": 0.026,
    "Wellington": 0.017,
    "Nelson/Tasman": 0.021,
    "Marlborough": 0.019,
    "West Coast": 0.014,
    "Canterbury": 0.034,
    "Otago": 0.020,
    "Southland": 0.025,
    "Chatham Islands": 0.012,
}

REGION_WEEKLY_WEIGHT_TREND = {
    "Northland/Auckland": 0.010,
    "Waikato": 0.015,
    "Bay of Plenty": 0.013,
    "Gisborne": 0.009,
    "Hawke's Bay": 0.016,
    "Taranaki": 0.011,
    "Manawatu-Whanganui": 0.012,
    "Wellington": 0.008,
    "Nelson/Tasman": 0.010,
    "Marlborough": 0.009,
    "West Coast": 0.007,
    "Canterbury": 0.017,
    "Otago": 0.010,
    "Southland": 0.012,
    "Chatham Islands": 0.006,
}

FARM_PREFIXES = [
    "River", "Hill", "Oak", "Silver", "Kauri", "Pine", "Clover", "North", "South", "Eastern", "Golden",
]
FARM_SUFFIXES = [
    "Pastoral", "Livestock", "Farms", "Station", "Grazing", "Holdings", "Ranch", "Downs",
]


def slugify(value: str) -> str:
    return "".join(ch.lower() if ch.isalnum() else "-" for ch in value).strip("-")


def load_templates() -> list[dict]:
    templates: list[dict] = []
    for csv_path in sorted(SOURCE_DIR.glob("*.csv")):
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            rows = list(reader)
        if not rows:
            continue
        session_dates = [row["Date"] for row in rows if row.get("Date")]
        weight_values = [float(row["Live Weight (kg)"]) for row in rows if row.get("Live Weight (kg)")]
        adg_values = [float(row["Average Daily Gain (kg/d)"]) for row in rows if row.get("Average Daily Gain (kg/d)")]
        overall_values = [float(row["Overall Daily Gain (kg/d)"]) for row in rows if row.get("Overall Daily Gain (kg/d)")]
        templates.append(
            {
                "stem": csv_path.stem,
                "rows": rows,
                "date": session_dates[0],
                "row_count": len(rows),
                "avg_weight": sum(weight_values) / len(weight_values),
                "avg_adg": sum(adg_values) / len(adg_values) if adg_values else 0.75,
                "avg_overall": sum(overall_values) / len(overall_values) if overall_values else 0.75,
            }
        )
    return templates


def load_geographies() -> list[dict]:
    district_payload = json.loads(DISTRICT_TILES_PATH.read_text(encoding="utf-8"))
    region_payload = json.loads(REGION_GROUPS_PATH.read_text(encoding="utf-8"))

    by_district: dict[str, dict] = {}
    for tile in district_payload["tiles"]:
        district = (tile.get("group_name") or tile.get("district_name") or "").strip()
        region = (region_payload["assignments"].get(tile["tile_id"], "") or "").strip()
        if not district or not region:
            continue
        if district not in by_district:
            by_district[district] = {
                "district": district,
                "region": region,
                "island": "South Island" if region in SOUTH_ISLAND_REGIONS else "North Island",
            }

    return sorted(by_district.values(), key=lambda item: (item["region"], item["district"]))


def weighted_multiplier() -> float:
    if random.random() < 0.78:
        return 1 + random.uniform(-0.10, 0.10)
    edge = random.uniform(0.10, 0.15)
    return 1 + edge if random.random() < 0.5 else 1 - edge


def perturb(value: float, session_multiplier: float, row_variation: float, minimum: float) -> float:
    adjusted = value * session_multiplier * (1 + random.uniform(-row_variation, row_variation))
    return round(max(minimum, adjusted), 2)


def district_variation(district: str) -> float:
    total = sum(ord(char) for char in district)
    return ((total % 9) - 4) / 100


def make_farm_name(district: str, file_index: int) -> str:
    prefix = FARM_PREFIXES[file_index % len(FARM_PREFIXES)]
    suffix = FARM_SUFFIXES[(file_index * 3) % len(FARM_SUFFIXES)]
    district_tag = district.split("/")[0].split()[0]
    return f"{district_tag} {prefix} {suffix} {file_index + 1}"


def generate() -> tuple[int, int]:
    random.seed(SEED)
    OUTPUT_DIR.mkdir(exist_ok=True)

    for existing in OUTPUT_DIR.glob("*.csv"):
        existing.unlink()

    metadata: dict[str, dict] = {}
    templates = load_templates()
    geographies = load_geographies()
    generated_rows = 0
    generated_files = 0

    for geo_index, geography in enumerate(geographies):
        district = geography["district"]
        region = geography["region"]
        island = geography["island"]
        district_offset = district_variation(district)
        region_adg = REGION_ADG_MULTIPLIERS.get(region, 1.0)
        region_weight = REGION_WEIGHT_MULTIPLIERS.get(region, 1.0)
        weekly_adg_trend = REGION_WEEKLY_ADG_TREND.get(region, 0.02)
        weekly_weight_trend = REGION_WEEKLY_WEIGHT_TREND.get(region, 0.01)

        for district_file_index in range(FILES_PER_DISTRICT):
            global_file_index = generated_files
            template = templates[(geo_index + district_file_index) % len(templates)]
            farm_name = make_farm_name(district, district_file_index)

            template_date = datetime.strptime(template["date"], "%Y-%m-%d")
            offset_days = random.randint(-1, 2)
            session_date = (template_date + timedelta(days=offset_days)).strftime("%Y-%m-%d")

            weight_multiplier = weighted_multiplier() * region_weight * (1 + district_offset * 0.6)
            adg_multiplier = weighted_multiplier() * region_adg * (1 + district_offset)
            overall_multiplier = 1 + ((adg_multiplier - 1) * 0.8)

            file_stem = f"benchmark_r2_bulls_{global_file_index + 1:04d}"
            file_path = OUTPUT_DIR / f"{file_stem}.csv"

            with file_path.open("w", encoding="utf-8", newline="") as handle:
                writer = csv.DictWriter(handle, fieldnames=CSV_HEADERS)
                writer.writeheader()

                for row_number, row in enumerate(template["rows"], start=1):
                    base_weight = float(row["Live Weight (kg)"] or template["avg_weight"])
                    base_adg = float(row["Average Daily Gain (kg/d)"] or template["avg_adg"])
                    base_overall = float(row["Overall Daily Gain (kg/d)"] or template["avg_overall"])
                    base_time_text = row["Time"] or "12:00:00"
                    session_time = datetime.strptime(base_time_text, "%H:%M:%S") + timedelta(seconds=random.randint(-180, 180))
                    generated_row = {
                        "VID": str(2000 + ((global_file_index * 97 + row_number) % 7000)) if random.random() < 0.72 else "",
                        "EID": f"982 {global_file_index + 101:04d}{row_number:08d}",
                        "NAIT": "",
                        "Date": session_date,
                        "Time": session_time.strftime("%H:%M:%S"),
                        "Draft": "",
                        "Notes": "",
                        "Live Weight (kg)": f"{perturb(base_weight, weight_multiplier, 0.018, 280.0):.2f}",
                        "Average Daily Gain (kg/d)": f"{perturb(base_adg, adg_multiplier, 0.025, 0.15):.2f}",
                        "Overall Daily Gain (kg/d)": f"{perturb(base_overall, overall_multiplier, 0.02, 0.15):.2f}",
                        "Status": "",
                    }
                    writer.writerow(generated_row)
                    generated_rows += 1

            metadata[file_stem] = {
                "farm_name": farm_name,
                "district": district,
                "region": region,
                "island": island,
                "stock_class": "R2 Bulls",
            }
            generated_files += 1

        for future_week in range(1, FUTURE_WEEKS + 1):
            for week_file_index in range(FILES_PER_DISTRICT_PER_FUTURE_WEEK):
                global_file_index = generated_files
                template = templates[(geo_index + week_file_index + future_week) % len(templates)]
                farm_name = make_farm_name(district, FILES_PER_DISTRICT + ((future_week - 1) * FILES_PER_DISTRICT_PER_FUTURE_WEEK) + week_file_index)

                template_date = datetime.strptime(template["date"], "%Y-%m-%d")
                base_week_date = template_date + timedelta(days=future_week * 7)
                session_date = (base_week_date + timedelta(days=random.randint(0, 6))).strftime("%Y-%m-%d")

                week_growth_factor = 1 + (weekly_adg_trend * future_week)
                week_weight_factor = 1 + (weekly_weight_trend * future_week)
                district_growth_factor = 1 + (district_offset * future_week * 0.6)

                weight_multiplier = weighted_multiplier() * region_weight * week_weight_factor * district_growth_factor
                adg_multiplier = weighted_multiplier() * region_adg * week_growth_factor * district_growth_factor
                overall_multiplier = 1 + ((adg_multiplier - 1) * 0.82)

                file_stem = f"benchmark_r2_bulls_{global_file_index + 1:04d}"
                file_path = OUTPUT_DIR / f"{file_stem}.csv"

                with file_path.open("w", encoding="utf-8", newline="") as handle:
                    writer = csv.DictWriter(handle, fieldnames=CSV_HEADERS)
                    writer.writeheader()

                    for row_number, row in enumerate(template["rows"], start=1):
                        base_weight = float(row["Live Weight (kg)"] or template["avg_weight"])
                        base_adg = float(row["Average Daily Gain (kg/d)"] or template["avg_adg"])
                        base_overall = float(row["Overall Daily Gain (kg/d)"] or template["avg_overall"])
                        base_time_text = row["Time"] or "12:00:00"
                        session_time = datetime.strptime(base_time_text, "%H:%M:%S") + timedelta(seconds=random.randint(-180, 180))
                        generated_row = {
                            "VID": str(2000 + ((global_file_index * 97 + row_number) % 7000)) if random.random() < 0.72 else "",
                            "EID": f"982 {global_file_index + 101:04d}{row_number:08d}",
                            "NAIT": "",
                            "Date": session_date,
                            "Time": session_time.strftime("%H:%M:%S"),
                            "Draft": "",
                            "Notes": "",
                            "Live Weight (kg)": f"{perturb(base_weight, weight_multiplier, 0.018, 280.0):.2f}",
                            "Average Daily Gain (kg/d)": f"{perturb(base_adg, adg_multiplier, 0.025, 0.15):.2f}",
                            "Overall Daily Gain (kg/d)": f"{perturb(base_overall, overall_multiplier, 0.02, 0.15):.2f}",
                            "Status": "",
                        }
                        writer.writerow(generated_row)
                        generated_rows += 1

                metadata[file_stem] = {
                    "farm_name": farm_name,
                    "district": district,
                    "region": region,
                    "island": island,
                    "stock_class": "R2 Bulls",
                }
                generated_files += 1

    metadata_path = OUTPUT_DIR / "session_metadata.json"
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return generated_files, generated_rows


if __name__ == "__main__":
    file_count, row_count = generate()
    print(f"Generated {file_count} files and {row_count} rows in {OUTPUT_DIR}")
