// server.js
import express from "express";
import http from "http";
import { WebSocketServer } from "ws";

const app = express();
app.use(express.json({ limit: "1mb" }));

// ====== CONFIG (env) ======
const PORT = process.env.PORT || 3000;

// Token, který musí posílat StreamElements widget (Authorization: Bearer ...)
const STREAMELEMENTS_TOKEN = process.env.STREAMELEMENTS_TOKEN || "";

// Timer nastavení
const INITIAL_TIME_SECONDS = parseInt(process.env.INITIAL_TIME_SECONDS || "3600", 10); // 1h
const ADD_PER_SUB_SECONDS = parseInt(process.env.ADD_PER_SUB_SECONDS || "60", 10);     // +60s za sub
const ADD_PER_GIFT_SUB_SECONDS = parseInt(
  process.env.ADD_PER_GIFT_SUB_SECONDS || String(ADD_PER_SUB_SECONDS),
  10
);

// Volitelně: tip/cheer převod (pokud nechceš přičítat čas, nech 0)
const ADD_PER_100_BITS_SECONDS = parseInt(process.env.ADD_PER_100_BITS_SECONDS || "0", 10);
const ADD_PER_1_CURRENCY_SECONDS = parseInt(process.env.ADD_PER_1_CURRENCY_SECONDS || "0", 10);

// ====== STATE ======
let secondsLeft = INITIAL_TIME_SECONDS;
let isRunning = true;

// Staty (jen info pro overlay)
let stats = {
  subsTotal: 0,
  giftedSubsTotal: 0,
  tipsTotal: 0,
  cheersTotal: 0,
  lastEvent: null,
  updatedAt: Date.now(),
};

// ====== Helpers ======
function clampNonNeg(n) {
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function nowState() {
  return {
    kind: "state",
    secondsLeft,
    isRunning,
    stats,
    serverTime: Date.now(),
  };
}

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  wss.clients.forEach((c) => {
    if (c.readyState === 1) c.send(msg);
  });
}

function applyAddSeconds(add, reason) {
  add = clampNonNeg(add);
  if (add <= 0) return;

  secondsLeft = clampNonNeg(secondsLeft + add);
  stats.updatedAt = Date.now();
  stats.lastEvent = { ...reason, addedSeconds: add, at: Date.now() };
  broadcast(nowState());
}

// ====== HTTP endpoints ======
app.get("/health", (req, res) => res.status(200).send("ok"));

// StreamElements -> backend
app.post("/api/streamelements", (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";

  if (!STREAMELEMENTS_TOKEN || token !== STREAMELEMENTS_TOKEN) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const body = req.body || {};

  try {
    if (body.kind === "event") {
      const listener = body.listener;
      const ev = body.event || {};

      // StreamElements: subscriber-latest, tip-latest, cheer-latest
      if (listener === "subscriber-latest") {
        const amount = parseInt(ev.amount || "1", 10) || 1;
        const isGift = !!ev.isGift || !!ev.gifted || ev.type === "gift";

        if (isGift && amount > 0) {
          stats.giftedSubsTotal += amount;
          stats.subsTotal += amount;
          applyAddSeconds(amount * ADD_PER_GIFT_SUB_SECONDS, {
            type: "gift_sub",
            amount,
            name: ev.name || ev.displayName || null,
          });
        } else {
          stats.subsTotal += 1;
          applyAddSeconds(ADD_PER_SUB_SECONDS, {
            type: "sub",
            amount: 1,
            name: ev.name || ev.displayName || null,
          });
        }
      }

      if (listener === "cheer-latest") {
        const bits = parseInt(ev.amount || ev.bits || "0", 10) || 0;
        stats.cheersTotal += bits;

        if (ADD_PER_100_BITS_SECONDS > 0 && bits > 0) {
          const add = Math.floor(bits / 100) * ADD_PER_100_BITS_SECONDS;
          applyAddSeconds(add, {
            type: "cheer",
            amount: bits,
            name: ev.name || ev.displayName || null,
          });
        } else {
          stats.updatedAt = Date.now();
          stats.lastEvent = { type: "cheer", amount: bits, at: Date.now() };
          broadcast(nowState());
        }
      }

      if (listener === "tip-latest") {
        const tip = parseFloat(ev.amount || "0") || 0;
        stats.tipsTotal += tip;

        if (ADD_PER_1_CURRENCY_SECONDS > 0 && tip > 0) {
          const add = Math.floor(tip * ADD_PER_1_CURRENCY_SECONDS);
          applyAddSeconds(add, {
            type: "tip",
            amount: tip,
            currency: ev.currency || null,
            name: ev.name || ev.displayName || null,
          });
        } else {
          stats.updatedAt = Date.now();
          stats.lastEvent = { type: "tip", amount: tip, at: Date.now() };
          broadcast(nowState());
        }
      }

      return res.json({ ok: true });
    }

    if (body.kind === "session") {
      stats.updatedAt = Date.now();
      stats.lastEvent = { type: "session_update", at: Date.now() };
      broadcast(nowState());
      return res.json({ ok: true });
    }

    return res.json({ ok: true });
  } catch (e) {
    return res.status(400).json({ ok: false, error: "Bad request" });
  }
});

// ====== Server + WebSocket ======
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  ws.send(JSON.stringify(nowState()));
});

// TICK: každý 1s odečti
setInterval(() => {
  if (!isRunning) return;
  if (secondsLeft <= 0) return;

  secondsLeft = clampNonNeg(secondsLeft - 1);
  stats.updatedAt = Date.now();
  broadcast(nowState());
}, 1000);

server.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});
