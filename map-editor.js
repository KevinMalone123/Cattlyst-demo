const editorScope = document.getElementById("editor-scope");
const offsetXInput = document.getElementById("offset-x");
const offsetYInput = document.getElementById("offset-y");
const saveButton = document.getElementById("save-layout");
const resetButton = document.getElementById("reset-scope");
const copyButton = document.getElementById("copy-json");
const statusNode = document.getElementById("editor-status");
const mapImageNode = document.getElementById("editor-map-image");
const mapAreasNode = document.getElementById("editor-map-areas");
const islandOverlayNode = document.getElementById("editor-island-overlay");
const selectedNameNode = document.getElementById("editor-selected-name");
const selectedXInput = document.getElementById("selected-x");
const selectedYInput = document.getElementById("selected-y");
const applySelectedButton = document.getElementById("apply-selected");
const areaListNode = document.getElementById("editor-area-list");
const areaSearchInput = document.getElementById("area-search");

const DEFAULT_LAYOUT = {
  scopeOffsets: {
    district: { x: 0, y: 1.2 },
    region: { x: 0, y: 1.6 },
    island: { x: 0, y: 0 },
  },
  scopes: {
    district: { areas: [] },
    region: { areas: [] },
    island: { areas: [] },
  },
};

const SCOPE_IMAGES = {
  district: "nz-map-district.svg",
  region: "nz-map-district.svg",
  island: "nz-map-district.svg",
};

const BUTTON_CLASSES = {
  district: "map-area-button map-area-dot editor-draggable",
  region: "map-area-button map-area-pill editor-draggable",
  island: "map-area-button map-area-island editor-draggable",
};

let layout = structuredClone(DEFAULT_LAYOUT);
let baselineLayout = structuredClone(DEFAULT_LAYOUT);
let selectedAreaName = null;
let activePointerId = null;

function getScope() {
  return editorScope.value;
}

function getCurrentAreas() {
  return layout.scopes[getScope()].areas;
}

function getCurrentOffset() {
  return layout.scopeOffsets[getScope()];
}

function getAreaByName(name) {
  return getCurrentAreas().find((area) => area.name === name) || null;
}

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("error", isError);
}

function setSelectedArea(name) {
  selectedAreaName = name;
  const area = getAreaByName(name);
  selectedNameNode.textContent = area ? area.name : "None";
  selectedXInput.value = area ? area.x.toFixed(1) : "";
  selectedYInput.value = area ? area.y.toFixed(1) : "";

  document.querySelectorAll(".editor-area-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.name === name);
  });
  document.querySelectorAll(".editor-draggable").forEach((button) => {
    button.classList.toggle("active", button.dataset.name === name);
  });
}

function renderAreaList() {
  const query = areaSearchInput.value.trim().toLowerCase();
  areaListNode.innerHTML = "";

  getCurrentAreas()
    .filter((area) => area.name.toLowerCase().includes(query))
    .forEach((area) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "editor-area-item";
      button.dataset.name = area.name;
      button.textContent = `${area.name} (${area.x.toFixed(1)}, ${area.y.toFixed(1)})`;
      button.addEventListener("click", () => {
        setSelectedArea(area.name);
      });
      areaListNode.appendChild(button);
    });
}

function renderMap() {
  const scope = getScope();
  const offset = getCurrentOffset();

  mapImageNode.src = SCOPE_IMAGES[scope];
  islandOverlayNode.classList.toggle("visible", scope === "island");
  offsetXInput.value = offset.x.toFixed(1);
  offsetYInput.value = offset.y.toFixed(1);

  mapAreasNode.innerHTML = "";

  getCurrentAreas().forEach((area) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASSES[scope];
    button.dataset.name = area.name;
    button.style.left = `${area.x + offset.x}%`;
    button.style.top = `${area.y + offset.y}%`;
    button.title = area.name;
    button.textContent = scope === "district" ? "" : area.name;

    button.addEventListener("pointerdown", (event) => {
      activePointerId = event.pointerId;
      button.setPointerCapture(event.pointerId);
      setSelectedArea(area.name);
    });

    button.addEventListener("pointermove", (event) => {
      if (activePointerId !== event.pointerId || selectedAreaName !== area.name) {
        return;
      }
      const rect = mapAreasNode.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 100 - offset.x;
      const y = ((event.clientY - rect.top) / rect.height) * 100 - offset.y;
      area.x = clamp(x, 0, 100);
      area.y = clamp(y, 0, 100);
      button.style.left = `${area.x + offset.x}%`;
      button.style.top = `${area.y + offset.y}%`;
      selectedXInput.value = area.x.toFixed(1);
      selectedYInput.value = area.y.toFixed(1);
      renderAreaList();
      setSelectedArea(area.name);
    });

    button.addEventListener("pointerup", (event) => {
      if (activePointerId === event.pointerId) {
        activePointerId = null;
      }
    });

    button.addEventListener("click", () => {
      setSelectedArea(area.name);
    });

    mapAreasNode.appendChild(button);
  });

  renderAreaList();
  if (!selectedAreaName || !getAreaByName(selectedAreaName)) {
    setSelectedArea(getCurrentAreas()[0]?.name || null);
  } else {
    setSelectedArea(selectedAreaName);
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

async function loadLayout() {
  const response = await fetch("/api/map-layout", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Unable to load map layout.");
  }
  layout = await response.json();
  baselineLayout = structuredClone(layout);
}

async function saveLayout() {
  const response = await fetch("/api/map-layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(layout),
  });

  const payload = await response.json();
  if (!response.ok || !payload.saved) {
    throw new Error(payload.error || "Unable to save layout.");
  }

  baselineLayout = structuredClone(layout);
}

function resetCurrentScope() {
  const scope = getScope();
  layout.scopeOffsets[scope] = structuredClone(baselineLayout.scopeOffsets[scope]);
  layout.scopes[scope].areas = structuredClone(baselineLayout.scopes[scope].areas);
  renderMap();
  setStatus(`Reset ${scope} to last saved layout.`);
}

editorScope.addEventListener("change", () => {
  renderMap();
});

areaSearchInput.addEventListener("input", () => {
  renderAreaList();
});

offsetXInput.addEventListener("change", () => {
  getCurrentOffset().x = Number(offsetXInput.value) || 0;
  renderMap();
});

offsetYInput.addEventListener("change", () => {
  getCurrentOffset().y = Number(offsetYInput.value) || 0;
  renderMap();
});

applySelectedButton.addEventListener("click", () => {
  const area = getAreaByName(selectedAreaName);
  if (!area) {
    return;
  }
  area.x = clamp(Number(selectedXInput.value) || 0, 0, 100);
  area.y = clamp(Number(selectedYInput.value) || 0, 0, 100);
  renderMap();
  setSelectedArea(area.name);
});

saveButton.addEventListener("click", async () => {
  setStatus("Saving...");
  try {
    await saveLayout();
    setStatus("Layout saved to map-layout.json.");
  } catch (error) {
    setStatus(error.message, true);
  }
});

resetButton.addEventListener("click", () => {
  resetCurrentScope();
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(layout, null, 2));
    setStatus("Layout JSON copied to clipboard.");
  } catch (error) {
    setStatus("Unable to copy layout JSON.", true);
  }
});

loadLayout()
  .then(() => {
    renderMap();
    setStatus("Loaded saved map layout.");
  })
  .catch((error) => {
    setStatus(error.message, true);
  });
