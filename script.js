const isHttps = window.location.protocol === "https:";
const BROKER_URLS = isHttps
  ? ["wss://broker.hivemq.com:8884/mqtt"]
  : ["wss://broker.hivemq.com:8884/mqtt", "ws://broker.hivemq.com:8000/mqtt"];

function getInitialBaseTopic() {
  const params = new URLSearchParams(window.location.search);
  const urlTopic = params.get("topic");
  if (urlTopic && urlTopic.trim()) {
    return urlTopic.trim().replace(/^\/+|\/+$/g, "");
  }
  return localStorage.getItem("suhu_lembap_base_topic") || "esp8266/node1";
}

let baseTopic = getInitialBaseTopic();
let client = null;
let brokerIndex = 0;

const baseTopicInput = document.getElementById("base-topic");
const suhuTopicEl = document.getElementById("suhu-topic");
const lembapTopicEl = document.getElementById("lembap-topic");
const suhuValEl = document.getElementById("suhu-val");
const lembapValEl = document.getElementById("lembap-val");
const suhuTimeEl = document.getElementById("suhu-time");
const lembapTimeEl = document.getElementById("lembap-time");
const btnCopyLink = document.getElementById("btn-copy-link");

baseTopicInput.value = baseTopic;

function getTopics() {
  return {
    suhu: `${baseTopic}/suhu`,
    kelembapan: `${baseTopic}/kelembapan`,
  };
}

function updateTopicLabels() {
  const topics = getTopics();
  suhuTopicEl.textContent = topics.suhu;
  lembapTopicEl.textContent = topics.kelembapan;
}

function setStatus(connected, text) {
  document.getElementById("status-dot").className = connected ? "dot connected" : "dot disconnected";
  document.getElementById("status-text").textContent = text;
}

function connectMqtt() {
  if (typeof mqtt === "undefined") {
    setStatus(false, "Library MQTT gagal dimuat");
    return;
  }

  if (client) {
    client.end(true);
  }

  updateTopicLabels();
  const topics = getTopics();
  const url = BROKER_URLS[brokerIndex % BROKER_URLS.length];
  setStatus(false, "Menghubungkan...");

  client = mqtt.connect(url, {
    clientId: "suhu_lembap_" + Math.random().toString(16).slice(2, 10),
    clean: true,
    connectTimeout: 5000,
    reconnectPeriod: 4000,
  });

  client.on("connect", () => {
    setStatus(true, "Terhubung (Online)");
    client.subscribe([topics.suhu, topics.kelembapan]);
  });

  client.on("close", () => {
    setStatus(false, "Terputus");
    if (!isHttps) {
      brokerIndex += 1;
    }
  });

  client.on("message", (topic, message) => {
    const payload = message.toString().trim();
    const nowText = "Update: " + new Date().toLocaleTimeString("id-ID");
    const activeTopics = getTopics();

    if (topic === activeTopics.suhu) {
      suhuValEl.textContent = payload;
      suhuTimeEl.textContent = nowText;
    } else if (topic === activeTopics.kelembapan) {
      lembapValEl.textContent = payload;
      lembapTimeEl.textContent = nowText;
    }
  });
}

document.getElementById("btn-apply").addEventListener("click", () => {
  const cleaned = baseTopicInput.value.trim().replace(/^\/+|\/+$/g, "");
  if (!cleaned) return;
  baseTopic = cleaned;
  localStorage.setItem("suhu_lembap_base_topic", baseTopic);

  const url = new URL(window.location.href);
  url.searchParams.set("topic", baseTopic);
  window.history.replaceState({}, "", url.toString());

  suhuValEl.textContent = "--";
  lembapValEl.textContent = "--";
  suhuTimeEl.textContent = "Menunggu data...";
  lembapTimeEl.textContent = "Menunggu data...";
  connectMqtt();
});

btnCopyLink.addEventListener("click", async () => {
  const shareUrl = new URL(window.location.href);
  shareUrl.searchParams.set("topic", baseTopic);
  try {
    await navigator.clipboard.writeText(shareUrl.toString());
    btnCopyLink.textContent = "Tersalin!";
    setTimeout(() => {
      btnCopyLink.textContent = "Salin Link";
    }, 1500);
  } catch {
    prompt("Salin link berikut:", shareUrl.toString());
  }
});

connectMqtt();
