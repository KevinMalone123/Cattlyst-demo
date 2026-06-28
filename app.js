const apiUrl = "/api/dashboard";
const PRIMARY_FARM_NAME = "Ywari Farms";

let allSessions = [];
let visibleSessions = [];

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "--";
  }
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatAvgWeight(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "--.--";
  }
  return formatNumber(value, 2);
}

function formatAdg(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "--.--";
  }
  return formatNumber(value, 2);
}

function formatDeltaKg(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "--.--";
  }
  const numeric = Number(value);
  const sign = numeric >= 0 ? "+" : "";
  return `${sign}${formatNumber(numeric, 2)}`;
}

function deltaClass(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "delta-neutral";
  }
  const numeric = Number(value);
  if (numeric > 0) {
    return "delta-positive";
  }
  if (numeric < 0) {
    return "delta-negative";
  }
  return "delta-neutral";
}

function formatSessionDate(value) {
  if (!value) {
    return "--";
  }
  const date = new Date(value);
  return date.toLocaleDateString("en-NZ", { month: "short", day: "numeric" });
}

function daysBetween(a, b) {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.abs((a - b) / msPerDay);
}

function renderSessions(rows) {
  const tbody = document.getElementById("sessions-body");

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-row">No sessions found.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((session) => `
    <tr>
      <td class="checkbox-cell"><input type="checkbox" class="row-check"></td>
      <td>${session.stock_class || "--"}</td>
      <td>${session.session_name}</td>
      <td>${formatNumber(session.rows)}</td>
      <td>${formatSessionDate(session.session_date)}</td>
      <td>${formatAvgWeight(session.avg_weight)}</td>
      <td><span class="delta-pill ${deltaClass(session.regional_avg_delta)}">${formatDeltaKg(session.regional_avg_delta)}</span></td>
      <td>${formatAdg(session.avg_daily_gain)}</td>
      <td><span class="delta-pill ${deltaClass(session.regional_adg_delta)}">${formatDeltaKg(session.regional_adg_delta)}</span></td>
    </tr>
  `).join("");
}

function updateCount(count) {
  document.getElementById("session-count").textContent = formatNumber(count);
}

function filterSessions() {
  const query = document.getElementById("session-search").value.trim().toLowerCase();
  const filtered = !query
    ? visibleSessions
    : visibleSessions.filter((session) => session.session_name.toLowerCase().includes(query));
  renderSessions(filtered);
  updateCount(filtered.length);
}

async function loadPage() {
  const response = await fetch(apiUrl, { cache: "no-store" });
  const payload = await response.json();

  if (!payload.connected) {
    document.getElementById("sessions-body").innerHTML = `
      <tr>
        <td colspan="9" class="empty-row">${payload.error || "Unable to load sessions."}</td>
      </tr>
    `;
    updateCount(0);
    return;
  }

  const sessions = (payload.session_analysis?.sessions || []).slice().sort((a, b) => {
    const aDate = a.session_date ? new Date(a.session_date) : new Date(0);
    const bDate = b.session_date ? new Date(b.session_date) : new Date(0);
    if (bDate - aDate !== 0) {
      return bDate - aDate;
    }
    return a.session_name.localeCompare(b.session_name);
  });

  sessions.forEach((session) => {
    const sessionDate = session.session_date ? new Date(session.session_date) : null;
    const pool = sessions.filter((candidate) => {
      if (candidate.region !== session.region || candidate.stock_class !== session.stock_class) {
        return false;
      }
      if (!sessionDate || !candidate.session_date) {
        return false;
      }
      const candidateDate = new Date(candidate.session_date);
      return daysBetween(sessionDate, candidateDate) <= 14;
    });

    const weights = pool
      .map((candidate) => candidate.avg_weight)
      .filter((value) => value !== null && value !== undefined && !Number.isNaN(Number(value)))
      .map(Number);

    const regionalAvg = weights.length
      ? weights.reduce((sum, value) => sum + value, 0) / weights.length
      : null;

    const gains = pool
      .map((candidate) => candidate.avg_daily_gain)
      .filter((value) => value !== null && value !== undefined && !Number.isNaN(Number(value)))
      .map(Number);

    const regionalAdgAvg = gains.length
      ? gains.reduce((sum, value) => sum + value, 0) / gains.length
      : null;

    session.regional_avg_delta =
      regionalAvg === null || session.avg_weight === null || session.avg_weight === undefined
        ? null
        : Number(session.avg_weight) - regionalAvg;

    session.regional_adg_delta =
      regionalAdgAvg === null || session.avg_daily_gain === null || session.avg_daily_gain === undefined
        ? null
        : Number(session.avg_daily_gain) - regionalAdgAvg;
  });

  allSessions = sessions;
  visibleSessions = sessions.filter(
    (session) =>
      session.farm_name === PRIMARY_FARM_NAME &&
      !session.benchmark_only
  );
  renderSessions(visibleSessions);
  updateCount(visibleSessions.length);
}

document.getElementById("session-search").addEventListener("input", filterSessions);

document.getElementById("select-all").addEventListener("change", (event) => {
  document.querySelectorAll(".row-check").forEach((checkbox) => {
    checkbox.checked = event.target.checked;
  });
});

loadPage().catch((error) => {
  document.getElementById("sessions-body").innerHTML = `
    <tr>
      <td colspan="9" class="empty-row">Failed to load sessions: ${error.message}</td>
    </tr>
  `;
  updateCount(0);
});
