import zlib from "node:zlib";
// Link mời + mã QR của từng đội, giống web app booking (#/register/<mã đội>).
//
// QR của tài khoản Zalo cá nhân không mang được mã đội, nên QR của đội mở trang /moi/<mã> trên máy chủ:
//  - ghi 1 lượt mở (theo đội, theo máy) như bảng ref_visits của web app
//  - hiện "Bạn sắp vào Đội X – người hỗ trợ Y", sao chép sẵn câu "DK <mã> QR12345" rồi mở chat Zalo với trợ lý
//  - mã lượt "QR12345" trong câu đăng ký cho biết NMG nào đến từ lượt quét nào (web app lưu ref_device)
//
// Trang chạy trên CỔNG RIÊNG (PUBLIC_PORT), chỉ có trang mời và ảnh QR. Không mở cổng giả lập (3300) ra Internet:
// cổng đó có /api/send (giả danh bất kỳ ai) và /api/state (toàn bộ dữ liệu).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import express from "express";
import { dayOf } from "./chatlog.js";

const qrcode = createRequire(import.meta.url)("qrcode-generator");
export const VISIT_RE = /\bQR(\d{5})\b/i;
const digits = (s) => String(s || "").replace(/\D/g, "").replace(/^84/, "0");

export function createInvites({ file, store, external = false, now = () => Date.now(), logger = console }) {
  // external: trang mời là trang tĩnh ở ngoài (web-moi/, Vercel). Trang tự sinh mã lượt, máy này không thấy lượt mở
  fs.mkdirSync(path.dirname(file), { recursive: true });

  // theo mã đội, hoặc SĐT người hỗ trợ (giống findTeamByRef của web app)
  function findTeam(ref) {
    const r = String(ref || "").trim();
    if (!r) return null;
    const byCode = store.teamByCode(r);
    if (byCode) return byCode;
    const p = digits(r);
    if (p.length < 9) return null;
    return store.db.teams.find((t) => digits(store.member(t.leaderKey)?.phone) === p) || null;
  }

  function read() {
    if (!fs.existsSync(file)) return [];
    const out = [];
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!line) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        // bỏ dòng hỏng
      }
    }
    return out;
  }
  const append = (e) => {
    try {
      fs.appendFileSync(file, JSON.stringify(e) + "\n");
    } catch (err) {
      logger.error("[invite] ghi lỗi:", err.message);
    }
  };

  // một lượt mở link / quét QR -> trả mã lượt để gắn vào câu đăng ký
  function visit(team, device) {
    const id = `QR${crypto.randomInt(10000, 100000)}`;
    append({ type: "visit", id, t: now(), teamId: team.id, device: String(device || "").slice(0, 64) });
    return id;
  }

  // NMG gửi "DK ... QR12345": gắn lượt quét đó với người đăng ký
  function claim(visitId, memberKey, teamId) {
    const id = String(visitId || "").toUpperCase();
    const v = read().filter((e) => e.type === "visit" && e.id === id && e.teamId === teamId).at(-1);
    if (!v && !(external && /^QR\d{5}$/.test(id))) return false;
    append({ type: "claim", id, t: now(), teamId, memberKey });
    return true;
  }

  // since: chỉ tính lượt quét / đăng ký từ thời điểm này (0 = toàn bộ)
  function stats(teamId, since = 0) {
    const all = read().filter((e) => e.teamId === teamId && (e.t || 0) >= since);
    const visits = all.filter((e) => e.type === "visit");
    const today = dayOf(now());
    const claimed = new Map(); // memberKey -> lúc nhận
    for (const e of all) if (e.type === "claim" && !claimed.has(e.memberKey)) claimed.set(e.memberKey, e.t);
    return {
      opens: visits.length,
      devices: new Set(visits.map((v) => v.device).filter(Boolean)).size,
      today: visits.filter((v) => dayOf(v.t) === today).length,
      claimed,
    };
  }

  return { external, findTeam, visit, claim, stats, clear: () => fs.rmSync(file, { force: true }) };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// PNG đen trắng, tự mã hoá (zlib có sẵn trong Node): mỗi ô QR = scale điểm ảnh, viền margin ô
export function qrPng(text, scale = 10, margin = 4) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = (n + margin * 2) * scale;
  const raw = Buffer.alloc((size + 1) * size, 255); // mỗi dòng: 1 byte bộ lọc + size byte xám
  for (let y = 0; y < size; y++) {
    raw[y * (size + 1)] = 0;
    const r = Math.floor(y / scale) - margin;
    for (let x = 0; x < size; x++) {
      const c = Math.floor(x / scale) - margin;
      if (r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c)) raw[y * (size + 1) + 1 + x] = 0;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8 bit
  ihdr[9] = 0; // xám
  const data = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { data, width: size, height: size };
}

function qrGif(text) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const dataUrl = qr.createDataURL(8, 4);
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

const PAGE_CSS = `
:root{--bg:#f6f7f9;--card:#fff;--ink:#16181d;--muted:#5d6470;--line:#dfe3e8;--accent:#0068ff;--accent-ink:#fff;--soft:#eef4ff}
@media (prefers-color-scheme:dark){:root{--bg:#111317;--card:#1b1e24;--ink:#eceef2;--muted:#a3a9b4;--line:#2e333b;--accent:#3d8bff;--soft:#1c2a40}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:440px;margin:0 auto;padding:24px 16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px}
h1{font-size:20px;margin:0 0 4px}p{margin:8px 0}.muted{color:var(--muted);font-size:14px}
.team{background:var(--soft);border-radius:8px;padding:12px;margin:16px 0}
.msg{font:600 18px/1.4 ui-monospace,Consolas,monospace;border:1px dashed var(--line);border-radius:8px;padding:12px;text-align:center;user-select:all;word-break:break-all}
button,a.btn{display:block;width:100%;height:48px;margin-top:12px;border:0;border-radius:8px;font:600 16px system-ui,sans-serif;text-align:center;line-height:48px;text-decoration:none;cursor:pointer}
.primary{background:var(--accent);color:var(--accent-ink)}.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)!important}
ol{padding-left:20px;margin:12px 0}li{margin:4px 0}.ok{color:#1a8f4c;font-size:14px;min-height:20px;margin-top:8px}
img.qr{display:block;width:100%;max-width:320px;margin:16px auto;image-rendering:pixelated;background:#fff;border-radius:8px}`;

const page = (title, body) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body><main>${body}</main></body></html>`;

export function startInviteServer({ invites, store, port, publicUrl = "", botPhone = "", logger = console }) {
  const app = express();
  app.set("trust proxy", true); // sau Cloudflare Tunnel: lấy đúng https + tên miền
  app.disable("x-powered-by");
  const base = (req) => (publicUrl || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
  const zaloLink = botPhone ? `https://zalo.me/${digits(botPhone)}` : "";
  const leaderName = (team) => store.member(team.leaderKey)?.name || "";
  const notFound = (res) =>
    res.status(404).send(page("Không tìm thấy", `<div class="card"><h1>Link mời không đúng</h1><p class="muted">Mã không đúng hoặc đã đổi. Liên hệ người hỗ trợ để lấy link mới.</p></div>`));

  // trang NMG mở khi quét QR / bấm link mời. /moi là địa chỉ cũ, giữ cho mã QR đã in
  app.get(["/invite/:code", "/moi/:code"], (req, res) => {
    const team = invites.findTeam(req.params.code);
    if (!team) return notFound(res);
    let dev = /(?:^|;\s*)dev=([a-f0-9]{16})/.exec(req.get("cookie") || "")?.[1];
    if (!dev) {
      dev = crypto.randomBytes(8).toString("hex");
      res.cookie("dev", dev, { maxAge: 2 * 365 * 86400000, sameSite: "lax", httpOnly: true, secure: req.secure });
    }
    const vid = invites.visit(team, dev);
    const msg = `DK ${team.code} ${vid}`;
    const leader = leaderName(team);
    res.set("Cache-Control", "no-store");
    res.send(
      page(
        "Đăng ký NMG",
        `<div class="card">
  <h1>Đăng ký nhà môi giới (NMG)</h1>
  <div class="team">${leader ? `Người hỗ trợ <b>${esc(leader)}</b>` : `Mã người hỗ trợ <b>${esc(team.code)}</b>`}</div>
  <ol>
    <li>Bấm nút bên dưới: máy sẽ sao chép sẵn câu đăng ký${zaloLink ? " và mở Zalo của trợ lý" : ""}.</li>
    <li>Dán vào ô chat, gõ thêm <b>họ tên</b> và <b>số điện thoại</b>, rồi gửi.</li>
  </ol>
  <div class="msg" id="msg">${esc(msg)}</div>
  ${zaloLink ? `<button class="primary" id="go">Sao chép &amp; mở Zalo</button><button class="ghost" id="copy">Chỉ sao chép</button>` : `<button class="primary" id="copy">Sao chép câu đăng ký</button><p class="muted">Gửi câu này cho tài khoản Zalo trợ lý của công ty.</p>`}
  <div class="ok" id="ok" role="status"></div>
  <p class="muted">Ví dụ: ${esc(msg)} Nguyễn Văn An 0901234567</p>
</div>
<script>
const text = ${JSON.stringify(msg + " ")};
async function copy(){
  try { await navigator.clipboard.writeText(text); }
  catch { const t=document.createElement("textarea"); t.value=text; document.body.appendChild(t); t.select(); try{document.execCommand("copy")}catch{} t.remove(); }
  document.getElementById("ok").textContent = "Đã sao chép. Dán vào ô chat Zalo rồi gõ thêm họ tên, SĐT.";
}
document.getElementById("copy")?.addEventListener("click", copy);
document.getElementById("go")?.addEventListener("click", async () => { await copy(); location.href = ${JSON.stringify(zaloLink)}; });
</script>`
      )
    );
  });

  // ảnh QR (GIF) của link mời, để người hỗ trợ lưu và gửi qua Zalo / in ra
  app.get(["/invite/:code/qr.png", "/moi/:code/qr.png"], (req, res) => {
    const team = invites.findTeam(req.params.code);
    if (!team) return res.status(404).end();
    res.type("png").set("Cache-Control", "public, max-age=3600").send(qrPng(`${base(req)}/moi/${team.code}`).data);
  });
  app.get(["/invite/:code/qr.gif", "/moi/:code/qr.gif"], (req, res) => {
    const team = invites.findTeam(req.params.code);
    if (!team) return res.status(404).end();
    res.type("gif").set("Cache-Control", "public, max-age=3600").send(qrGif(`${base(req)}/moi/${team.code}`));
  });

  // trang QR lớn cho người hỗ trợ đưa NMG quét / in ra (không tính lượt)
  app.get("/qr/:code", (req, res) => {
    const team = invites.findTeam(req.params.code);
    if (!team) return notFound(res);
    const leader = leaderName(team);
    res.send(
      page(
        `QR mời – ${store.teamTitle(team)}`,
        `<div class="card" style="text-align:center">
  <h1>${esc(store.teamTitle(team))}</h1>
  <img class="qr" src="/invite/${esc(team.code)}/qr.gif" alt="Mã QR đăng ký NMG – ${esc(store.teamTitle(team))}">
  <p>Quét mã bằng Zalo hoặc camera để đăng ký NMG</p>
  <p class="muted">Hoặc nhắn trợ lý: DK ${esc(team.code)} &lt;họ tên&gt; &lt;SĐT&gt;</p>
</div>`
      )
    );
  });

  app.use((_req, res) => res.status(404).send("Not found"));
  return app.listen(port, () => logger.log(`[moi] Trang mời NMG (cổng công khai): http://localhost:${port}/qr/<mã người hỗ trợ>`));
}
