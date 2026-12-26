// Máy chủ chạy thử trang chat Magnet, với Zalo giả. Không cần cài gì thêm:
//   node chat-magnet/server.js        rồi mở các link in ra màn hình
// Chạy thật: đặt CHAT_PUBLIC_URL=https://chat-magnet.nhadat.company, xem deploy/README.md. Khi đó Zalo giả bị tắt.
// Tách hẳn khỏi bot đang chạy: cổng riêng, dữ liệu riêng (data/chat-magnet.json).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createCore, Denied } from "./core.js";
import { createSoanAI, docTaiLieu, MODEL } from "./ai-draft.js";
import { createAssistant, createDraft, soanMau, LO_MAU } from "./assistant.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const CODE_MS = 24 * 3600e3, SESSION_MS = 30 * 24 * 3600e3;

export async function start({ port = 3400, host = "127.0.0.1", file = null, agents, rule, noi, publicUrl = null, soan = soanMau, now = Date.now, tickMs = 5000 } = {}) {
  const live = !!publicUrl;
  if (live && !/^https:\/\/[^/]+$/.test(publicUrl)) throw new Error("CHAT_PUBLIC_URL phải có dạng https://ten-mien, không có dấu / ở cuối.");
  const COOKIE = live ? "__Host-mg" : "mg";
  const saved = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  let core, dirty = null;
  const staff = new Set(), buyers = new Set(), phones = new Set(); // phones: Zalo giả của NMG
  let bot = null;
  // chỉ tài khoản chạy máy chủ đọc được file (có hội thoại và SĐT khách)
  function flush() { clearTimeout(dirty); dirty = null; if (!file) return; fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file + ".tmp", JSON.stringify(core.db), { mode: 0o600 }); fs.renameSync(file + ".tmp", file); }
  const save = () => { if (file) dirty ??= setTimeout(flush, 300); };
  // mỗi ngày một bản sao, giữ 14 bản
  function backup() {
    if (!file) return;
    const dir = path.join(path.dirname(file), "chat-backups"), to = path.join(dir, `${new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)}.json`);
    if (fs.existsSync(to)) return;
    flush(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.copyFileSync(file, to); fs.chmodSync(to, 0o600);
    for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}-\d\d-\d\d\.json$/.test(x)).sort().slice(0, -14)) fs.unlinkSync(path.join(dir, f));
  }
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
    if (id) bot?.sync(id);
    for (const b of buyers) if (id && b.zid === core.zidOf(id)) write(b.res, core.customerView(b.zid));
  }
  core = createCore({ state: saved, now, rule, noi, onChange });
  core.db.sessions ||= {};
  if (live && soan === soanMau) soan = null; // câu mẫu có thông tin bịa, không bao giờ dùng với khách thật
  const hai = soan && createDraft({ core, soan });
  // trợ lý chỉ chạy ở bản thử (Zalo giả); chạy thật cần nối kênh Zalo của bot và AI
  if (!live) bot = createAssistant({ core, soan, now, onSay: (aid) => { save(); for (const s of phones) if (s.aid === aid) write(s.res, zaloNmg(aid)); } });
  core.sync(agents);
  for (const [k, s] of Object.entries(core.db.sessions)) if (s.until < Date.now()) delete core.db.sessions[k];

  // Mọi link gửi cho nhân viên đều kèm key riêng: dùng một lần, trong 24 giờ; máy đã vào thì giữ 30 ngày. Link đã mở mà chuyển cho người khác là vô hiệu.
  // Chỉ lưu dấu băm của key, nên đọc được file dữ liệu cũng không vào được.
  const codes = (core.db.codes ||= {});
  const loginLink = (id, cid) => { for (const k in codes) if (codes[k].until < Date.now()) delete codes[k]; const c = crypto.randomBytes(18).toString("base64url"); codes[hash(c)] = { id, until: Date.now() + CODE_MS }; save(); return `${publicUrl || ""}/login/${c}${cid ? `#${cid}` : ""}`; };
  // tin của H·ai trên Zalo: gắn link lúc gửi, không ghi link vào dữ liệu
  const linkCua = new WeakMap();
  function zaloNmg(aid) { const a = core.agent(aid); return bot.log(aid).map((m) => { if ((!m.cid && !m.vao) || !a || a.off || a.khoa) return m; if (!linkCua.has(m)) linkCua.set(m, loginLink(aid, m.cid)); return { ...m, link: linkCua.get(m) }; }); }
  // mất điện thoại: mọi máy của người đó thoát ngay, key chưa dùng cũng bỏ
  function khoaMay(v, id) {
    core.khoaMay(v, id); bot?.khoa(id);
    for (const o of [codes, core.db.sessions]) for (const k in o) if (o[k].id === id) delete o[k];
    for (const s of [...staff]) if (s.v.id === id) s.res.end();
    save();
  }
  function viewer(req) {
    const t = (req.headers.cookie || "").split(/;\s*/).find((x) => x.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
    const s = t && core.db.sessions[hash(t)];
    const v = s && s.until > Date.now() && core.agent(s.id);
    return v && !v.off && !v.khoa ? v : null;
  }
  const FILES = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/app.css": ["app.css", "text/css"], "/logo.svg": ["logo.svg", "image/svg+xml"], "/icon.png": ["icon.png", "image/png"], "/login/": ["login.html", "text/html"], "/fake-zalo": ["fake-zalo.html", "text/html"] };
  if (live) delete FILES["/fake-zalo"];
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
  // ---------- ảnh và tệp nhân viên gửi: chỉ người xem được khách đó mới tải được ----------
  const TEP = { "image/jpeg": "ffd8ff", "image/png": "89504e47", "image/webp": "52494646", "application/pdf": "25504446" }, TEP_MAX = 10 * 1048576;
  const kho = file && path.join(path.dirname(file), live ? "files-live" : "files"), nhoTep = new Map(); // không có file dữ liệu (test) thì giữ trong bộ nhớ
  core.db.tep ||= {};
  async function nhanTep(req, v, cid) {
    core.open(v, cid, 1); // không có quyền thì dừng ngay
    const type = req.headers["content-type"], ds = []; let n = 0;
    if (!Object.hasOwn(TEP, type)) throw new Error("Chỉ gửi được ảnh hoặc tệp PDF.");
    for await (const x of req) { n += x.length; if (n > TEP_MAX) throw new Error("Tệp quá lớn, tối đa 10 MB."); ds.push(x); }
    const b = Buffer.concat(ds), k = crypto.randomBytes(18).toString("base64url");
    if (!b.toString("hex", 0, 4).startsWith(TEP[type])) throw new Error("Tệp bị hỏng hoặc sai loại.");
    if (kho) { fs.mkdirSync(kho, { recursive: true, mode: 0o700 }); await fs.promises.writeFile(path.join(kho, k), b, { mode: 0o600 }); } else nhoTep.set(k, b);
    core.db.tep[k] = { cid, type }; save();
    return { src: `/files/${k}` };
  }
  async function traTep(res, v, k) {
    const t = Object.hasOwn(core.db.tep, k) && core.db.tep[k];
    if (!t) throw new Denied("Không tìm thấy tệp này.");
    if (![t.cid, ...(t.them || [])].some((c) => core.row(v, c))) throw new Denied("Không tìm thấy tệp này.");
    const b = kho ? await fs.promises.readFile(path.join(kho, k)) : nhoTep.get(k);
    res.writeHead(200, { "content-type": t.type, "content-length": b.length, "cache-control": "private, no-cache", "content-security-policy": "default-src 'none'; sandbox", "content-disposition": t.type === "application/pdf" ? "attachment" : "inline" });
    res.end(b);
  }
  function guiKem(v, d) {
    const k = d.kem;
    if (k.loai === "danhthiep" || (k.loai === "vitri" && Math.abs(k.lat) <= 90 && Math.abs(k.lng) <= 180)) return core.send(v, d.id, d.text, undefined, k);
    const src = k?.loai === "anh" && Array.isArray(k.ds) ? k.ds.map((a) => a?.src) : k?.loai === "tep" ? [k.src] : [];
    if (!src.length || !src.every((s) => { const t = String(s).slice(7); return String(s).startsWith("/files/") && Object.hasOwn(core.db.tep, t) && core.db.tep[t].cid === d.id; })) throw new Error("Tệp chưa tải lên xong. Thử lại nhé.");
    return core.send(v, d.id, d.text, undefined, k);
  }
  const DO = {
    send: (v, d) => (d.kem ? guiKem(v, d) : hai ? hai.send(v, d.id, d.text, d.tl) : core.send(v, d.id, d.text, undefined, undefined, undefined, d.tl)),
    // tệp chuyển sang khách khác thì người xem được khách đó cũng tải được
    het: (v, d) => core.open(v, d.id, 2000), // cả đoạn chat, chỉ tải khi tìm tin
    chuyen: (v, d) => { const k = core.chuyenTin(v, d.id, d.n, d.toi); for (const s of k ? [k.src, ...(k.ds || []).map((a) => a.src)] : []) { const t = String(s).slice(7); if (String(s).startsWith("/files/") && Object.hasOwn(core.db.tep, t)) (core.db.tep[t].them ||= []).push(...d.toi.map((x) => x.id)); } save(); },
    tha: (v, d) => core.react(v, d.id, d.n),
    ...Object.fromEntries(["soan", "duyet", "thoi"].map((k) => [k, (v, d) => { if (!hai) throw new Error("H·ai chưa được bật."); return k === "soan" ? hai.soanNhom(v, d.id, d.dan, d.cu) : hai[k](v, d.id, d.n, !!d.sua); }])),
    note: (v, d) => void core.note(v, d.id, d.text, { tl: d.tl }), doc: (v, d) => core.docNhom(v, d.id), xem: (v, d) => core.daXem(v, d.id), chung: (v) => core.chung(v), nhanChung: (v, d) => core.nhanChung(v, d.text, d.to, d.tl), docChung: (v) => core.docChung(v), transfer: (v, d) => core.transfer(v, d.id, d.to, d.reason),
    mark: (v, d) => core.mark(v, d.id, d.what, d.text), unlock: (v, d) => core.unlock(v, d.agent), busy: (v, d) => core.busy(v, d.on),
    khoaMay: (v, d) => khoaMay(v, d.agent),
    direct: (v, d) => bot?.direct(v.id, d.id),
    link: (v, d) => { core.team(v); const a = core.agent(d.agent); if (!a || a.off || a.role !== "nmg") throw new Error("Không tìm thấy NMG này."); a.khoa = false; return { link: loginLink(a.id) }; },
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x"), p = url.pathname;
    res.setHeader("x-content-type-options", "nosniff"); res.setHeader("referrer-policy", "no-referrer"); res.setHeader("x-frame-options", "DENY");
    if (live) res.setHeader("strict-transport-security", "max-age=31536000");
    try {
      if (p === "/health") return json(res, 200, { ok: true });
      if (live && p.startsWith("/fake")) return json(res, 404, { error: "Không có trang này." });
      const trang = p.startsWith("/login/") ? "/login/" : p;
      if (req.method === "GET" && Object.hasOwn(cache, trang)) {
        const f = cache[trang];
        if (req.headers["if-none-match"] === f.etag) { res.writeHead(304, { etag: f.etag }); return res.end(); }
        res.writeHead(200, { "content-type": `${f.type}; charset=utf-8`, "content-encoding": "gzip", etag: f.etag, "cache-control": "no-cache" });
        return res.end(f.gz);
      }
      // mở trang /login/… chưa làm mất key; trang chạy lên mới gọi vào đây để dùng key
      if (req.method === "POST" && p === "/login") {
        const d = await body(req), k = hash(String(d.k || "")), c = Object.hasOwn(codes, k) && codes[k], v = viewer(req), a = c && c.until > Date.now() && core.agent(c.id);
        if (!a || a.off || a.khoa) return json(res, v ? 200 : 403, v ? {} : { error: "Link đã dùng hoặc hết hạn." }); // máy đã đăng nhập thì link cũ vẫn mở được
        if (v && v.id !== a.id && !d.doi) return json(res, 409, { cua: a.name, may: v.name });
        delete codes[k]; save();
        if (v?.id === a.id) return json(res, 200, {});
        const t = crypto.randomBytes(24).toString("base64url");
        core.db.sessions[hash(t)] = { id: a.id, until: Date.now() + SESSION_MS };
        res.setHeader("set-cookie", `${COOKIE}=${t}; HttpOnly;${live ? " Secure;" : ""} SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`);
        return json(res, 200, {});
      }
      if (req.method === "GET" && p === "/me") return json(res, viewer(req) ? 200 : 401, {});
      // ---------- Zalo giả (bản thật sẽ thay bằng webhook và API của OA) ----------
      if (req.method === "POST" && p === "/fake/message") { const d = await body(req); core.incoming(String(d.zid), d.name, d.text); return json(res, 200, {}); }
      if (req.method === "GET" && p === "/fake/events") { const zid = url.searchParams.get("zid"); stream(req, res, buyers, { res, zid }); return write(res, core.customerView(zid)); }
      if (req.method === "POST" && p === "/fake/agent/message") { const d = await body(req); await bot.hear(String(d.zid), d.text); return json(res, 200, {}); }
      if (req.method === "GET" && p === "/fake/agent/events") { const aid = url.searchParams.get("zid"); stream(req, res, phones, { res, aid }); return write(res, zaloNmg(aid)); }
      // ---------- nhân viên ----------
      const v = viewer(req);
      if (!v) return json(res, 401, { error: "Bạn chưa đăng nhập." });
      if (req.method === "GET" && p === "/events") {
        const reset = core.list(v);
        stream(req, res, staff, { res, v, seq: core.db.seq, has: new Set(reset.map((r) => r.id)) });
        return write(res, { me: core.me(v), hai: !!hai, reset, ...(v.role === "manager" ? { team: core.team(v) } : {}) });
      }
      if (req.method === "POST" && p === "/files") return json(res, 200, await nhanTep(req, v, url.searchParams.get("id")));
      if (req.method === "GET" && p.startsWith("/files/")) return await traTep(res, v, p.slice(7));
      if (req.method === "POST" && p === "/open") return json(res, 200, core.open(v, (await body(req)).id));
      if (req.method === "POST" && p === "/action") {
        const d = await body(req);
        if (!Object.hasOwn(DO, d.viec)) return json(res, 400, { error: "Không rõ việc cần làm." });
        return json(res, 200, (await DO[d.viec](v, d)) || {});
      }
      json(res, 404, { error: "Không có trang này." });
    } catch (e) { if (!res.headersSent) json(res, e instanceof Denied ? 403 : 400, { error: e.message }); else res.end(); }
  });
  const timer = setInterval(() => { core.tick(); bot?.tick(); }, tickMs);
  backup();
  const daily = setInterval(backup, 3600e3);
  const ping = setInterval(() => { for (const s of [...staff, ...buyers, ...phones]) s.res.write(":\n\n"); }, 25000);
  return new Promise((ok) => server.listen(port, host, () => ok({ core, bot, loginLink, port: server.address().port, close() { clearInterval(timer); clearInterval(ping); clearInterval(daily); if (dirty) flush(); server.closeAllConnections(); server.close(); } })));
}

// nhân sự thật: [{ "id": "lan", "name": "Lan", "role": "nmg" }, { "id": "ql", "name": "…", "role": "manager" }]; thêm "sign" nếu muốn chữ ký khác tên, "phone" nếu muốn danh thiếp có số điện thoại, "xung" là "anh" hoặc "chị" để H·ai gọi cho đúng
export function readStaff(f) {
  const list = JSON.parse(fs.readFileSync(f, "utf8"));
  if (!Array.isArray(list) || !list.every((a) => /^[\w-]{1,30}$/.test(a.id) && a.name && ["nmg", "manager"].includes(a.role)) || new Set(list.map((a) => a.id)).size !== list.length) throw new Error(`${f}: mỗi người cần id không trùng, name, và role là nmg hoặc manager.`);
  if (!list.some((a) => a.role === "manager")) throw new Error(`${f}: cần ít nhất một manager.`);
  return list;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const publicUrl = process.env.CHAT_PUBLIC_URL || null;
  const data = process.env.CHAT_DATA || path.join(here, "..", "data");
  const mau = ["Hương", "Tuấn", "Hà", "Phúc"].map((name, i) => ({ id: `n${i + 1}`, name, role: "nmg", phone: `0900 000 00${i + 1}`, xung: ["chị", "anh", "chị", "anh"][i] })).concat({ id: "m1", name: "Dung", role: "manager", xung: "chị", phone: "0900 000 009" });
  // H·ai dùng chung khoá và model với bot. Chưa có khoá thì dùng câu mẫu.
  let soan = publicUrl ? null : soanMau, kieu = "câu mẫu, chưa có ANTHROPIC_API_KEY";
  const that = docTaiLieu(path.join(data, "buyer-docs"));
  if (process.env.ANTHROPIC_API_KEY && (that || !publicUrl)) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const model = process.env.CLAUDE_MODEL || MODEL;
    soan = createSoanAI({ client: new Anthropic(), model, taiLieu: that || Object.entries(LO_MAU).map(([k, v]) => `Lô ${k}: ${v}`).join("\n") });
    kieu = `${model}, ${that ? "tài liệu thật" : "thông tin lô bịa để thử"}`;
  }
  // địa điểm gửi khách: [{ "ten": "Nhà mẫu", "diachi": "…", "lat": 10.1, "lng": 106.1 }]
  const dd = path.join(data, "places.json"), noi = fs.existsSync(dd) ? JSON.parse(fs.readFileSync(dd, "utf8")) : publicUrl ? [] : [{ ten: "Nhà mẫu (địa điểm bịa để thử)", diachi: "1 Đường Mẫu, TP.HCM", lat: 10.7769, lng: 106.7009 }];
  const s = await start({
    noi,
    soan,
    file: path.join(data, publicUrl ? "chat-live.json" : "chat-magnet.json"), publicUrl, port: Number(process.env.CHAT_PORT) || 3400,
    agents: publicUrl ? readStaff(path.join(data, "staff.json")) : mau, rule: publicUrl ? {} : { hours: null },
  });
  if (!publicUrl) console.log(`H·ai: ${kieu}\n`);
  const base = publicUrl ? "" : `http://localhost:${s.port}`;
  const live = new Set(Object.values(s.core.db.sessions).map((x) => x.id));
  console.log(publicUrl ? `Chat Magnet đang chạy: ${publicUrl}` : `Khách (Zalo giả): ${base}/fake-zalo\nZalo của NMG (giả): ${s.core.db.agents.filter((a) => a.role === "nmg" && !a.off).map((a) => `${base}/fake-zalo?nmg=${a.id}`).join("  ")}\n\nMở mỗi người ở một cửa sổ ẩn danh riêng:`);
  // bản thật chỉ in link cho manager chưa đăng nhập máy nào; link của NMG do manager tạo trên trang
  for (const a of s.core.db.agents) if (!a.off && (!publicUrl || (a.role === "manager" && !live.has(a.id)))) console.log(`  Link đăng nhập ${a.name} (dùng một lần, 24 giờ): ${base}${s.loginLink(a.id)}`);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { s.close(); process.exit(0); });
}
