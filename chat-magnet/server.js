// Máy chủ chạy thử trang chat Magnet, với Zalo giả. Không cần cài gì thêm:
//   node chat-magnet/server.js        rồi mở các link in ra màn hình
// Tách hẳn khỏi bot đang chạy: cổng riêng, dữ liệu riêng (data/chat-magnet.json).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createCore, Denied } from "./core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const CODE_MS = 24 * 3600e3, SESSION_MS = 30 * 24 * 3600e3;

export function start({ port = 3400, host = "127.0.0.1", file = null, agents, rule, now = Date.now, tickMs = 5000 } = {}) {
  const saved = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  let core, dirty = null;
  const staff = new Set(), buyers = new Set();
  const save = () => { if (file) dirty ??= setTimeout(() => { dirty = null; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", JSON.stringify(core.db)); fs.renameSync(file + ".tmp", file); }, 300); };
  const write = (res, d) => res.write(`data: ${JSON.stringify(d)}\n\n`);
  // mỗi người chỉ nhận đúng phần mình được xem; mất quyền thì nhận row: null
  function onChange(id) {
    save();
    for (const s of staff) {
      const row = id ? core.row(s.v, id) : null, had = s.has.has(id);
      const base = { me: core.me(s.v), ...(s.v.role === "manager" ? { team: core.team(s.v) } : {}) };
      if (!row && !had) { if (!id || s.v.role === "manager") write(s.res, base); continue; }
      write(s.res, { ...base, id, row, msgs: row ? core.fresh(s.v, id, had ? s.seq : 0) : [] });
      if (row) s.has.add(id); else s.has.delete(id);
    }
    for (const s of staff) s.seq = core.db.seq;
    for (const b of buyers) if (id && b.zid === core.zidOf(id)) write(b.res, core.customerView(b.zid));
  }
  core = createCore({ state: saved, now, rule, onChange });
  if (!core.db.agents.length) core.db.agents.push(...agents);
  core.db.sessions ||= {};

  // link đăng nhập dùng một lần; máy đã đăng nhập thì giữ 30 ngày. Gửi lại link cho người khác là vô hiệu.
  const codes = new Map();
  const loginLink = (id) => { const c = crypto.randomBytes(18).toString("base64url"); codes.set(hash(c), { id, until: Date.now() + CODE_MS }); return `/vao/${c}`; };
  function viewer(req) {
    const t = /(?:^|;\s*)mg=([\w-]+)/.exec(req.headers.cookie || "")?.[1];
    const s = t && core.db.sessions[hash(t)];
    const v = s && s.until > Date.now() && core.agent(s.id);
    return v && !v.off ? v : null;
  }
  const FILES = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/app.css": ["app.css", "text/css"], "/gia-zalo": ["gia-zalo.html", "text/html"] };
  const cache = {};
  for (const [u, [f, type]] of Object.entries(FILES)) { const raw = fs.readFileSync(path.join(here, "public", f)); cache[u] = { gz: zlib.gzipSync(raw, { level: 9 }), type, etag: `"${hash(raw).slice(0, 16)}"` }; }
  const json = (res, code, d) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(d)); };
  const body = (req) => new Promise((ok, no) => {
    // bắt buộc JSON: trang web lạ không gửi hộ được
    if (!/^application\/json/.test(req.headers["content-type"] || "")) return no(new Error("Sai định dạng."));
    let s = ""; req.setEncoding("utf8");
    req.on("data", (d) => { s += d; if (s.length > 20000) { no(new Error("Tin quá dài.")); req.destroy(); } });
    req.on("end", () => { try { const d = JSON.parse(s); d && typeof d === "object" ? ok(d) : no(new Error("Sai định dạng.")); } catch { no(new Error("Sai định dạng.")); } });
  });
  const stream = (req, res, set, s) => { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" }); set.add(s); req.on("close", () => set.delete(s)); };
  const DO = {
    send: (v, d) => core.send(v, d.id, d.text), note: (v, d) => core.note(v, d.id, d.text), transfer: (v, d) => core.transfer(v, d.id, d.to, d.reason),
    mark: (v, d) => core.mark(v, d.id, d.what, d.text), unlock: (v, d) => core.unlock(v, d.agent), busy: (v, d) => core.busy(v, d.on),
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x"), p = url.pathname;
    res.setHeader("x-content-type-options", "nosniff"); res.setHeader("referrer-policy", "no-referrer"); res.setHeader("x-frame-options", "DENY");
    try {
      if (req.method === "GET" && Object.hasOwn(cache, p)) {
        const f = cache[p];
        if (req.headers["if-none-match"] === f.etag) { res.writeHead(304, { etag: f.etag }); return res.end(); }
        res.writeHead(200, { "content-type": `${f.type}; charset=utf-8`, "content-encoding": "gzip", etag: f.etag, "cache-control": "no-cache" });
        return res.end(f.gz);
      }
      if (req.method === "GET" && p.startsWith("/vao/")) {
        const k = hash(p.slice(5)), c = codes.get(k);
        // máy này đã đăng nhập rồi thì bấm lại link cũ vẫn vào được
        if (!c || c.until < Date.now()) { res.writeHead(viewer(req) ? 302 : 403, viewer(req) ? { location: "/" } : { "content-type": "text/plain; charset=utf-8" }); return res.end(viewer(req) ? "" : "Link đã dùng hoặc hết hạn. Nhờ NHD gửi link mới nhé."); }
        codes.delete(k);
        const t = crypto.randomBytes(24).toString("base64url");
        core.db.sessions[hash(t)] = { id: c.id, until: Date.now() + SESSION_MS };
        save();
        res.writeHead(302, { location: "/", "set-cookie": `mg=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}` });
        return res.end();
      }
      // ---------- Zalo giả (bản thật sẽ thay bằng webhook và API của OA) ----------
      if (req.method === "POST" && p === "/gia/nhan") { const d = await body(req); core.incoming(String(d.zid), d.name, d.text); return json(res, 200, {}); }
      if (req.method === "GET" && p === "/gia/su-kien") { const zid = url.searchParams.get("zid"); stream(req, res, buyers, { res, zid }); return write(res, core.customerView(zid)); }
      // ---------- nhân viên ----------
      const v = viewer(req);
      if (!v) return json(res, 401, { error: "Bạn chưa đăng nhập." });
      if (req.method === "GET" && p === "/su-kien") {
        const reset = core.list(v);
        stream(req, res, staff, { res, v, seq: core.db.seq, has: new Set(reset.map((r) => r.id)) });
        return write(res, { me: core.me(v), reset, ...(v.role === "manager" ? { team: core.team(v) } : {}) });
      }
      if (req.method === "POST" && p === "/mo") return json(res, 200, core.open(v, (await body(req)).id));
      if (req.method === "POST" && p === "/lam") {
        const d = await body(req);
        if (!Object.hasOwn(DO, d.viec)) return json(res, 400, { error: "Không rõ việc cần làm." });
        DO[d.viec](v, d);
        return json(res, 200, {});
      }
      json(res, 404, { error: "Không có trang này." });
    } catch (e) { if (!res.headersSent) json(res, e instanceof Denied ? 403 : 400, { error: e.message }); else res.end(); }
  });
  const timer = setInterval(() => core.tick(), tickMs);
  const ping = setInterval(() => { for (const s of [...staff, ...buyers]) s.res.write(":\n\n"); }, 25000);
  return new Promise((ok) => server.listen(port, host, () => ok({ core, loginLink, port: server.address().port, close() { clearInterval(timer); clearInterval(ping); clearTimeout(dirty); server.closeAllConnections(); server.close(); } })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const agents = ["Lan", "Tuấn", "Hà", "Phúc"].map((name, i) => ({ id: `n${i + 1}`, name, role: "nmg" })).concat({ id: "m1", name: "Manager NHD", role: "manager" });
  const s = await start({ file: path.join(here, "..", "data", "chat-magnet.json"), agents, port: Number(process.env.CHAT_PORT) || 3400, rule: { hours: null } });
  const base = `http://localhost:${s.port}`;
  console.log(`Khách (Zalo giả): ${base}/gia-zalo\n\nLink đăng nhập, mỗi link dùng một lần. Mở mỗi người ở một cửa sổ ẩn danh riêng:`);
  for (const a of s.core.db.agents) console.log(`  ${a.name}: ${base}${s.loginLink(a.id)}`);
}
