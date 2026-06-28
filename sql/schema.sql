CREATE DATABASE IF NOT EXISTS cattlyst;

CREATE TABLE IF NOT EXISTS raw_measurements
(
  source_file String,
  session_name String,
  session_slug String,
  farm_name String,
  stock_class String,
  district String,
  region String,
  island String,
  line_number UInt32,
  vid Nullable(String),
  eid Nullable(String),
  normalized_eid Nullable(String),
  nait Nullable(String),
  event_date Nullable(Date),
  event_time Nullable(String),
  session_at Nullable(DateTime),
  draft Nullable(String),
  notes Nullable(String),
  live_weight Nullable(Float32),
  average_daily_gain Nullable(Float32),
  overall_daily_gain Nullable(Float32),
  status Nullable(String),
  imported_at DateTime DEFAULT now()
)
ENGINE = MergeTree
ORDER BY (ifNull(event_date, toDate('1970-01-01')), session_slug, line_number);
