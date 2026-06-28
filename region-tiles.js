const svgNode = document.getElementById("region-tile-svg");
const tileSearchInput = document.getElementById("region-tile-search");
const saveButton = document.getElementById("save-region-groups");
const copyButton = document.getElementById("copy-region-json");
const clearSelectionButton = document.getElementById("clear-region-selection");
const statusNode = document.getElementById("region-status");
const selectedCountNode = document.getElementById("region-selected-count");
const selectedIdsNode = document.getElementById("region-selected-ids");
const selectionRegionNode = document.getElementById("selection-region-label");
const regionNameInput = document.getElementById("region-name-input");
const regionNameOptions = document.getElementById("region-name-options");
const applyRegionButton = document.getElementById("apply-region-name");
const clearRegionButton = document.getElementById("clear-region-name");
const regionListNode = document.getElementById("region-list");
const tileListNode = document.getElementById("region-tile-list");

let tileLayout = null;
let regionGroups = null;
let selectedTiles = new Set();

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("error", isError);
}

function tileDisplayName(tile) {
  return tile.group_name || tile.district_name || tile.tile_id;
}

function regionNameFor(tileId) {
  return regionGroups.assignments[tileId] || "";
}

function refreshSelectedSummary() {
  const ids = [...selectedTiles];
  selectedCountNode.textContent = `${ids.length} selected`;
  selectedIdsNode.textContent = ids.length ? ids.join(", ") : "No tiles selected.";

  const names = new Set(ids.map((tileId) => regionNameFor(tileId)).filter(Boolean));
  selectionRegionNode.textContent = names.size === 1 ? [...names][0] : names.size > 1 ? "Mixed" : "Unassigned";
}

function refreshRegionOptions() {
  regionNameOptions.innerHTML = "";
  const names = new Set(regionGroups.region_options || []);
  Object.values(regionGroups.assignments).forEach((name) => {
    if (name) {
      names.add(name);
    }
  });

  [...names].sort().forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    regionNameOptions.appendChild(option);
  });
}

function regionCounts() {
  const counts = new Map();
  tileLayout.tiles.forEach((tile) => {
    const region = regionNameFor(tile.tile_id);
    if (!region) {
      return;
    }
    counts.set(region, (counts.get(region) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function renderRegionList() {
  regionListNode.innerHTML = "";
  regionCounts().forEach(([name, count]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "editor-area-item";
    button.textContent = `${name} (${count})`;
    button.addEventListener("click", () => {
      selectedTiles = new Set(
        tileLayout.tiles.filter((tile) => regionNameFor(tile.tile_id) === name).map((tile) => tile.tile_id),
      );
      renderSvg();
      renderTileList();
      refreshSelectedSummary();
      regionNameInput.value = name;
    });
    regionListNode.appendChild(button);
  });
}

function renderTileList() {
  const query = tileSearchInput.value.trim().toLowerCase();
  tileListNode.innerHTML = "";

  tileLayout.tiles
    .filter((tile) => {
      const label = `${tile.tile_id} ${tileDisplayName(tile)} ${tile.group_name} ${tile.district_name} ${regionNameFor(tile.tile_id)}`.toLowerCase();
      return label.includes(query);
    })
    .forEach((tile) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "editor-area-item";
      if (selectedTiles.has(tile.tile_id)) {
        button.classList.add("active");
      }
      const assigned = regionNameFor(tile.tile_id);
      button.textContent = `${tile.tile_id} - ${tileDisplayName(tile)}${assigned ? ` - ${assigned}` : ""}`;
      button.addEventListener("click", () => toggleTileSelection(tile.tile_id));
      tileListNode.appendChild(button);
    });
}

function tileClassName(tile) {
  const base = ["district-tile"];
  if (selectedTiles.has(tile.tile_id)) {
    base.push("selected");
  }
  if (regionNameFor(tile.tile_id)) {
    base.push("merged");
  }
  return base.join(" ");
}

function mutedFill(index) {
  const palette = ["#d7d2c7", "#cec7ba", "#c6d1cf", "#d9d3c9", "#cfd8d2"];
  return palette[index % palette.length];
}

function renderSvg() {
  svgNode.setAttribute("viewBox", tileLayout.svg_viewBox);
  svgNode.innerHTML = "";

  tileLayout.tiles.forEach((tile, index) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", tile.d);
    path.setAttribute("data-tile-id", tile.tile_id);
    path.setAttribute("class", tileClassName(tile));
    path.setAttribute("title", `${tileDisplayName(tile)}${regionNameFor(tile.tile_id) ? ` - ${regionNameFor(tile.tile_id)}` : ""}`);
    path.style.setProperty("--tile-fill", mutedFill(index));
    path.addEventListener("click", (event) => {
      toggleTileSelection(tile.tile_id, event.ctrlKey || event.metaKey || event.shiftKey);
    });
    svgNode.appendChild(path);
  });
}

function toggleTileSelection(tileId, preserveSelection = false) {
  if (!preserveSelection) {
    if (selectedTiles.size === 1 && selectedTiles.has(tileId)) {
      selectedTiles.clear();
    } else {
      selectedTiles = new Set([tileId]);
    }
  } else if (selectedTiles.has(tileId)) {
    selectedTiles.delete(tileId);
  } else {
    selectedTiles.add(tileId);
  }

  renderSvg();
  renderTileList();
  refreshSelectedSummary();

  const firstTileId = [...selectedTiles][0];
  regionNameInput.value = firstTileId ? regionNameFor(firstTileId) : "";
}

function applyRegionToSelection(regionName) {
  const trimmed = regionName.trim();
  if (!trimmed || selectedTiles.size === 0) {
    return;
  }

  selectedTiles.forEach((tileId) => {
    regionGroups.assignments[tileId] = trimmed;
  });

  if (!regionGroups.region_options.includes(trimmed)) {
    regionGroups.region_options.push(trimmed);
  }

  refreshRegionOptions();
  renderRegionList();
  renderSvg();
  renderTileList();
  refreshSelectedSummary();
}

function clearRegionFromSelection() {
  if (selectedTiles.size === 0) {
    return;
  }

  selectedTiles.forEach((tileId) => {
    regionGroups.assignments[tileId] = "";
  });

  renderRegionList();
  renderSvg();
  renderTileList();
  refreshSelectedSummary();
  regionNameInput.value = "";
}

async function loadData() {
  const [tileResponse, regionResponse] = await Promise.all([
    fetch("/api/district-tiles", { cache: "no-store" }),
    fetch("/api/region-groups", { cache: "no-store" }),
  ]);

  if (!tileResponse.ok) {
    throw new Error("Unable to load district tile data.");
  }
  if (!regionResponse.ok) {
    throw new Error("Unable to load region group data.");
  }

  tileLayout = await tileResponse.json();
  regionGroups = await regionResponse.json();

  tileLayout.tiles.forEach((tile) => {
    if (!(tile.tile_id in regionGroups.assignments)) {
      regionGroups.assignments[tile.tile_id] = "";
    }
  });
}

async function saveRegionGroups() {
  const response = await fetch("/api/region-groups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(regionGroups),
  });
  const payload = await response.json();
  if (!response.ok || !payload.saved) {
    throw new Error(payload.error || "Unable to save region groups.");
  }
}

tileSearchInput.addEventListener("input", renderTileList);

clearSelectionButton.addEventListener("click", () => {
  selectedTiles.clear();
  renderSvg();
  renderTileList();
  refreshSelectedSummary();
  regionNameInput.value = "";
});

applyRegionButton.addEventListener("click", () => {
  applyRegionToSelection(regionNameInput.value);
  setStatus("Applied region to selected tiles.");
});

clearRegionButton.addEventListener("click", () => {
  clearRegionFromSelection();
  setStatus("Cleared region from selected tiles.");
});

saveButton.addEventListener("click", async () => {
  setStatus("Saving region groups...");
  try {
    await saveRegionGroups();
    setStatus("Region tile mapping saved.");
  } catch (error) {
    setStatus(error.message, true);
  }
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(regionGroups, null, 2));
    setStatus("Region JSON copied to clipboard.");
  } catch (error) {
    setStatus("Unable to copy region JSON.", true);
  }
});

loadData()
  .then(() => {
    refreshRegionOptions();
    renderRegionList();
    renderSvg();
    renderTileList();
    refreshSelectedSummary();
    setStatus("Region assignment portal loaded.");
  })
  .catch((error) => {
    setStatus(error.message, true);
  });
