from __future__ import annotations

import json
import math
from pathlib import Path
from datetime import date
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from clickhouse_client import ClickHouseClient, ClickHouseError


MAP_LAYOUT_PATH = Path(__file__).with_name("map-layout.json")
DISTRICT_TILES_PATH = Path(__file__).with_name("district-tiles.json")
REGION_GROUPS_PATH = Path(__file__).with_name("region-groups.json")


class DashboardService:
    def __init__(self) -> None:
        self.client = ClickHouseClient()

    def get_dashboard(self) -> dict:
        if not self.client.ping():
            return {
                "connected": False,
                "error": "ClickHouse is not reachable on http://localhost:8123.",
            }

        latest_session = self.client.query_json(
            """
            SELECT
              session_name,
              source_file,
              event_date,
              count() AS rows,
              avg(live_weight) AS avg_weight,
              avg(average_daily_gain) AS avg_gain,
              countIf(vid = '' OR vid IS NULL) AS missing_vids
            FROM raw_measurements
            GROUP BY session_name, source_file, event_date
            ORDER BY event_date DESC, source_file DESC
            LIMIT 1
            """
        )["data"]

        overview = self.client.query_json(
            """
            SELECT
              count() AS total_rows,
              uniqExact(coalesce(normalized_eid, nait, vid, concat(source_file, ':', toString(line_number)))) AS unique_animals,
              round(avg(average_daily_gain), 3) AS avg_daily_gain,
              uniqExact(session_slug) AS cohort_count,
              uniqExact(source_file) AS total_files,
              round(100 * countIf(live_weight > 0 AND event_date IS NOT NULL) / count(), 1) AS pipeline_success_rate
            FROM raw_measurements
            """
        )["data"][0]

        sparkline_rows = self.client.query_json(
            """
            SELECT count() AS rows
            FROM raw_measurements
            GROUP BY source_file
            ORDER BY min(session_at) ASC, source_file ASC
            """
        )["data"]

        sync_jobs = self.client.query_json(
            """
            SELECT
              concat('sync_', replaceRegexpAll(lower(session_slug), '[^a-z0-9]+', '_')) AS sync_job,
              session_name,
              toString(event_date) AS session_date,
              count() AS rows,
              round(avg(live_weight), 1) AS avg_weight,
              countIf(vid = '' OR vid IS NULL) AS missing_vids
            FROM raw_measurements
            GROUP BY session_slug, session_name, event_date
            ORDER BY event_date DESC, session_name ASC
            """
        )["data"]

        session_rows = self.client.query_json(
            """
            SELECT
              session_name,
              session_slug,
              any(source_file) AS source_file,
              farm_name,
              stock_class,
              district,
              region,
              island,
              toDate(event_date) AS session_date,
              count() AS rows,
              round(avg(live_weight), 1) AS avg_weight,
              round(avg(average_daily_gain), 3) AS avg_daily_gain
            FROM raw_measurements
            GROUP BY
              session_name,
              session_slug,
              farm_name,
              stock_class,
              district,
              region,
              island,
              session_date
            ORDER BY session_date DESC, session_name ASC
            """
        )["data"]

        cohort_rows = self.client.query_json(
            """
            SELECT
              session_name,
              session_slug,
              round(avg(live_weight), 1) AS avg_weight,
              round(avg(average_daily_gain), 3) AS avg_daily_gain,
              count() AS animals
            FROM raw_measurements
            GROUP BY session_name, session_slug
            ORDER BY avg_daily_gain DESC
            """
        )["data"]

        distribution_rows = self.client.query_json(
            """
            WITH 20 AS step
            SELECT
              toInt32(floor(live_weight / step) * step) AS bucket_start,
              count() AS bucket_count
            FROM raw_measurements
            WHERE live_weight IS NOT NULL
            GROUP BY bucket_start
            ORDER BY bucket_start ASC
            """
        )["data"]

        median_row = self.client.query_json(
            """
            SELECT round(median(live_weight), 1) AS median_weight
            FROM raw_measurements
            """
        )["data"][0]

        top_gain = max((row["avg_daily_gain"] or 0) for row in cohort_rows) if cohort_rows else 0
        accreditation = []
        for row in cohort_rows[:4]:
            avg_gain = row["avg_daily_gain"] or 0
            score = 0 if top_gain <= 0 else round((avg_gain / top_gain) * 100)
            if score >= 80:
                accreditation.append(
                    {
                        "trait": "Top 10% Growth Rate",
                        "cohort": row["session_name"],
                        "score": score,
                    }
                )

        overview_payload = {
            **overview,
            "latest_session_name": latest_session[0]["session_name"] if latest_session else "No sessions",
            "latest_session_rows": latest_session[0]["rows"] if latest_session else 0,
            "accreditation_ready": len(accreditation),
            "sparkline": _sparkline(sync_jobs),
        }

        distribution_payload = {
            "title": "Live Weight Distribution",
            "context": "R2 Bulls Demo Cohorts",
            "buckets": _distribution(distribution_rows),
        }

        sync_jobs_payload = []
        for row in sync_jobs:
            issues = int(row["missing_vids"] or 0)
            status = "Validated" if issues == 0 else f"{issues} visual ID gaps"
            status_class = "ok" if issues == 0 else "warn"
            sync_jobs_payload.append(
                {
                    "sync_job": row["sync_job"],
                    "session_name": row["session_name"],
                    "session_date": row["session_date"],
                    "rows": row["rows"],
                    "avg_weight": row["avg_weight"],
                    "status": status,
                    "status_class": status_class,
                }
            )

        ranked_cohorts = [row for row in cohort_rows if row["avg_daily_gain"] is not None]
        lead = ranked_cohorts[0] if ranked_cohorts else None
        trail = ranked_cohorts[-1] if ranked_cohorts else None
        if lead and trail:
            lead_gain = float(lead["avg_daily_gain"] or 0)
            trail_gain = float(trail["avg_daily_gain"] or 0)
            gap = round((lead_gain - trail_gain) * 1000, 0)
            insight = {
                "headline": (
                    f"{lead['session_name']} is leading daily gain at "
                    f"{lead_gain:.2f} kg/d."
                ),
                "body": (
                    f"The current top cohort is outpacing {trail['session_name']} by "
                    f"{int(gap)} g/day across the imported demo sessions."
                ),
                "median_weight": median_row["median_weight"],
                "top_cohort_gain": lead_gain,
            }
        else:
            insight = {
                "headline": "No insight yet.",
                "body": "Import data to generate benchmark comparisons.",
                "median_weight": None,
                "top_cohort_gain": None,
            }

        session_analysis = _build_session_analysis(session_rows)

        return {
            "connected": True,
            "overview": overview_payload,
            "distribution": distribution_payload,
            "accreditation": accreditation,
            "sync_jobs": sync_jobs_payload,
            "insight": insight,
            "session_analysis": session_analysis,
        }

    def get_benchmark_weekly_adg(self, scope: str, area: str, stock_class: str) -> dict:
        if not self.client.ping():
            return {
                "connected": False,
                "error": "ClickHouse is not reachable on http://localhost:8123.",
            }

        scope_fields = {
            "district": "district",
            "region": "region",
            "island": "island",
        }
        scope_field = scope_fields.get(scope)
        if not scope_field:
            raise ValueError("Scope must be district, region, or island.")
        if not area.strip():
            raise ValueError("Area is required.")
        if not stock_class.strip():
            raise ValueError("Stock class is required.")

        rows = self.client.query_json(
            f"""
            WITH session_rollup AS
            (
              SELECT
                toStartOfWeek(toDate(event_date)) AS week_start,
                source_file,
                avg(average_daily_gain) AS session_avg_daily_gain
              FROM raw_measurements
              WHERE event_date IS NOT NULL
                AND average_daily_gain IS NOT NULL
                AND {scope_field} = {_sql_literal(area)}
                AND stock_class = {_sql_literal(stock_class)}
              GROUP BY week_start, source_file
            ),
            weekly_thresholds AS
            (
              SELECT
                week_start,
                quantileExact(0.25)(session_avg_daily_gain) AS p25,
                quantileExact(0.75)(session_avg_daily_gain) AS p75
              FROM session_rollup
              GROUP BY week_start
            )
            SELECT
              toString(session_rollup.week_start) AS week_start,
              round(avg(session_rollup.session_avg_daily_gain), 3) AS avg_daily_gain,
              round(avgIf(session_rollup.session_avg_daily_gain, session_rollup.session_avg_daily_gain >= weekly_thresholds.p75), 3) AS top_quartile_avg_daily_gain,
              round(avgIf(session_rollup.session_avg_daily_gain, session_rollup.session_avg_daily_gain <= weekly_thresholds.p25), 3) AS bottom_quartile_avg_daily_gain,
              count() AS session_count
            FROM session_rollup
            INNER JOIN weekly_thresholds USING (week_start)
            GROUP BY session_rollup.week_start
            ORDER BY session_rollup.week_start ASC
            """
        )["data"]

        national_rows = self.client.query_json(
            f"""
            SELECT
              toString(toStartOfWeek(event_date)) AS week_start,
              round(avg(average_daily_gain), 3) AS avg_daily_gain,
              uniqExact(source_file) AS session_count
            FROM raw_measurements
            WHERE event_date IS NOT NULL
              AND average_daily_gain IS NOT NULL
              AND stock_class = {_sql_literal(stock_class)}
            GROUP BY week_start
            ORDER BY week_start ASC
            """
        )["data"]

        return {
            "connected": True,
            "scope": scope,
            "area": area,
            "stock_class": stock_class,
            "series": rows,
            "top_quartile_series": [
                {
                    "week_start": row["week_start"],
                    "avg_daily_gain": row["top_quartile_avg_daily_gain"],
                    "session_count": row["session_count"],
                }
                for row in rows
            ],
            "bottom_quartile_series": [
                {
                    "week_start": row["week_start"],
                    "avg_daily_gain": row["bottom_quartile_avg_daily_gain"],
                    "session_count": row["session_count"],
                }
                for row in rows
            ],
            "national_series": national_rows,
        }

    def get_benchmark_rankings(self, scope: str, stock_class: str, metric: str) -> dict:
        if not self.client.ping():
            return {
                "connected": False,
                "error": "ClickHouse is not reachable on http://localhost:8123.",
            }

        scope_fields = {
            "district": "district",
            "region": "region",
            "island": "island",
        }
        metric_fields = {
            "adg": "average_daily_gain",
            "weight": "live_weight",
        }

        scope_field = scope_fields.get(scope)
        metric_field = metric_fields.get(metric)
        if not scope_field:
            raise ValueError("Scope must be district, region, or island.")
        if not metric_field:
            raise ValueError("Metric must be adg or weight.")
        if not stock_class.strip():
            raise ValueError("Stock class is required.")

        rows = self.client.query_json(
            f"""
            SELECT
              {scope_field} AS area_name,
              round(avg({metric_field}), 3) AS metric_value,
              uniqExact(
                coalesce(
                  normalized_eid,
                  nait,
                  vid,
                  concat(source_file, ':', toString(line_number))
                )
              ) AS animal_count,
              uniqExact(source_file) AS session_count
            FROM raw_measurements
            WHERE event_date IS NOT NULL
              AND {metric_field} IS NOT NULL
              AND stock_class = {_sql_literal(stock_class)}
              AND {scope_field} != ''
            GROUP BY area_name
            ORDER BY metric_value DESC, animal_count DESC, area_name ASC
            """
        )["data"]

        return {
            "connected": True,
            "scope": scope,
            "stock_class": stock_class,
            "metric": metric,
            "rankings": rows,
        }

    def get_benchmark_sessions(self, stock_class: str) -> dict:
        if not self.client.ping():
            return {
                "connected": False,
                "error": "ClickHouse is not reachable on http://localhost:8123.",
            }
        if not stock_class.strip():
            raise ValueError("Stock class is required.")

        rows = self.client.query_json(
            f"""
            SELECT
              session_name,
              session_slug,
              any(source_file) AS source_filename,
              farm_name,
              stock_class,
              district,
              region,
              island,
              toString(toDate(event_date)) AS session_date,
              count() AS animal_count,
              round(avg(live_weight), 1) AS avg_weight,
              round(avg(average_daily_gain), 3) AS avg_daily_gain
            FROM raw_measurements
            WHERE stock_class = {_sql_literal(stock_class)}
              AND source_file NOT LIKE 'benchmark_r2_bulls_%'
            GROUP BY
              session_name,
              session_slug,
              farm_name,
              stock_class,
              district,
              region,
              island,
              session_date
            ORDER BY session_date DESC, session_name ASC
            """
        )["data"]

        return {
            "connected": True,
            "stock_class": stock_class,
            "sessions": rows,
        }

    def get_benchmark_session_analysis(self, session_slug: str, scope: str, area: str, stock_class: str) -> dict:
        if not self.client.ping():
            return {
                "connected": False,
                "error": "ClickHouse is not reachable on http://localhost:8123.",
            }
        if not session_slug.strip():
            raise ValueError("Session slug is required.")
        if not stock_class.strip():
            raise ValueError("Stock class is required.")

        sessions = self.client.query_json(
            f"""
            SELECT
              session_name,
              session_slug,
              any(source_file) AS source_filename,
              farm_name,
              stock_class,
              district,
              region,
              island,
              toString(toDate(event_date)) AS session_date,
              count() AS animal_count,
              round(avg(live_weight), 1) AS avg_weight,
              round(avg(average_daily_gain), 3) AS avg_daily_gain
            FROM raw_measurements
            WHERE stock_class = {_sql_literal(stock_class)}
            GROUP BY
              session_name,
              session_slug,
              farm_name,
              stock_class,
              district,
              region,
              island,
              session_date
            ORDER BY session_date DESC, session_name ASC
            """
        )["data"]

        selected_session = next(
            (
                row for row in sessions
                if row["session_slug"] == session_slug and not str(row["source_filename"]).startswith("benchmark_r2_bulls_")
            ),
            None,
        )
        if not selected_session:
            raise ValueError("Selected session was not found.")

        valid_sessions = [
            row for row in sessions
            if row["avg_daily_gain"] is not None and row["avg_weight"] is not None
        ]

        selected_scope_card = None
        scope_fields = {"district": "district", "region": "region", "island": "island"}
        if scope in scope_fields and area.strip():
            scope_field = scope_fields[scope]
            scoped_pool = [row for row in valid_sessions if row.get(scope_field) == area]
            selected_scope_card = _build_comparison_card(
                title=f"Compare To Other {scope.title()}",
                scope_name=scope.title(),
                area_name=area,
                selected_session=selected_session,
                pool_rows=scoped_pool,
            )

        cards = []
        cards.extend(
            [
                _build_comparison_card(
                    title="Home District",
                    scope_name="District",
                    area_name=selected_session["district"],
                    selected_session=selected_session,
                    pool_rows=[row for row in valid_sessions if row.get("district") == selected_session["district"]],
                ),
                _build_comparison_card(
                    title="Home Region",
                    scope_name="Region",
                    area_name=selected_session["region"],
                    selected_session=selected_session,
                    pool_rows=[row for row in valid_sessions if row.get("region") == selected_session["region"]],
                ),
                _build_comparison_card(
                    title="Home Island",
                    scope_name="Island",
                    area_name=selected_session["island"],
                    selected_session=selected_session,
                    pool_rows=[row for row in valid_sessions if row.get("island") == selected_session["island"]],
                ),
                _build_comparison_card(
                    title="National",
                    scope_name="Global",
                    area_name="New Zealand",
                    selected_session=selected_session,
                    pool_rows=valid_sessions,
                ),
            ]
        )

        unique_cards = []
        seen = set()
        for card in cards:
            key = (card["scope_name"], card["area_name"])
            if key in seen:
                continue
            seen.add(key)
            unique_cards.append(card)

        return {
            "connected": True,
            "selected_session": selected_session,
            "selected_scope_card": selected_scope_card,
            "analysis_cards": unique_cards,
        }


def _sparkline(sync_jobs: list[dict]) -> list[int]:
    counts = [int(row["rows"]) for row in sync_jobs]
    if not counts:
        return []
    highest = max(counts)
    return [round((count / highest) * 100) for count in counts]


def _distribution(rows: list[dict]) -> list[dict]:
    if not rows:
        return []

    peak = max(int(row["bucket_count"]) for row in rows)
    buckets = []
    for row in rows:
        start = int(row["bucket_start"])
        count = int(row["bucket_count"])
        buckets.append(
            {
                "label": f"{start}-{start + 20}",
                "count": count,
                "height_pct": round((count / peak) * 100) if peak else 0,
            }
        )
    return buckets


def _build_comparison_card(title: str, scope_name: str, area_name: str, selected_session: dict, pool_rows: list[dict]) -> dict:
    comparable_pool = [row for row in pool_rows if row["avg_daily_gain"] is not None]
    comparable_pool.sort(
        key=lambda row: (float(row["avg_daily_gain"] or 0), float(row["avg_weight"] or 0)),
        reverse=True,
    )

    pool_size = len(comparable_pool)
    total_animals = sum(int(row["animal_count"] or 0) for row in comparable_pool)
    session_identifier = (
        selected_session.get("session_slug"),
        selected_session.get("session_date"),
        selected_session.get("session_name"),
    )

    rank = next(
        (
            index + 1
            for index, row in enumerate(comparable_pool)
            if (row.get("session_slug"), row.get("session_date"), row.get("session_name")) == session_identifier
        ),
        None,
    )

    pool_avg_gain = round(sum(float(row["avg_daily_gain"]) for row in comparable_pool) / pool_size, 3) if pool_size else None
    pool_avg_weight = round(sum(float(row["avg_weight"]) for row in comparable_pool) / pool_size, 1) if pool_size else None
    selected_gain = float(selected_session["avg_daily_gain"]) if selected_session.get("avg_daily_gain") is not None else None
    selected_weight = float(selected_session["avg_weight"]) if selected_session.get("avg_weight") is not None else None

    return {
        "title": title,
        "scope_name": scope_name,
        "area_name": area_name,
        "pool_size": pool_size,
        "pool_animals": total_animals,
        "rank": rank,
        "ranking_label": _ranking_label(rank, pool_size),
        "avg_gain_delta": round(selected_gain - pool_avg_gain, 3) if selected_gain is not None and pool_avg_gain is not None else None,
        "avg_weight_delta": round(selected_weight - pool_avg_weight, 1) if selected_weight is not None and pool_avg_weight is not None else None,
        "pool_avg_gain": pool_avg_gain,
        "pool_avg_weight": pool_avg_weight,
    }


def _ranking_label(rank: int | None, pool_size: int) -> str:
    if not rank or pool_size <= 0:
        return "No ranking"
    top_percent = max(1, math.ceil((rank / pool_size) * 100))
    bottom_percent = max(1, math.ceil(((pool_size - rank + 1) / pool_size) * 100))
    if rank <= (pool_size / 2):
        return f"Top {top_percent}%"
    return f"Bottom {bottom_percent}%"


def _build_session_analysis(rows: list[dict]) -> dict:
    normalized = []
    for row in rows:
        session_date = date.fromisoformat(row["session_date"]) if row["session_date"] else None
        normalized.append(
            {
                "session_name": row["session_name"],
                "session_slug": row["session_slug"],
                "source_file": row["source_file"],
                "farm_name": row["farm_name"],
                "stock_class": row["stock_class"],
                "district": row["district"],
                "region": row["region"],
                "island": row["island"],
                "session_date": session_date,
                "rows": int(row["rows"]),
                "avg_weight": row["avg_weight"],
                "avg_daily_gain": row["avg_daily_gain"],
                "benchmark_only": str(row["source_file"]).startswith("benchmark_r2_bulls_"),
            }
        )

    return {
        "sessions": [
            {
                **item,
                "session_date": item["session_date"].isoformat() if item["session_date"] else None,
            }
            for item in sorted(
                normalized,
                key=lambda item: (item["session_date"] or date.min, item["session_name"]),
                reverse=True,
            )
        ],
    }


class RequestHandler(SimpleHTTPRequestHandler):
    service = DashboardService()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/dashboard":
            self._handle_dashboard()
            return
        if parsed.path == "/api/benchmark-weekly-adg":
            self._handle_benchmark_weekly_adg(parsed.query)
            return
        if parsed.path == "/api/benchmark-rankings":
            self._handle_benchmark_rankings(parsed.query)
            return
        if parsed.path == "/api/benchmark-sessions":
            self._handle_benchmark_sessions(parsed.query)
            return
        if parsed.path == "/api/benchmark-session-analysis":
            self._handle_benchmark_session_analysis(parsed.query)
            return
        if parsed.path == "/api/map-layout":
            self._handle_map_layout_get()
            return
        if parsed.path == "/api/district-tiles":
            self._handle_district_tiles_get()
            return
        if parsed.path == "/api/region-groups":
            self._handle_region_groups_get()
            return
        super().do_GET()

    def do_POST(self) -> None:
        if self.path == "/api/map-layout":
            self._handle_map_layout_post()
            return
        if self.path == "/api/district-tiles":
            self._handle_district_tiles_post()
            return
        if self.path == "/api/region-groups":
            self._handle_region_groups_post()
            return
        self.send_error(HTTPStatus.NOT_FOUND, "Unsupported endpoint")

    def _handle_dashboard(self) -> None:
        try:
            payload = self.service.get_dashboard()
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except ClickHouseError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_GATEWAY)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_benchmark_weekly_adg(self, query_string: str) -> None:
        try:
            query = parse_qs(query_string)
            scope = query.get("scope", ["district"])[0]
            area = query.get("area", [""])[0]
            stock_class = query.get("stock_class", [""])[0]
            payload = self.service.get_benchmark_weekly_adg(scope, area, stock_class)
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except ValueError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)
        except ClickHouseError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_GATEWAY)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_benchmark_rankings(self, query_string: str) -> None:
        try:
            query = parse_qs(query_string)
            scope = query.get("scope", ["district"])[0]
            stock_class = query.get("stock_class", [""])[0]
            metric = query.get("metric", ["adg"])[0]
            payload = self.service.get_benchmark_rankings(scope, stock_class, metric)
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except ValueError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)
        except ClickHouseError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_GATEWAY)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_benchmark_sessions(self, query_string: str) -> None:
        try:
            query = parse_qs(query_string)
            stock_class = query.get("stock_class", [""])[0]
            payload = self.service.get_benchmark_sessions(stock_class)
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except ValueError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)
        except ClickHouseError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_GATEWAY)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_benchmark_session_analysis(self, query_string: str) -> None:
        try:
            query = parse_qs(query_string)
            session_slug = query.get("session_slug", [""])[0]
            scope = query.get("scope", ["district"])[0]
            area = query.get("area", [""])[0]
            stock_class = query.get("stock_class", [""])[0]
            payload = self.service.get_benchmark_session_analysis(session_slug, scope, area, stock_class)
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except ValueError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)
        except ClickHouseError as exc:
            body = json.dumps({"connected": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_GATEWAY)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_map_layout_get(self) -> None:
        try:
            payload = json.loads(MAP_LAYOUT_PATH.read_text(encoding="utf-8"))
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except FileNotFoundError:
            body = json.dumps({"error": "map-layout.json not found"}).encode("utf-8")
            self.send_response(HTTPStatus.NOT_FOUND)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_map_layout_post(self) -> None:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8"))
            _validate_map_layout(payload)
            MAP_LAYOUT_PATH.write_text(
                json.dumps(payload, indent=2) + "\n",
                encoding="utf-8",
            )
            body = json.dumps({"saved": True}).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except (json.JSONDecodeError, ValueError) as exc:
            body = json.dumps({"saved": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_district_tiles_get(self) -> None:
        try:
            payload = json.loads(DISTRICT_TILES_PATH.read_text(encoding="utf-8"))
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except FileNotFoundError:
            body = json.dumps({"error": "district-tiles.json not found"}).encode("utf-8")
            self.send_response(HTTPStatus.NOT_FOUND)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_district_tiles_post(self) -> None:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8"))
            _validate_district_tiles(payload)
            DISTRICT_TILES_PATH.write_text(
                json.dumps(payload, indent=2) + "\n",
                encoding="utf-8",
            )
            body = json.dumps({"saved": True}).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except (json.JSONDecodeError, ValueError) as exc:
            body = json.dumps({"saved": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_region_groups_get(self) -> None:
        try:
            if REGION_GROUPS_PATH.exists():
                payload = json.loads(REGION_GROUPS_PATH.read_text(encoding="utf-8"))
            else:
                payload = _build_default_region_groups()
            body = json.dumps(payload).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except FileNotFoundError:
            body = json.dumps({"error": "district-tiles.json not found"}).encode("utf-8")
            self.send_response(HTTPStatus.NOT_FOUND)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_region_groups_post(self) -> None:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8"))
            _validate_region_groups(payload)
            REGION_GROUPS_PATH.write_text(
                json.dumps(payload, indent=2) + "\n",
                encoding="utf-8",
            )
            body = json.dumps({"saved": True}).encode("utf-8")
            self.send_response(HTTPStatus.OK)
        except (json.JSONDecodeError, ValueError) as exc:
            body = json.dumps({"saved": False, "error": str(exc)}).encode("utf-8")
            self.send_response(HTTPStatus.BAD_REQUEST)

        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def _validate_map_layout(payload: dict) -> None:
    if not isinstance(payload, dict):
        raise ValueError("Layout payload must be an object.")

    scopes = payload.get("scopes")
    offsets = payload.get("scopeOffsets")
    if not isinstance(scopes, dict):
        raise ValueError("Layout payload must include scopes.")
    if not isinstance(offsets, dict):
        raise ValueError("Layout payload must include scopeOffsets.")

    for scope_name, scope_data in scopes.items():
        if not isinstance(scope_data, dict):
            raise ValueError(f"Scope {scope_name} must be an object.")
        areas = scope_data.get("areas")
        if not isinstance(areas, list):
            raise ValueError(f"Scope {scope_name} must include an areas list.")

        for area in areas:
            if not isinstance(area, dict):
                raise ValueError(f"Each area in {scope_name} must be an object.")
            if not isinstance(area.get("name"), str) or not area["name"].strip():
                raise ValueError(f"Each area in {scope_name} must include a name.")
            for axis in ("x", "y"):
                value = area.get(axis)
                if not isinstance(value, (int, float)):
                    raise ValueError(f"{scope_name}/{area['name']} must include numeric {axis}.")
                if value < 0 or value > 100:
                    raise ValueError(f"{scope_name}/{area['name']} {axis} must stay between 0 and 100.")

    for scope_name, offset in offsets.items():
        if not isinstance(offset, dict):
            raise ValueError(f"Offset for {scope_name} must be an object.")
        for axis in ("x", "y"):
            value = offset.get(axis)
            if not isinstance(value, (int, float)):
                raise ValueError(f"Offset {scope_name}.{axis} must be numeric.")


def _validate_district_tiles(payload: dict) -> None:
    if not isinstance(payload, dict):
        raise ValueError("District tile payload must be an object.")

    if not isinstance(payload.get("svg_viewBox"), str) or not payload["svg_viewBox"].strip():
        raise ValueError("District tile payload must include svg_viewBox.")

    tiles = payload.get("tiles")
    if not isinstance(tiles, list) or not tiles:
        raise ValueError("District tile payload must include tiles.")

    options = payload.get("district_name_options")
    if not isinstance(options, list):
        raise ValueError("District tile payload must include district_name_options.")

    for tile in tiles:
        if not isinstance(tile, dict):
            raise ValueError("Each district tile must be an object.")
        for field in ("tile_id", "source_id", "d", "style", "district_name", "group_name"):
            if field not in tile:
                raise ValueError(f"District tile missing field: {field}.")
        for field in ("tile_id", "source_id", "d", "style", "district_name", "group_name"):
            if not isinstance(tile[field], str):
                raise ValueError(f"District tile field {field} must be a string.")


def _build_default_region_groups() -> dict:
    district_payload = json.loads(DISTRICT_TILES_PATH.read_text(encoding="utf-8"))
    tiles = district_payload.get("tiles", [])

    return {
        "region_options": [
            "Northland",
            "Auckland",
            "Waikato",
            "Bay of Plenty",
            "Gisborne",
            "Hawke's Bay",
            "Taranaki",
            "Manawatu-Whanganui",
            "Wellington",
            "Tasman",
            "Nelson",
            "Marlborough",
            "West Coast",
            "Canterbury",
            "Otago",
            "Southland",
        ],
        "assignments": {
            tile["tile_id"]: ""
            for tile in tiles
            if isinstance(tile, dict) and isinstance(tile.get("tile_id"), str)
        },
    }


def _validate_region_groups(payload: dict) -> None:
    if not isinstance(payload, dict):
        raise ValueError("Region groups payload must be an object.")

    region_options = payload.get("region_options")
    assignments = payload.get("assignments")

    if not isinstance(region_options, list):
        raise ValueError("Region groups payload must include region_options.")
    if not all(isinstance(item, str) for item in region_options):
        raise ValueError("Each region option must be a string.")

    if not isinstance(assignments, dict):
        raise ValueError("Region groups payload must include assignments.")
    for tile_id, region_name in assignments.items():
        if not isinstance(tile_id, str) or not tile_id.strip():
            raise ValueError("Each region assignment key must be a non-empty string.")
        if not isinstance(region_name, str):
            raise ValueError(f"Region assignment for {tile_id} must be a string.")


def _sql_literal(value: str) -> str:
    return "'" + value.replace("\\", "\\\\").replace("'", "''") + "'"


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 8000), RequestHandler)
    print("Serving dashboard on http://127.0.0.1:8000")
    server.serve_forever()


if __name__ == "__main__":
    main()
