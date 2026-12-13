const STORAGE_KEY = "modular_iot_layout_v2";
const BROKER_URLS = [
  "wss://broker.hivemq.com:8884/mqtt",
  "ws://broker.hivemq.com:8000/mqtt",
];

// Daftar Virtual Pin V0 - V15
const VIRTUAL_PINS = Array.from({ length: 16 }, (_, i) => `V${i}`);

// Preset blok cepat (beserta default Virtual Pin)
const PRESETS = {
  suhu: { type: "sensor", title: "Pengukuran Suhu", vpin: "V0", unit: "°C", span: 1 },
  kelembapan: { type: "sensor", title: "Kelembapan Udara", vpin: "V1", unit: "%", span: 1 },
  jarak: { type: "sensor", title: "Jarak Ultrasonik", vpin: "V2", unit: "cm", span: 1 },
  tegangan: { type: "sensor", title: "Tegangan DC", vpin: "V3", unit: "V", span: 1 },
  relay: { type: "actuator", title: "Kontrol Relay 1", vpin: "V4", unit: "", span: 1 },
};

const DEFAULT_CONFIG = {
  baseTopic: "esp8266/node1",
  blocks: [
    { id: "blk-1", type: "sensor", title: "Pengukuran Suhu", vpin: "V0", unit: "°C", span: 1 },
    { id: "blk-2", type: "sensor", title: "Kelembapan Udara", vpin: "V1", unit: "%", span: 1 },
    { id: "blk-3", type: "actuator", title: "Kontrol Relay 1", vpin: "V4", unit: "", span: 1 },
  ],
};

let config = loadConfig();
let isEditMode = false;
let client = null;
let brokerIndex = 0;

// Cache nilai sensor & status aktuator berdasarkan topik penuh (<baseTopic>/<Vpin>)
const sensorCache = {};
const actuatorCache = {};

const dashboardGrid = document.getElementById("dashboard-grid");
const emptyState = document.getElementById("empty-state");
const editorPanel = document.getElementById("editor-panel");
const btnToggleEdit = document.getElementById("btn-toggle-edit");
const baseTopicInput = document.getElementById("base-topic");
const blockTypeSelect = document.getElementById("block-type");
const blockUnitInput = document.getElementById("block-unit");
const blockVpinSelect = document.getElementById("block-vpin");
const presetVpinSelect = document.getElementById("preset-vpin");

baseTopicInput.value = config.baseTopic;

function normalizeVpin(vpin) {
  const clean = String(vpin || "V0").trim().toUpperCase();
  if (/^V\d+$/.test(clean)) return clean;
  if (/^\d+$/.test(clean)) return `V${clean}`;
  return "V0";
}

function populateVpinSelectors() {
  const optionsHtml = VIRTUAL_PINS.map((pin) => `<option value="${pin}">${pin}</option>`).join("");
  if (blockVpinSelect) {
    blockVpinSelect.innerHTML = optionsHtml;
    blockVpinSelect.value = "V0";
  }
  if (presetVpinSelect) {
    presetVpinSelect.innerHTML = optionsHtml;
    presetVpinSelect.value = "V0";
  }
}

function renderVpinOptionsForCard(selectedVpin) {
  const norm = normalizeVpin(selectedVpin);
  return VIRTUAL_PINS.map(
    (pin) => `<option value="${pin}" ${pin === norm ? "selected" : ""}>${pin}</option>`
  ).join("");
}

function loadConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return structuredClone(DEFAULT_CONFIG);
    const parsed = JSON.parse(saved);
    const blocks = Array.isArray(parsed.blocks)
      ? parsed.blocks.map((b, idx) => ({
          ...b,
          vpin: normalizeVpin(b.vpin || b.subtopic || `V${idx}`),
        }))
      : structuredClone(DEFAULT_CONFIG.blocks);

    return {
      baseTopic: (parsed.baseTopic || DEFAULT_CONFIG.baseTopic).replace(/\/+$/, ""),
      blocks,
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

function saveConfig() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

function getFullTopic(vpinOrSubtopic) {
  const cleanPin = normalizeVpin(vpinOrSubtopic);
  return `${config.baseTopic}/${cleanPin}`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Render semua blok pada grid
function renderGrid() {
  dashboardGrid.innerHTML = "";
  dashboardGrid.classList.toggle("edit-mode", isEditMode);

  if (config.blocks.length === 0) {
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  config.blocks.forEach((block, index) => {
    const vpin = normalizeVpin(block.vpin);
    const fullTopic = getFullTopic(vpin);
    const card = document.createElement("article");
    card.className = `widget-card span-${block.span || 1}`;

    const editBarHtml = isEditMode
      ? `
        <div class="widget-edit-bar">
          <div class="move-controls">
            <button type="button" class="btn-icon" data-action="left" data-idx="${index}" title="Geser Kiri">◀</button>
            <button type="button" class="btn-icon" data-action="right" data-idx="${index}" title="Geser Kanan">▶</button>
            <button type="button" class="btn-icon" data-action="resize" data-idx="${index}" title="Ubah Lebar Kolom">
              Lebar: ${block.span || 1}x
            </button>
            <select class="card-vpin-select" data-vpin-idx="${index}" title="Pilih Virtual Pin">
              ${renderVpinOptionsForCard(vpin)}
            </select>
          </div>
          <button type="button" class="btn-remove" data-action="delete" data-idx="${index}" title="Hapus Blok">
            ✕ Hapus
          </button>
        </div>
      `
      : "";

    let contentHtml = "";
    if (block.type === "sensor") {
      const cached = sensorCache[fullTopic] || { value: "--", time: "Menunggu data..." };
      contentHtml = `
        <div class="widget-body">
          <span class="vpin-badge">${escapeHtml(vpin)}</span>
          <h3 class="widget-title">${escapeHtml(block.title)}</h3>
          <div class="widget-value">
            <span id="val-${block.id}">${escapeHtml(cached.value)}</span>
            <span class="widget-unit">${escapeHtml(block.unit || "")}</span>
          </div>
          <p class="widget-meta" id="time-${block.id}">${escapeHtml(cached.time)}</p>
          <p class="widget-meta">Topic: <code>${escapeHtml(fullTopic)}</code></p>
        </div>
      `;
    } else {
      const isOn = Boolean(actuatorCache[fullTopic]);
      contentHtml = `
        <div class="widget-body">
          <span class="vpin-badge">${escapeHtml(vpin)}</span>
          <h3 class="widget-title">${escapeHtml(block.title)}</h3>
          <label class="switch" for="sw-${block.id}">
            <input type="checkbox" id="sw-${block.id}" ${isOn ? "checked" : ""} />
            <span class="slider"></span>
          </label>
          <p class="actuator-label" id="st-${block.id}">${isOn ? "NYALA" : "MATI"}</p>
          <p class="widget-meta">Topic: <code>${escapeHtml(fullTopic)}</code></p>
        </div>
      `;
    }

    card.innerHTML = editBarHtml + contentHtml;
    dashboardGrid.appendChild(card);

    // Event sakelar jika blok aktuator
    if (block.type === "actuator") {
      const sw = card.querySelector(`#sw-${block.id}`);
      sw.addEventListener("change", (e) => {
        const checked = e.target.checked;
        actuatorCache[fullTopic] = checked;
        document.getElementById(`st-${block.id}`).textContent = checked ? "NYALA" : "MATI";
        if (client && client.connected) {
          client.publish(fullTopic, checked ? "ON" : "OFF", { retain: true });
        }
      });
    }
  });

  // Pasang event tombol edit per kartu
  dashboardGrid.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.getAttribute("data-action");
      const idx = Number(btn.getAttribute("data-idx"));
      handleBlockAction(action, idx);
    });
  });

  // Pasang event ganti Virtual Pin pada kartu saat Mode Edit
  dashboardGrid.querySelectorAll("[data-vpin-idx]").forEach((sel) => {
    sel.addEventListener("change", (e) => {
      const idx = Number(sel.getAttribute("data-vpin-idx"));
      config.blocks[idx].vpin = normalizeVpin(e.target.value);
      saveConfig();
      renderGrid();
      subscribeTopics();
    });
  });
}

function handleBlockAction(action, idx) {
  if (action === "delete") {
    config.blocks.splice(idx, 1);
  } else if (action === "left" && idx > 0) {
    [config.blocks[idx - 1], config.blocks[idx]] = [config.blocks[idx], config.blocks[idx - 1]];
  } else if (action === "right" && idx < config.blocks.length - 1) {
    [config.blocks[idx + 1], config.blocks[idx]] = [config.blocks[idx], config.blocks[idx + 1]];
  } else if (action === "resize") {
    const currentSpan = config.blocks[idx].span || 1;
    config.blocks[idx].span = currentSpan >= 3 ? 1 : currentSpan + 1;
  }

  saveConfig();
  renderGrid();
  subscribeTopics();
}

function addBlock(blockData) {
  config.blocks.push({
    id: "blk-" + Date.now() + "-" + Math.floor(Math.random() * 100),
    ...blockData,
    vpin: normalizeVpin(blockData.vpin),
  });
  saveConfig();
  renderGrid();
  subscribeTopics();
}

// Toggle Mode Edit Layout
btnToggleEdit.addEventListener("click", () => {
  isEditMode = !isEditMode;
  editorPanel.classList.toggle("hidden", !isEditMode);
  btnToggleEdit.classList.toggle("active", isEditMode);
  btnToggleEdit.textContent = isEditMode ? "✓ Selesai Edit" : "✎ Edit Layout";
  renderGrid();
});

// Tambah cepat dari preset memakai Virtual Pin terpilih
document.querySelectorAll("[data-preset]").forEach((chip) => {
  chip.addEventListener("click", () => {
    const key = chip.getAttribute("data-preset");
    if (PRESETS[key]) {
      const selectedPin = presetVpinSelect ? normalizeVpin(presetVpinSelect.value) : PRESETS[key].vpin;
      addBlock({
        ...PRESETS[key],
        vpin: selectedPin,
      });
    }
  });
});

// Sembunyikan input satuan jika memilih Aktuator
blockTypeSelect.addEventListener("change", () => {
  blockUnitInput.style.display = blockTypeSelect.value === "sensor" ? "block" : "none";
});

// Tambah blok kustom dari form (menggantikan subtopic bebas dengan Virtual Pin)
document.getElementById("custom-block-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const type = blockTypeSelect.value;
  const vpin = blockVpinSelect ? normalizeVpin(blockVpinSelect.value) : "V0";
  const title = document.getElementById("block-title").value.trim();
  const unit = type === "sensor" ? blockUnitInput.value.trim() : "";
  const span = Number(document.getElementById("block-span").value) || 1;

  if (!title) return;

  addBlock({ type, vpin, title, unit, span });

  document.getElementById("block-title").value = "";
});

// Simpan Base Topic
document.getElementById("btn-save-topic").addEventListener("click", () => {
  const clean = baseTopicInput.value.trim().replace(/^\/+|\/+$/g, "");
  if (!clean) return;
  config.baseTopic = clean;
  saveConfig();
  renderGrid();
  connectMqtt();
});

// Reset Layout Default
document.getElementById("btn-reset-layout").addEventListener("click", () => {
  config = structuredClone(DEFAULT_CONFIG);
  baseTopicInput.value = config.baseTopic;
  saveConfig();
  renderGrid();
  connectMqtt();
});

// Koneksi MQTT Real-Time
function setConnectionBadge(connected, label) {
  document.getElementById("status-dot").className = connected ? "dot connected" : "dot disconnected";
  document.getElementById("status-text").textContent = label;
}

function subscribeTopics() {
  if (!client || !client.connected) return;
  const topics = [...new Set(config.blocks.map((b) => getFullTopic(b.vpin)))];
  if (topics.length > 0) {
    client.subscribe(topics);
  }
}

function connectMqtt() {
  if (typeof mqtt === "undefined") {
    setConnectionBadge(false, "Library MQTT gagal dimuat");
    return;
  }

  if (client) client.end(true);

  const url = BROKER_URLS[brokerIndex % BROKER_URLS.length];
  setConnectionBadge(false, "Menghubungkan...");

  client = mqtt.connect(url, {
    clientId: "iot_modular_" + Math.random().toString(16).slice(2, 10),
    clean: true,
    connectTimeout: 5000,
    reconnectPeriod: 4000,
  });

  client.on("connect", () => {
    setConnectionBadge(true, "Terhubung (Online)");
    subscribeTopics();
  });

  client.on("close", () => {
    setConnectionBadge(false, "Terputus");
    brokerIndex += 1;
  });

  client.on("message", (topic, message) => {
    const payload = message.toString().trim();
    const timeText = "Update: " + new Date().toLocaleTimeString("id-ID");

    config.blocks.forEach((block) => {
      if (getFullTopic(block.vpin) !== topic) return;

      if (block.type === "sensor") {
        sensorCache[topic] = { value: payload, time: timeText };
        const valEl = document.getElementById(`val-${block.id}`);
        const timeEl = document.getElementById(`time-${block.id}`);
        if (valEl) valEl.textContent = payload;
        if (timeEl) timeEl.textContent = timeText;
      } else if (block.type === "actuator") {
        const upper = payload.toUpperCase();
        if (["ON", "OFF", "1", "0"].includes(upper)) {
          const isOn = upper === "ON" || upper === "1";
          actuatorCache[topic] = isOn;
          const swEl = document.getElementById(`sw-${block.id}`);
          const stEl = document.getElementById(`st-${block.id}`);
          if (swEl) swEl.checked = isOn;
          if (stEl) stEl.textContent = isOn ? "NYALA" : "MATI";
        }
      }
    });
  });
}

// Inisialisasi awal
populateVpinSelectors();
renderGrid();
connectMqtt();
