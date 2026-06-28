const svgNode = document.getElementById("district-tile-svg");
const tileSearchInput = document.getElementById("tile-search");
const saveTilesButton = document.getElementById("save-tiles");
const copyTilesJsonButton = document.getElementById("copy-tiles-json");
const clearSelectionButton = document.getElementById("clear-selection");
const statusNode = document.getElementById("tile-status");
const selectedTileCountNode = document.getElementById("selected-tile-count");
const selectedTileIdsNode = document.getElementById("selected-tile-ids");
const districtNameInput = document.getElementById("district-name-input");
const districtNameOptions = document.getElementById("district-name-options");
const applyDistrictNameButton = document.getElementById("apply-district-name");
const mergeNameInput = document.getElementById("merge-name-input");
const mergeSelectionButton = document.getElementById("merge-selection");
const tileListNode = document.getElementById("tile-list");

let tileLayout = null;
let selectedTiles = new Set();

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("error", isError);
}

function tileDisplayName(tile) {
  return tile.group_name || tile.district_name || tile.tile_id;
}

function refreshSelectedSummary() {
  const ids = [...selectedTiles];
  selectedTileCountNode.textContent = `${ids.length} selected`;
  selectedTileIdsNode.textContent = ids.length ? ids.join(", ") : "No tiles selected.";
}

function refreshNameOptions() {
  districtNameOptions.innerHTML = "";
  const names = new Set(tileLayout.district_name_options || []);

  tileLayout.tiles.forEach((tile) => {
    if (tile.district_name) {
      names.add(tile.district_name);
    }
    if (tile.group_name) {
      names.add(tile.group_name);
    }
  });

  [...names].sort().forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    districtNameOptions.appendChild(option);
  });
}

function renderTileList() {
  const query = tileSearchInput.value.trim().toLowerCase();
  tileListNode.innerHTML = "";

  tileLayout.tiles
    .filter((tile) => {
      const label = `${tile.tile_id} ${tileDisplayName(tile)} ${tile.district_name} ${tile.group_name}`.toLowerCase();
      return label.includes(query);
    })
    .forEach((tile) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "editor-area-item";
      if (selectedTiles.has(tile.tile_id)) {
        button.classList.add("active");
      }
      button.dataset.tileId = tile.tile_id;
      button.textContent = `${tile.tile_id} - ${tileDisplayName(tile)}`;
      button.addEventListener("click", () => toggleTileSelection(tile.tile_id));
      tileListNode.appendChild(button);
    });
}

function tileClassName(tile) {
  const base = ["district-tile"];
  if (selectedTiles.has(tile.tile_id)) {
    base.push("selected");
  }
  if (tile.group_name) {
    base.push("merged");
  }
  return base.join(" ");
}

function renderSvg() {
  svgNode.setAttribute("viewBox", tileLayout.svg_viewBox);
  svgNode.innerHTML = "";

  tileLayout.tiles.forEach((tile, index) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", tile.d);
    path.setAttribute("data-tile-id", tile.tile_id);
    path.setAttribute("class", tileClassName(tile));
    path.setAttribute("title", tileDisplayName(tile));
    path.style.setProperty("--tile-fill", mutedFill(index));
    path.addEventListener("click", (event) => {
      toggleTileSelection(tile.tile_id, event.ctrlKey || event.metaKey || event.shiftKey);
    });
    svgNode.appendChild(path);
  });
}

function mutedFill(index) {
  const palette = ["#d7d2c7", "#cec7ba", "#c6d1cf", "#d9d3c9", "#cfd8d2"];
  return palette[index % palette.length];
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

  const firstTile = tileLayout.tiles.find((tile) => selectedTiles.has(tile.tile_id));
  districtNameInput.value = firstTile ? firstTile.district_name || firstTile.group_name || "" : "";
}

function applyNameToSelection(name, mergeMode = false) {
  const trimmed = name.trim();
  if (!trimmed || selectedTiles.size === 0) {
    return;
  }

  tileLayout.tiles.forEach((tile) => {
    if (!selectedTiles.has(tile.tile_id)) {
      return;
    }
    tile.district_name = trimmed;
    tile.group_name = mergeMode ? trimmed : "";
  });

  if (!tileLayout.district_name_options.includes(trimmed)) {
    tileLayout.district_name_options.push(trimmed);
  }

  refreshNameOptions();
  renderSvg();
  renderTileList();
  refreshSelectedSummary();
}

async function loadTiles() {
  const response = await fetch("/api/district-tiles", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Unable to load district tile data.");
  }
  tileLayout = await response.json();
}

async function saveTiles() {
  const response = await fetch("/api/district-tiles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(tileLayout),
  });
  const payload = await response.json();
  if (!response.ok || !payload.saved) {
    throw new Error(payload.error || "Unable to save district tile data.");
  }
}

tileSearchInput.addEventListener("input", () => {
  renderTileList();
});

clearSelectionButton.addEventListener("click", () => {
  selectedTiles.clear();
  renderSvg();
  renderTileList();
  refreshSelectedSummary();
});

applyDistrictNameButton.addEventListener("click", () => {
  applyNameToSelection(districtNameInput.value, false);
  setStatus("Applied district name to selected tiles.");
});

mergeSelectionButton.addEventListener("click", () => {
  applyNameToSelection(mergeNameInput.value, true);
  setStatus("Merged selected tiles under the new district name.");
});

saveTilesButton.addEventListener("click", async () => {
  setStatus("Saving district tiles...");
  try {
    await saveTiles();
    setStatus("District tile mapping saved.");
  } catch (error) {
    setStatus(error.message, true);
  }
});

copyTilesJsonButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(tileLayout, null, 2));
    setStatus("District tile JSON copied to clipboard.");
  } catch (error) {
    setStatus("Unable to copy district tile JSON.", true);
  }
});

loadTiles()
  .then(() => {
    refreshNameOptions();
    renderSvg();
    renderTileList();
    refreshSelectedSummary();
    setStatus("District tile portal loaded.");
  })
  .catch((error) => {
    setStatus(error.message, true);
  });
