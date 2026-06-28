from __future__ import annotations

import json
import os
import base64
import urllib.error
import urllib.parse
import urllib.request


class ClickHouseError(RuntimeError):
    pass


class ClickHouseClient:
    def __init__(self, base_url: str | None = None, database: str | None = None) -> None:
        self.base_url = base_url or os.environ.get("CLICKHOUSE_URL", "http://localhost:8123")
        self.database = database or os.environ.get("CLICKHOUSE_DB", "cattlyst")
        self.user = os.environ.get("CLICKHOUSE_USER", "app_user")
        self.password = os.environ.get("CLICKHOUSE_PASSWORD", "app_pass")
        self.timeout = float(os.environ.get("CLICKHOUSE_TIMEOUT", "60"))

    def ping(self) -> bool:
        try:
            return self.query_text("SELECT 1").strip() == "1"
        except ClickHouseError:
            return False

    def execute(self, sql: str) -> str:
        return self.query_text(sql)

    def query_json(self, sql: str) -> dict:
        payload = self.query_text(f"{sql}\nFORMAT JSON")
        return json.loads(payload)

    def query_text(self, sql: str) -> str:
        params = urllib.parse.urlencode({"database": self.database}) if self.database else ""
        url = f"{self.base_url}/?{params}" if params else f"{self.base_url}/"
        request = urllib.request.Request(
            url,
            data=sql.encode("utf-8"),
            headers={"Content-Type": "text/plain; charset=utf-8"},
            method="POST",
        )
        token = base64.b64encode(f"{self.user}:{self.password}".encode("utf-8")).decode("ascii")
        request.add_header("Authorization", f"Basic {token}")

        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                return response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise ClickHouseError(body) from exc
        except OSError as exc:
            raise ClickHouseError(str(exc)) from exc
