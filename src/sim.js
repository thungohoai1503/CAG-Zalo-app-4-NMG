import fs from "node:fs";
// Kênh GIẢ LẬP: mỗi "người" là một khung chat trên trình duyệt, đi qua đúng lõi như Zalo thật.
import express from "express";
import { mountAdmin } from "./admin.js";
import { localGate } from "./local-gate.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BOOT = Date.now(); // mã lần khởi động máy chủ

export function createSimAdapter() {
  const logs = new Map(); // userId -> [{ id, dir, text, ts }]
  let seq = 0;
  const push = (userId, dir, text, img = null) => {
    const list = logs.get(userId) || [];
    list.push({ id: ++seq, dir, text, ts: Date.now(), ...(img ? { img } : {}) });
    logs.set(userId, list.slice(-200));
  };
  return {
    name: "sim",
    rich: true, // giao diện tự đổi dấu đánh kiểu chữ thành HTML
    logs,
    push,
    clear: () => logs.clear(),
    async sendUser(userId, text) {
      push(String(userId), "out", text);
    },
    // ảnh hiện ngay trong khung chat giả lập
    async sendImage(userId, image, caption = "") {
      const mime = /png/i.test(image.filename || image.mime || "") ? "image/png" : "image/jpeg";
      push(String(userId), "out", caption, `data:${mime};base64,${Buffer.from(image.data).toString("base64")}`);
    },
  };
}

export function startSimServer({ core, store, sim, ai, port, bank = {}, invite = {}, zalo = null, admin = null }) {
  const app = express();
  app.use(localGate({ adminPassword: admin?.password })); // chỉ máy này; trừ tin ngân hàng (có khoá) và trang quản trị (có mật khẩu)
  app.use(express.json({ limit: "12mb" })); // ảnh gửi từ khung chat giả lập
  app.use(express.text({ type: "text/*" }));
  app.set("port", port);
  // trang admin xem hội thoại / gia nhập đội (có mật khẩu hoặc chỉ máy này), đặt trước trang tĩnh
  if (admin) mountAdmin(app, { store, core, ...admin });
  app.use(express.static(path.join(here, "..", "public")));

  // đăng nhập Zalo trợ lý: quét QR tại http://localhost:<PORT>/zalo
  app.get("/zalo/status", (_req, res) => res.json(zalo ? zalo.status : { state: "off", note: "Chưa bật (ZALO_ENABLED=1 trong .env)" }));
  app.get("/zalo/qr.png", (_req, res) => {
    const f = zalo?.qrPath;
    if (!f || !fs.existsSync(f)) return res.status(404).end();
    res.set("Cache-Control", "no-store").sendFile(f);
  });
  app.get("/zalo", (_req, res) =>
    res.type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Đăng nhập Zalo trợ lý</title>
<style>body{font:16px system-ui,sans-serif;margin:0;padding:24px 16px;background:#f5f6f8;color:#1c2430;text-align:center}main{max-width:420px;margin:auto;background:#fff;border:1px solid #e1e4ea;border-radius:12px;padding:24px}
img{width:280px;max-width:100%;image-rendering:pixelated;margin:16px auto;display:none}#s{font-weight:600}#n{color:#5b6472;margin-top:6px}</style>
<main><h2 style="margin:0 0 8px">Đăng nhập Zalo trợ lý</h2><div id="s">…</div><div id="n"></div><img id="q" alt="Mã QR đăng nhập Zalo">
<p style="color:#5b6472;font-size:14px">Dùng Zalo trên điện thoại của <b>số trợ lý</b>: Cá nhân → biểu tượng quét mã (góc trên) → quét mã này → Đăng nhập.</p></main>
<script>const L={off:"Chưa bật Zalo",starting:"Đang tạo mã QR…",qr:"Quét mã QR bên dưới",scanned:"Đã quét",online:"✅ Đã kết nối",closed:"⚠️ Mất kết nối",reconnecting:"🔄 Đang tự nối lại"};
async function tick(){try{const s=await fetch("/zalo/status").then(r=>r.json());document.getElementById("s").textContent=L[s.state]||s.state;
document.getElementById("n").textContent=(s.name?s.name+" · ":"")+(s.note||"");const q=document.getElementById("q");
if(s.state==="qr"){q.src="/zalo/qr.png?t="+s.at;q.style.display="block"}else q.style.display="none"}catch{}}tick();setInterval(tick,2000);</script>`)
  );

  app.post("/api/send", async (req, res) => {
    const { userId, name, text = "", imageBase64 = "" } = req.body || {};
    const m = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/i.exec(imageBase64);
    if (!userId || (!text && !m)) return res.status(400).json({ error: "Thiếu userId, text hoặc ảnh" });
    const image = m ? { data: Buffer.from(m[2], "base64"), mime: m[1] } : null;
    sim.push(String(userId), "in", text || (image ? "" : text), m ? imageBase64 : null);
    try {
      await core.handle({ channel: "sim", userId: String(userId), displayName: name, text, image, reply: (t) => sim.sendUser(userId, t) });
      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/log", (req, res) => {
    const since = Number(req.query.since || 0);
    // _boot: mã lần khởi động; trang thấy mã đổi (máy chủ vừa chạy lại, số thứ tự tin đếm lại) thì tự tải lại
    const out = { _boot: BOOT };
    for (const [userId, list] of sim.logs) out[userId] = list.filter((m) => m.id > since);
    res.json(out);
  });

  app.get("/api/state", (req, res) => {
    const db = store.db;
    res.json({
      inviteBase: invite.publicUrl || (invite.port ? `${req.protocol}://${req.hostname}:${invite.port}` : ""),
      aiMode: ai.mode,
      model: ai.model,
      realZalo: !bank.allowSim,
      teams: db.teams.map((t) => ({
        ...t,
        name: store.teamTitle(t),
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

  // xoá hết rồi dựng dữ liệu mẫu: chỉ khi chưa chạy Zalo thật, tránh bấm nhầm mất NMG và giỏ hàng thật
  app.post("/api/seed", (_req, res) => {
    if (!bank.allowSim) return res.status(403).json({ error: "Đang chạy Zalo thật, không dựng dữ liệu mẫu được" });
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
