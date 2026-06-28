# AGENTS.md

## Project

`Cattlyst-demo` is currently a local prototype for cattle performance benchmarking built around:

- ClickHouse for storage and analytics
- a lightweight local Python API/server
- a mock web dashboard
- mock CSV datasets for demo and benchmarking behavior

The current implementation is a demo environment only. It should not be treated as the final product architecture.

## Product Direction

The intended production system is a multi-sided livestock data platform.

There are two main product tracks:

1. Benchmarking and insights returned to third-party services
2. Aggregated commercial analytics sold to external buyers

## Core Future Model

### 1. Multi-source ingestion

In production, data should not rely on manual local CSV handling.

The target state is:

- multiple third-party service providers contribute data
- ingestion occurs through APIs, feeds, or other structured integrations
- each provider supplies session/animal performance data into a shared global dataset
- the platform normalizes and stores that data centrally

This means the system should be designed around:

- provider-aware ingestion
- schema normalization
- repeatable import pipelines
- source attribution
- data quality validation
- tenant/provider separation where needed

### 2. Global benchmarking layer

The central value proposition is that contributed data becomes part of a larger benchmarking pool.

That benchmarking data is then made available back to the contributing third parties so they can surface:

- district benchmarks
- regional benchmarks
- island/national benchmarks
- percentile or top/bottom rankings
- class-specific growth and weight comparisons
- accreditation or performance-style insights

The platform should eventually act as the shared benchmarking engine behind multiple partner products.

### 3. Commercial analytics layer

The platform will also support a separate analytics business for external buyers.

Example buyer groups:

- meat processors
- livestock purchasers
- market analysts
- supply chain participants

Example commercial questions:

- how many cattle are in a given district or region
- how many are above a given liveweight threshold
- how many are growing above a specified ADG
- what future supply may look like by geography, class, and performance band

Example use case:

- processors estimating future kill volumes and likely payout exposure

This means the data model should support:

- aggregated market queries
- time-based forecasting inputs
- geographic filtering
- weight-band filtering
- ADG/growth-band filtering
- stock-class segmentation

## Current Demo Status

Right now this repository contains:

- mock sessions
- generated benchmark datasets
- UI experiments
- local benchmarking flows
- map-based geographic filtering
- session comparison prototypes

These are useful for validating:

- UI layout
- benchmark logic
- ranking presentation
- scope filtering
- ClickHouse suitability

But they are not the final ingestion or product model.

## Architectural Intent

Future contributors should prefer decisions that move the codebase toward:

- API-first ingestion instead of manual CSV upload
- support for multiple upstream providers
- a normalized canonical livestock/session schema
- scalable analytical queries in ClickHouse
- clear separation between:
  - provider operational views
  - global benchmark services
  - commercial market intelligence outputs

## Important Domain Concepts

Key working concepts in this project:

- Session: a weighing/performance capture event
- Stock class: e.g. R2 Bulls, Heifers, Steers
- Geography: district, region, island, national
- Benchmark pool: the comparison group for a selected cohort/session
- ADG: average daily gain
- Commercial analytics: aggregated supply/market intelligence derived from the global dataset

## Guidance For Future Work

When extending this project:

- do not overfit architecture to the current mock CSV demo
- preserve ClickHouse as the analytics core unless there is a strong reason not to
- treat third-party integrations as first-class product requirements
- design for both partner-facing benchmarking and buyer-facing market analytics
- keep data lineage in mind so each contributed record can be traced to its provider/source

## Near-term Recommended Evolution

Suggested next major steps:

1. Define a canonical ingestion schema for contributed session data
2. Define provider/source metadata and identity model
3. Replace local mock ingestion assumptions with integration-ready interfaces
4. Separate benchmark-serving APIs from internal/demo UI logic
5. Design aggregated commercial query endpoints and access rules
6. Clarify what data is partner-visible, globally visible, or commercial-only
