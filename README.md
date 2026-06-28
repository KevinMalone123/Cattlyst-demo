# Cattlyst Local Prototype

This prototype provides:

- a local dashboard at `http://127.0.0.1:8000`
- a lightweight Python API at `/api/dashboard`
- ClickHouse-backed import of the supplied demo CSV files

## Expected local services

- ClickHouse HTTP endpoint on `http://localhost:8123`
- The demo CSV directory at:
  `c:\Users\canos\OneDrive\Desktop\Data ingestion\Cattlyst\R2 Bulls Demo`
- ClickHouse credentials used by this prototype:
  - user: `app_user`
  - password: `app_pass`

## Bootstrap with Docker

Start Docker Desktop first, then from this folder run:

```powershell
docker compose down -v
.\start.ps1
```

This will:

- start ClickHouse with Docker Compose
- wait for `http://127.0.0.1:8123`
- import the demo CSV files
- start the dashboard on `http://127.0.0.1:8000`

## Manual bootstrap

Create the schema and import the demo files manually:

```powershell
docker compose up -d
python ingest_demo.py --reset
```

Run the local web service:

```powershell
python app.py
```

Then open:

```text
http://127.0.0.1:8000
```

## Notes

- The importer reads all `*.csv` files in the demo directory.
- Cohort/session names are inferred from the filename.
- The dashboard handles ClickHouse being unavailable, but it will stay empty until the database is running and the import has completed.
