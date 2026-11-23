// Kênh GIẢ LẬP: mỗi "người" là một khung chat trên trình duyệt, đi qua đúng lõi như Zalo thật.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createSimAdapter() {
  const logs = new Map(); // userId -> [{ id, dir, text, ts }]
  let seq = 0;
  const push = (userId, dir, text) => {
    const list = logs.get(userId) || [];
    list.push({ id: ++seq, dir, text, ts: Date.now() });
    logs.set(userId, list.slice(-200));
  };
  return {
    name: "sim",
    logs,
    push,
    clear: () => logs.clear(),
    async sendUser(userId, text) {
      push(String(userId), "out", text);
    },
  };
}

export function startSimServer({ core, store, sim, ai, port, bank = {}, invite = {} }) {
  const app = express();
  app.use(express.json());
  app.use(express.text({ type: "text/*" }));
  app.use(express.static(path.join(here, "..", "public")));

  app.post("/api/send", async (req, res) => {
    const { userId, name, text } = req.body || {};
    if (!userId || !text) return res.status(400).json({ error: "Thiếu userId hoặc text" });
    sim.push(String(userId), "in", text);
    try {
      await core.handle({ channel: "sim", userId: String(userId), displayName: name, text, reply: (t) => sim.sendUser(userId, t) });
      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/log", (req, res) => {
    const since = Number(req.query.since || 0);
    const out = {};
    for (const [userId, list] of sim.logs) out[userId] = list.filter((m) => m.id > since);
    res.json(out);
  });

  app.get("/api/state", (req, res) => {
    const db = store.db;
    res.json({
      inviteBase: invite.publicUrl || (invite.port ? `${req.protocol}://${req.hostname}:${invite.port}` : ""),
      aiMode: ai.mode,
      model: ai.model,
      teams: db.teams.map((t) => ({
        ...t,
        leader: store.member(t.leaderKey),
        members: db.members.filter((m) => m.teamId === t.id && m.role === "ctv"),
      })),
      members: db.members,
      questions: db.questions.slice(-30).reverse(),
      invites: db.invites.filter((i) => !i.usedBy),
      units: db.units,
      bookings: db.bookings.slice(-30).reverse(),
      bankTx: db.bankTx.slice(-10).reverse(),
    });
  });

  // Điện thoại giữ tài khoản chuyển tin ngân hàng tới đây. Bắt buộc có khoá BANK_TOKEN.
  // Nhận JSON {text|content|message|body, from|sender} hoặc text thuần; khoá qua header X-Token hoặc ?token=
  app.post("/api/bank", async (req, res) => {
    const token = req.get("x-token") || req.query.token;
    if (!bank.token || token !== bank.token) return res.status(401).json({ error: "Sai hoặc thiếu khoá" });
    const b = typeof req.body === "string" ? { text: req.body } : req.body || {};
    let text = b.text || b.message || b.body || b.msg || b.content || "";
    // dạng JSON có sẵn số tiền (dịch vụ webhook ngân hàng): { amount|transferAmount, content|description, transferType }
    const amt = Number(b.amount ?? b.transferAmount);
    if (amt > 0 && b.transferType !== "out" && !b.text) text = `+${amt} ND: ${b.content || b.description || ""}`;
    const from = String(b.from || b.sender || b.title || req.query.from || "");
    try {
      const r = await core.bankMessage({ text: String(text), from }, { senders: bank.senders });
      // in ra tin bị bỏ qua để chỉnh bộ đọc theo đúng mẫu tin của ngân hàng (chỉ hiện trên máy chạy)
      if (!r.ok) console.log(`[bank] bỏ qua (${r.reason}) từ "${from}": ${String(text).slice(0, 300)}`);
      res.json({ ok: r.ok, reason: r.reason, tx: r.tx && { id: r.tx.id, status: r.tx.status, bookingId: r.tx.bookingId } });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  // Nút giả lập tin ngân hàng trên trang. Tự tắt khi chạy Zalo thật.
  app.post("/api/sim-bank", async (req, res) => {
    if (!bank.allowSim) return res.status(403).json({ error: "Đã tắt giả lập tin ngân hàng" });
    const r = await core.bankMessage({ text: String(req.body?.text || ""), from: "giả lập" });
    res.json({ ok: r.ok, reason: r.reason, tx: r.tx && { id: r.tx.id, status: r.tx.status, bookingId: r.tx.bookingId } });
  });

  app.post("/api/seed", (_req, res) => {
    core.seedDemo("sim");
    sim.clear();
    res.json({ ok: true });
  });

  app.post("/api/reload-knowledge", (_req, res) => {
    ai.reload();
    res.json({ ok: true });
  });

  return app.listen(port, () => console.log(`[sim] Giả lập chat: http://localhost:${port}`));
}
