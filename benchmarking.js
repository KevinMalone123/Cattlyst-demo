const scopeButtons = [...document.querySelectorAll(".benchmark-scope-button")];
const mapSvg = document.getElementById("benchmark-map-svg");
const ageSelect = document.getElementById("benchmark-age");
const stockClassSelect = document.getElementById("benchmark-stock-class");
const chartSvg = document.getElementById("benchmark-adg-chart");
const chartEmpty = document.getElementById("benchmark-chart-empty");
const chartSubtitle = document.getElementById("benchmark-chart-subtitle");
const rankingList = document.getElementById("benchmark-ranking-list");
const rankingEmpty = document.getElementById("benchmark-ranking-empty");
const rankingSubtitle = document.getElementById("benchmark-ranking-subtitle");
const metricButtons = [...document.querySelectorAll(".benchmark-metric-button")];
const sessionSelect = document.getElementById("benchmark-session-select");
const sessionSummary = document.getElementById("benchmark-session-summary");
const sessionAnalysis = document.getElementById("benchmark-session-analysis");
const sessionAnalysisEmpty = document.getElementById("benchmark-session-analysis-empty");
const sessionSelectedAnalysis = document.getElementById("benchmark-session-selected-analysis");

const scopeMeta = {
  district: {
    title: "District",
    source: "Saved district tile boundaries from the NZ territorial authority map, with your confirmed district naming applied.",
  },
  region: {
    title: "Region",
    source: "Local region pairings built from the saved district tiles and your confirmed region assignments.",
  },
  island: {
    title: "Island",
    source: "Island selection is derived from the saved region map, grouping districts into North and South Island pools.",
  },
};

const SOUTH_ISLAND_REGIONS = new Set([
  "Tasman",
  "Nelson",
  "Nelson/Tasman",
  "Marlborough",
  "West Coast",
  "Canterbury",
  "Otago",
  "Southland",
]);

let districtTileData = null;
let regionGroups = null;
let selectedArea = "";
let selectedRankingMetric = "adg";
let benchmarkSessions = [];
const selectedAreaByScope = {
  district: "",
  region: "",
  island: "",
};

function currentScope() {
  return scopeButtons.find((button) => button.classList.contains("active"))?.dataset.scope || "district";
}

function setScope(scope) {
  scopeButtons.forEach((button) => {
    const isActive = button.dataset.scope === scope;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", isActive ? "true" : "false");
  });
}

function titleCaseScope(scope) {
  return scope.charAt(0).toUpperCase() + scope.slice(1);
}

function tileLabel(tile) {
  return tile.group_name || tile.district_name || "";
}

function regionLabel(tile) {
  return regionGroups?.assignments?.[tile.tile_id] || "";
}

function islandLabel(tile) {
  const region = regionLabel(tile);
  if (!region) {
    return "";
  }
  return SOUTH_ISLAND_REGIONS.has(region) ? "South Island" : "North Island";
}

function areaNameForTile(scope, tile) {
  if (scope === "district") {
    return tileLabel(tile);
  }
  if (scope === "region") {
    return regionLabel(tile);
  }
  return islandLabel(tile);
}

function getScopeAreas(scope) {
  const names = [];
  const seen = new Set();
  districtTileData.tiles.forEach((tile) => {
    const name = areaNameForTile(scope, tile);
    if (!name || seen.has(name)) {
      return;
    }
    seen.add(name);
    names.push(name);
  });
  return names;
}

function tilesForArea(scope, areaName) {
  return districtTileData.tiles.filter((tile) => areaNameForTile(scope, tile) === areaName);
}

function mappedAreaForScope(fromScope, toScope, areaName) {
  if (!districtTileData || !areaName) {
    return "";
  }

  if (fromScope === toScope) {
    return areaName;
  }

  const sourceTiles = tilesForArea(fromScope, areaName);
  for (const tile of sourceTiles) {
    const mappedArea = areaNameForTile(toScope, tile);
    if (mappedArea) {
      return mappedArea;
    }
  }

  return "";
}

function updateComparisonSelects(areas) {
  if (!sessionSelect || !areas) {
    return;
  }
}

function setSelectedArea(scope, areaName) {
  selectedArea = areaName;
  selectedAreaByScope[scope] = areaName;
}

function mutedFill(index) {
  const palette = ["#d7d2c7", "#cec7ba", "#c6d1cf", "#d9d3c9", "#cfd8d2"];
  return palette[index % palette.length];
}

function currentStockClass() {
  return `${ageSelect.value} ${stockClassSelect.value}`;
}

function setChartState(message, isError = false) {
  chartEmpty.textContent = message;
  chartEmpty.classList.toggle("error", isError);
  chartEmpty.hidden = !message;
  chartSvg.innerHTML = "";
}

function currentRankingMetric() {
  return selectedRankingMetric;
}

function setRankingMetric(metric) {
  selectedRankingMetric = metric;
  metricButtons.forEach((button) => {
    const isActive = button.dataset.metric === metric;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", isActive ? "true" : "false");
  });
}

function setRankingState(message, isError = false) {
  rankingEmpty.textContent = message;
  rankingEmpty.classList.toggle("error", isError);
  rankingEmpty.hidden = !message;
  rankingList.innerHTML = "";
}

function formatRankingValue(metric, value) {
  const number = Number(value || 0);
  if (metric === "weight") {
    return `${number.toFixed(1)} kg`;
  }
  return `${number.toFixed(3)} kg/d`;
}

function formatDelta(value, suffix) {
  if (value == null) {
    return "--";
  }
  const number = Number(value || 0);
  const sign = number > 0 ? "+" : "";
  return `${sign}${number.toFixed(suffix === "kg" ? 1 : 3)} ${suffix}`;
}

function setSessionAnalysisState(message, isError = false) {
  sessionAnalysisEmpty.textContent = message;
  sessionAnalysisEmpty.classList.toggle("error", isError);
  sessionAnalysisEmpty.hidden = !message;
  sessionSummary.innerHTML = "";
  sessionAnalysis.innerHTML = "";
  sessionSelectedAnalysis.innerHTML = "";
}

function renderSessionSummary(session) {
  sessionSummary.innerHTML = "";
  const items = [
    { label: "Session", value: `${session.session_date} - ${session.session_name}` },
    { label: "Farm", value: session.farm_name },
    { label: "Class", value: session.stock_class },
    { label: "Animals", value: session.animal_count },
    { label: "Average Weight", value: session.avg_weight == null ? "--" : `${Number(session.avg_weight).toFixed(1)} kg` },
    { label: "Average Daily Gain", value: session.avg_daily_gain == null ? "--" : `${Number(session.avg_daily_gain).toFixed(3)} kg/d` },
  ];

  items.forEach((item) => {
    const block = document.createElement("div");
    block.className = "benchmark-session-summary-item";

    const label = document.createElement("span");
    label.className = "benchmark-session-summary-label";
    label.textContent = item.label;

    const value = document.createElement("strong");
    value.className = "benchmark-session-summary-value";
    value.textContent = item.value;

    block.append(label, value);
    sessionSummary.appendChild(block);
  });
}

function buildSessionAnalysisCard(card, extraClass = "") {
  const article = document.createElement("article");
  article.className = `benchmark-analysis-card${extraClass ? ` ${extraClass}` : ""}`;

  const eyebrow = document.createElement("span");
  eyebrow.className = "benchmark-label";
  eyebrow.textContent = card.title;

  const heading = document.createElement("strong");
  heading.className = "benchmark-analysis-title";
  heading.textContent = `${card.area_name} - ${card.ranking_label}`;

  const meta = document.createElement("p");
  meta.className = "benchmark-analysis-meta";
  meta.textContent = `${card.scope_name} pool: ${card.pool_size} sessions | ${card.pool_animals} animals`;

  const stats = document.createElement("div");
  stats.className = "benchmark-analysis-stats";
  stats.innerHTML = `
    <div class="benchmark-analysis-stat">
      <span>ADG vs pool avg</span>
      <strong>${formatDelta(card.avg_gain_delta, "kg/d")}</strong>
    </div>
    <div class="benchmark-analysis-stat">
      <span>Weight vs pool avg</span>
      <strong>${formatDelta(card.avg_weight_delta, "kg")}</strong>
    </div>
    <div class="benchmark-analysis-stat">
      <span>Pool average ADG</span>
      <strong>${card.pool_avg_gain == null ? "--" : `${Number(card.pool_avg_gain).toFixed(3)} kg/d`}</strong>
    </div>
    <div class="benchmark-analysis-stat">
      <span>Pool average weight</span>
      <strong>${card.pool_avg_weight == null ? "--" : `${Number(card.pool_avg_weight).toFixed(1)} kg`}</strong>
    </div>
  `;

  article.append(eyebrow, heading, meta, stats);
  return article;
}

function renderSessionAnalysis(payload) {
  const cards = payload.analysis_cards || [];
  const selectedScopeCard = payload.selected_scope_card;
  const session = payload.selected_session;
  if (!session) {
    setSessionAnalysisState("Select a session to compare it against the selected benchmark scope.");
    return;
  }

  sessionAnalysisEmpty.hidden = true;
  renderSessionSummary(session);
  sessionAnalysis.innerHTML = "";
  sessionSelectedAnalysis.innerHTML = "";

  cards.forEach((card) => {
    sessionAnalysis.appendChild(buildSessionAnalysisCard(card));
  });

  if (selectedScopeCard) {
    sessionSelectedAnalysis.appendChild(buildSessionAnalysisCard(selectedScopeCard, "benchmark-analysis-card-selected"));
  }
}

function renderSessionOptions(payload) {
  benchmarkSessions = payload.sessions || [];
  sessionSelect.innerHTML = "";

  if (!benchmarkSessions.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No imported sessions available";
    sessionSelect.appendChild(option);
    setSessionAnalysisState("No imported sessions are available for this stock class.");
    return;
  }

  benchmarkSessions.forEach((session, index) => {
    const option = document.createElement("option");
    option.value = session.session_slug;
    option.textContent = `${session.session_date} - ${session.session_name}`;
    if (index === 0) {
      option.selected = true;
    }
    sessionSelect.appendChild(option);
  });
}

async function loadBenchmarkSessions() {
  setSessionAnalysisState("Loading imported sessions...");
  try {
    const params = new URLSearchParams({ stock_class: currentStockClass() });
    const response = await fetch(`/api/benchmark-sessions?${params.toString()}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok || !payload.connected) {
      throw new Error(payload.error || "Unable to load imported sessions.");
    }
    renderSessionOptions(payload);
    await loadSessionAnalysis();
  } catch (error) {
    setSessionAnalysisState(error.message, true);
  }
}

async function loadSessionAnalysis() {
  if (!sessionSelect.value) {
    setSessionAnalysisState("Select a session to compare it against the selected benchmark scope.");
    return;
  }

  setSessionAnalysisState("Loading session analysis...");
  try {
    const params = new URLSearchParams({
      session_slug: sessionSelect.value,
      scope: currentScope(),
      area: selectedArea,
      stock_class: currentStockClass(),
    });
    const response = await fetch(`/api/benchmark-session-analysis?${params.toString()}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok || !payload.connected) {
      throw new Error(payload.error || "Unable to load session analysis.");
    }
    renderSessionAnalysis(payload);
  } catch (error) {
    setSessionAnalysisState(error.message, true);
  }
}

function renderBenchmarkRankings(payload) {
  const rows = payload.rankings || [];
  const scopeLabel = titleCaseScope(payload.scope);
  const metricLabel = payload.metric === "weight" ? "average weight" : "average daily gain";
  rankingSubtitle.textContent = `${scopeLabel} ranking by ${metricLabel}.`;

  if (!rows.length) {
    setRankingState("No ranking data for this scope.");
    return;
  }

  rankingEmpty.hidden = true;
  rankingList.innerHTML = "";

  rows.forEach((row, index) => {
    const item = document.createElement("div");
    item.className = "benchmark-ranking-item";

    const rank = document.createElement("span");
    rank.className = "benchmark-ranking-rank";
    rank.textContent = String(index + 1);

    const area = document.createElement("span");
    area.className = "benchmark-ranking-area";
    area.textContent = row.area_name;

    const animals = document.createElement("span");
    animals.className = "benchmark-ranking-animals";
    animals.textContent = row.animal_count;

    const value = document.createElement("span");
    value.className = "benchmark-ranking-value";
    value.textContent = formatRankingValue(payload.metric, row.metric_value);

    item.append(rank, area, animals, value);
    rankingList.appendChild(item);
  });
}

async function loadBenchmarkRankings() {
  const scope = currentScope();
  const metric = currentRankingMetric();

  setRankingState("");
  try {
    const params = new URLSearchParams({
      scope,
      stock_class: currentStockClass(),
      metric,
    });
    const response = await fetch(`/api/benchmark-rankings?${params.toString()}`, { cache: "no-store" });
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new Error("Ranking API is not available. Restart the local server.");
    }
    const payload = await response.json();
    if (!response.ok || !payload.connected) {
      throw new Error(payload.error || "Unable to load rankings.");
    }
    renderBenchmarkRankings(payload);
  } catch (error) {
    setRankingState(error.message, true);
  }
}

function renderBenchmarkChart(payload) {
  const series = payload.series || [];
  const nationalSeries = payload.national_series || [];
  const topQuartileSeries = payload.top_quartile_series || [];
  const bottomQuartileSeries = payload.bottom_quartile_series || [];
  const latestSelected = series.at(-1)?.avg_daily_gain;
  const latestNational = nationalSeries.at(-1)?.avg_daily_gain;
  const summaryParts = [payload.area, payload.stock_class, titleCaseScope(payload.scope)];
  if (latestSelected != null && latestNational != null) {
    summaryParts.push(`Selected ${Number(latestSelected).toFixed(2)} kg/d vs National ${Number(latestNational).toFixed(2)} kg/d`);
  }
  chartSubtitle.textContent = summaryParts.join(" | ");

  if (!series.length) {
    setChartState("No weekly ADG data for this selection.");
    return;
  }

  chartEmpty.hidden = true;
  chartSvg.innerHTML = "";

  const width = 560;
  const height = 440;
  const left = 64;
  const right = 18;
  const top = 92;
  const bottom = 56;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const allValues = [...series, ...nationalSeries, ...topQuartileSeries, ...bottomQuartileSeries]
    .map((point) => Number(point.avg_daily_gain))
    .filter((value) => Number.isFinite(value));
  const minValue = allValues.length ? Math.min(...allValues) : 0;
  const maxValue = allValues.length ? Math.max(...allValues) : 1;
  const padding = Math.max((maxValue - minValue) * 0.18, 0.08);
  const floor = Math.max(0, Math.floor((minValue - padding) * 10) / 10);
  const ceil = Math.ceil((maxValue + padding) * 10) / 10;
  const range = Math.max(ceil - floor, 0.1);
  const weekLabels = [...new Set([...series, ...nationalSeries, ...topQuartileSeries, ...bottomQuartileSeries].map((point) => point.week_start))].sort();

  const tickStep = range <= 0.8 ? 0.1 : range <= 1.6 ? 0.2 : 0.25;

  for (let yValue = floor; yValue <= ceil + 0.001; yValue += tickStep) {
    const y = top + plotHeight - ((yValue - floor) / range) * plotHeight;
    const grid = document.createElementNS("http://www.w3.org/2000/svg", "line");
    grid.setAttribute("x1", String(left));
    grid.setAttribute("x2", String(width - right));
    grid.setAttribute("y1", String(y));
    grid.setAttribute("y2", String(y));
    grid.setAttribute("class", "benchmark-chart-grid");
    chartSvg.appendChild(grid);

    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", String(left - 10));
    label.setAttribute("y", String(y + 4));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("class", "benchmark-chart-axis-label");
    label.textContent = `${yValue.toFixed(2)} kg/d`;
    chartSvg.appendChild(label);
  }

  const makePoints = (inputSeries) => inputSeries.map((point) => {
    const index = weekLabels.indexOf(point.week_start);
    const x = left + (plotWidth * index) / Math.max(weekLabels.length - 1, 1);
    const y = top + plotHeight - ((Number(point.avg_daily_gain || 0) - floor) / range) * plotHeight;
    return { ...point, x, y };
  });
  const points = makePoints(series);
  const nationalPoints = makePoints(nationalSeries);
  const topQuartilePoints = makePoints(topQuartileSeries);
  const bottomQuartilePoints = makePoints(bottomQuartileSeries);

  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${points.at(-1).x} ${top + plotHeight} L ${points[0].x} ${top + plotHeight} Z`;

  const area = document.createElementNS("http://www.w3.org/2000/svg", "path");
  area.setAttribute("d", areaPath);
  area.setAttribute("class", "benchmark-chart-area");
  chartSvg.appendChild(area);

  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", linePath);
  line.setAttribute("class", "benchmark-chart-line");
  chartSvg.appendChild(line);

  if (nationalPoints.length) {
    const nationalPath = nationalPoints.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    const nationalLine = document.createElementNS("http://www.w3.org/2000/svg", "path");
    nationalLine.setAttribute("d", nationalPath);
    nationalLine.setAttribute("class", "benchmark-chart-line benchmark-chart-line-national");
    chartSvg.appendChild(nationalLine);
  }

  if (topQuartilePoints.length) {
    const topQuartilePath = topQuartilePoints.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    const topQuartileLine = document.createElementNS("http://www.w3.org/2000/svg", "path");
    topQuartileLine.setAttribute("d", topQuartilePath);
    topQuartileLine.setAttribute("class", "benchmark-chart-line benchmark-chart-line-top-quartile");
    chartSvg.appendChild(topQuartileLine);
  }

  if (bottomQuartilePoints.length) {
    const bottomQuartilePath = bottomQuartilePoints.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    const bottomQuartileLine = document.createElementNS("http://www.w3.org/2000/svg", "path");
    bottomQuartileLine.setAttribute("d", bottomQuartilePath);
    bottomQuartileLine.setAttribute("class", "benchmark-chart-line benchmark-chart-line-bottom-quartile");
    chartSvg.appendChild(bottomQuartileLine);
  }

  points.forEach((point) => {
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("cx", String(point.x));
    dot.setAttribute("cy", String(point.y));
    dot.setAttribute("r", "4");
    dot.setAttribute("class", "benchmark-chart-dot");
    chartSvg.appendChild(dot);
  });

  weekLabels.forEach((weekStart, index) => {
    const x = left + (plotWidth * index) / Math.max(weekLabels.length - 1, 1);
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", String(x));
    label.setAttribute("y", String(height - 14));
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("class", "benchmark-chart-axis-label");
    label.textContent = weekStart.slice(5);
    chartSvg.appendChild(label);
  });

  if (nationalPoints.length) {
    nationalPoints.forEach((point) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(point.x));
      dot.setAttribute("cy", String(point.y));
      dot.setAttribute("r", "4");
      dot.setAttribute("class", "benchmark-chart-dot benchmark-chart-dot-national");
      chartSvg.appendChild(dot);
    });

    const nationalLastPoint = nationalPoints.at(-1);
    const nationalLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    nationalLabel.setAttribute("x", String(Math.max(nationalLastPoint.x - 8, left + 4)));
    nationalLabel.setAttribute("y", String(Math.max(nationalLastPoint.y - 10, top + 12)));
    nationalLabel.setAttribute("text-anchor", "end");
    nationalLabel.setAttribute("class", "benchmark-chart-series-label benchmark-chart-series-label-national");
    nationalLabel.textContent = "National avg";
    chartSvg.appendChild(nationalLabel);
  }

  if (topQuartilePoints.length) {
    topQuartilePoints.forEach((point) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(point.x));
      dot.setAttribute("cy", String(point.y));
      dot.setAttribute("r", "3.5");
      dot.setAttribute("class", "benchmark-chart-dot benchmark-chart-dot-top-quartile");
      chartSvg.appendChild(dot);
    });
  }

  if (bottomQuartilePoints.length) {
    bottomQuartilePoints.forEach((point) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(point.x));
      dot.setAttribute("cy", String(point.y));
      dot.setAttribute("r", "3.5");
      dot.setAttribute("class", "benchmark-chart-dot benchmark-chart-dot-bottom-quartile");
      chartSvg.appendChild(dot);
    });
  }

  if (points.length) {
    const selectedLastPoint = points.at(-1);
    const selectedLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    selectedLabel.setAttribute("x", String(Math.min(selectedLastPoint.x + 8, width - right - 4)));
    selectedLabel.setAttribute("y", String(Math.max(selectedLastPoint.y - 10, top + 12)));
    selectedLabel.setAttribute("text-anchor", "start");
    selectedLabel.setAttribute("class", "benchmark-chart-series-label");
    selectedLabel.textContent = "Selected";
    chartSvg.appendChild(selectedLabel);
  }

  const legend = document.createElementNS("http://www.w3.org/2000/svg", "g");

  const legendStartX = 76;
  const legendLineWidth = 24;
  const legendTextOffset = 32;
  const legendRowHeight = 18;
  const legendBaseY = 24;

  const localKey = document.createElementNS("http://www.w3.org/2000/svg", "line");
  localKey.setAttribute("x1", String(legendStartX));
  localKey.setAttribute("x2", String(legendStartX + legendLineWidth));
  localKey.setAttribute("y1", String(legendBaseY));
  localKey.setAttribute("y2", String(legendBaseY));
  localKey.setAttribute("class", "benchmark-chart-line");
  legend.appendChild(localKey);

  const localText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  localText.setAttribute("x", String(legendStartX + legendTextOffset));
  localText.setAttribute("y", String(legendBaseY + 4));
  localText.setAttribute("class", "benchmark-chart-axis-label");
  localText.textContent = "Selected area";
  legend.appendChild(localText);

  const nationalKey = document.createElementNS("http://www.w3.org/2000/svg", "line");
  nationalKey.setAttribute("x1", String(legendStartX));
  nationalKey.setAttribute("x2", String(legendStartX + legendLineWidth));
  nationalKey.setAttribute("y1", String(legendBaseY + legendRowHeight));
  nationalKey.setAttribute("y2", String(legendBaseY + legendRowHeight));
  nationalKey.setAttribute("class", "benchmark-chart-line benchmark-chart-line-national");
  legend.appendChild(nationalKey);

  const nationalText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  nationalText.setAttribute("x", String(legendStartX + legendTextOffset));
  nationalText.setAttribute("y", String(legendBaseY + legendRowHeight + 4));
  nationalText.setAttribute("class", "benchmark-chart-axis-label");
  nationalText.textContent = "National average";
  legend.appendChild(nationalText);

  const topQuartileKey = document.createElementNS("http://www.w3.org/2000/svg", "line");
  topQuartileKey.setAttribute("x1", String(legendStartX + 190));
  topQuartileKey.setAttribute("x2", String(legendStartX + 190 + legendLineWidth));
  topQuartileKey.setAttribute("y1", String(legendBaseY));
  topQuartileKey.setAttribute("y2", String(legendBaseY));
  topQuartileKey.setAttribute("class", "benchmark-chart-line benchmark-chart-line-top-quartile");
  legend.appendChild(topQuartileKey);

  const topQuartileText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  topQuartileText.setAttribute("x", String(legendStartX + 190 + legendTextOffset));
  topQuartileText.setAttribute("y", String(legendBaseY + 4));
  topQuartileText.setAttribute("class", "benchmark-chart-axis-label");
  topQuartileText.textContent = "Top 25%";
  legend.appendChild(topQuartileText);

  const bottomQuartileKey = document.createElementNS("http://www.w3.org/2000/svg", "line");
  bottomQuartileKey.setAttribute("x1", String(legendStartX + 190));
  bottomQuartileKey.setAttribute("x2", String(legendStartX + 190 + legendLineWidth));
  bottomQuartileKey.setAttribute("y1", String(legendBaseY + legendRowHeight));
  bottomQuartileKey.setAttribute("y2", String(legendBaseY + legendRowHeight));
  bottomQuartileKey.setAttribute("class", "benchmark-chart-line benchmark-chart-line-bottom-quartile");
  legend.appendChild(bottomQuartileKey);

  const bottomQuartileText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  bottomQuartileText.setAttribute("x", String(legendStartX + 190 + legendTextOffset));
  bottomQuartileText.setAttribute("y", String(legendBaseY + legendRowHeight + 4));
  bottomQuartileText.setAttribute("class", "benchmark-chart-axis-label");
  bottomQuartileText.textContent = "Bottom 25%";
  legend.appendChild(bottomQuartileText);

  chartSvg.appendChild(legend);
}

async function loadBenchmarkChart() {
  const scope = currentScope();
  if (!selectedArea) {
    setChartState("Select a benchmark area.");
    return;
  }

  setChartState("");
  try {
    const params = new URLSearchParams({
      scope,
      area: selectedArea,
      stock_class: currentStockClass(),
    });
    const response = await fetch(`/api/benchmark-weekly-adg?${params.toString()}`, { cache: "no-store" });
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new Error("Benchmark API is not available. Restart the local server.");
    }
    const payload = await response.json();
    if (!response.ok || !payload.connected) {
      throw new Error(payload.error || "Unable to load weekly ADG chart.");
    }
    if (!Array.isArray(payload.national_series)) {
      throw new Error("Benchmark API is stale. Restart .\\start.ps1 to load the latest chart series.");
    }
    if (!Array.isArray(payload.top_quartile_series) || !Array.isArray(payload.bottom_quartile_series)) {
      throw new Error("Quartile series are not available yet. Restart .\\start.ps1.");
    }
    renderBenchmarkChart(payload);
  } catch (error) {
    setChartState(error.message, true);
  }
}

function ensureRegionOutlineDefs() {
  let defs = mapSvg.querySelector("defs");
  if (!defs) {
    defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    mapSvg.appendChild(defs);
  }

  if (defs.querySelector("#benchmark-region-outline-filter")) {
    return;
  }

  const filter = document.createElementNS("http://www.w3.org/2000/svg", "filter");
  filter.setAttribute("id", "benchmark-region-outline-filter");
  filter.setAttribute("x", "-3%");
  filter.setAttribute("y", "-3%");
  filter.setAttribute("width", "106%");
  filter.setAttribute("height", "106%");
  filter.setAttribute("color-interpolation-filters", "sRGB");

  const dilate = document.createElementNS("http://www.w3.org/2000/svg", "feMorphology");
  dilate.setAttribute("in", "SourceAlpha");
  dilate.setAttribute("operator", "dilate");
  dilate.setAttribute("radius", "0.9");
  dilate.setAttribute("result", "expanded");

  const erode = document.createElementNS("http://www.w3.org/2000/svg", "feMorphology");
  erode.setAttribute("in", "SourceAlpha");
  erode.setAttribute("operator", "erode");
  erode.setAttribute("radius", "0.9");
  erode.setAttribute("result", "shrunk");

  const ring = document.createElementNS("http://www.w3.org/2000/svg", "feComposite");
  ring.setAttribute("in", "expanded");
  ring.setAttribute("in2", "shrunk");
  ring.setAttribute("operator", "out");
  ring.setAttribute("result", "ring");

  const flood = document.createElementNS("http://www.w3.org/2000/svg", "feFlood");
  flood.setAttribute("flood-color", "#5f5a55");
  flood.setAttribute("flood-opacity", "0.82");
  flood.setAttribute("result", "outlineColor");

  const colorMask = document.createElementNS("http://www.w3.org/2000/svg", "feComposite");
  colorMask.setAttribute("in", "outlineColor");
  colorMask.setAttribute("in2", "ring");
  colorMask.setAttribute("operator", "in");
  colorMask.setAttribute("result", "coloredRing");

  filter.appendChild(dilate);
  filter.appendChild(erode);
  filter.appendChild(ring);
  filter.appendChild(flood);
  filter.appendChild(colorMask);
  defs.appendChild(filter);
}

function renderMap(scope) {
  const meta = scopeMeta[scope];
  const areas = getScopeAreas(scope);
  mapSvg.setAttribute("viewBox", districtTileData.svg_viewBox);
  mapSvg.innerHTML = "";

  const fallbackArea = areas[0] || "None";
  if (!areas.includes(selectedArea)) {
    selectedArea = fallbackArea;
  }

  const regionOutlineGroups = [];
  if (scope === "region") {
    ensureRegionOutlineDefs();

    areas.forEach((areaName) => {
      const outlineGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
      outlineGroup.setAttribute("class", "benchmark-region-outline-group");
      outlineGroup.setAttribute("filter", "url(#benchmark-region-outline-filter)");

      tilesForArea(scope, areaName).forEach((tile) => {
        const outlinePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
        outlinePath.setAttribute("d", tile.d);
        outlinePath.setAttribute("class", "benchmark-region-outline-source");
        outlineGroup.appendChild(outlinePath);
      });

      regionOutlineGroups.push(outlineGroup);
    });
  }

  districtTileData.tiles.forEach((tile, index) => {
    const areaName = areaNameForTile(scope, tile);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", tile.d);
    path.setAttribute("data-tile-id", tile.tile_id);
    const classes = ["district-tile", "benchmark-scope-tile"];
    path.style.setProperty("--tile-fill", scope === "region" ? "#d7d2c7" : mutedFill(index));
    if (scope === "region") {
      classes.push("benchmark-region-tile");
    }

    if (areaName && areaName === selectedArea) {
      classes.push("selected");
    }
    if (scope !== "district" && areaName) {
      classes.push("merged");
    }

    path.setAttribute("class", classes.join(" "));
    path.setAttribute("title", areaName || tile.tile_id);
    path.addEventListener("click", () => {
      if (!areaName) {
        return;
      }
      setSelectedArea(scope, areaName);
      renderMap(scope);
    });
    mapSvg.appendChild(path);
  });

  regionOutlineGroups.forEach((group) => {
    mapSvg.appendChild(group);
  });

  updateComparisonSelects(areas);
  setSelectedArea(scope, selectedArea || fallbackArea);
  loadBenchmarkChart();
  loadBenchmarkRankings();
  loadSessionAnalysis();
}

async function loadMapData() {
  const [districtResponse, regionResponse] = await Promise.all([
    fetch("/api/district-tiles", { cache: "no-store" }),
    fetch("/api/region-groups", { cache: "no-store" }),
  ]);

  if (!districtResponse.ok) {
    throw new Error("Failed to load district tiles.");
  }
  if (!regionResponse.ok) {
    throw new Error("Failed to load region groups.");
  }

  districtTileData = await districtResponse.json();
  regionGroups = await regionResponse.json();
}

scopeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const previousScope = currentScope();
    const scope = button.dataset.scope;
    const rememberedArea = selectedAreaByScope[scope];
    const mappedArea = mappedAreaForScope(previousScope, scope, selectedArea);
    selectedArea = rememberedArea || mappedArea || selectedArea;
    setScope(scope);
    renderMap(scope);
  });
});

[ageSelect, stockClassSelect].forEach((input) => {
  input.addEventListener("change", () => {
    loadBenchmarkChart();
    loadBenchmarkRankings();
    loadBenchmarkSessions();
  });
});

metricButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const metric = button.dataset.metric;
    if (metric === currentRankingMetric()) {
      return;
    }
    setRankingMetric(metric);
    loadBenchmarkRankings();
  });
});

sessionSelect.addEventListener("change", () => {
  loadSessionAnalysis();
});

loadMapData()
  .then(() => {
    setRankingMetric(currentRankingMetric());
    setScope(currentScope());
    renderMap(currentScope());
    loadBenchmarkSessions();
  })
  .catch(() => {
    setSessionAnalysisState("The benchmark map could not load the saved tile or region datasets.", true);
  });
