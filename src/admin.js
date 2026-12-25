// TRANG ADMIN (web): xem toàn bộ đội, NMG gia nhập qua người hỗ trợ nào, và hội thoại
// AI ↔ NMG, người hỗ trợ ↔ NMG. Chủ yếu để theo dõi; chỉ sửa được: dọn dữ liệu thử và nhập giỏ hàng.
//
// Bảo vệ: đặt ADMIN_WEB_PASSWORD thì mọi truy cập phải nhập mật khẩu (tên đăng nhập: admin).
// Chưa đặt thì chỉ mở được trên chính máy chạy bot; truy cập đi qua Cloudflare / mạng khác bị chặn.
import { profileLines } from "./profile.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { dayOf, maskSecrets } from "./chatlog.js";
import { qrPng } from "./invite.js";
import { qrFunnel } from "./qr-funnel.js";
import { qrReady } from "./vietqr.js";
import { LEVEL_LIMIT, LEVEL_NAME } from "./levels.js";
import { EXCLUSIVE_VISITS, MAX_MISSED } from "./nmg.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROLE = { admin: "Admin", leader: "Người hỗ trợ", ctv: "NMG" };
const LEVEL = LEVEL_NAME;
const VIA = { self: "Tự nhắn Zalo", qr: "Quét QR / link mời", code: "Gõ mã người hỗ trợ", leader_phone: "Gõ SĐT người hỗ trợ", leader_name: "Nhắn tên người hỗ trợ", admin_move: "Admin đổi người hỗ trợ", unknown: "Không rõ (dữ liệu mẫu / trước khi có ghi nhận)" };

const isLoopback = (ip) => /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(String(ip || ""));
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// loại tin trong nhật ký của một người, theo vai người đó
export function classify(e, role) {
  const x = e.x || "";
  const human = /^💬 /.test(x); // tin người thật viết, chuyển qua bot (NHẮN, VÀO, trả lời câu hỏi)
  if (e.d === "in") {
    if (e.r) return role === "ctv" ? "ctv_to_leader" : "leader_to_ctv";
    return role === "ctv" ? "ctv_to_ai" : "staff_to_ai";
  }
  if (e.d === "out") return "ai";
  if (human) return role === "ctv" ? "leader_to_ctv" : "ctv_to_leader";
  return "system";
}

export function mountAdmin(app, { store, chatlog, invites, core = null, publicUrl = "", password = "", logger = console }) {
  // ---------- bảo vệ ----------
  function guard(req, res, next) {
    if (password) {
      const h = String(req.headers.authorization || "");
      const [user, pass] = h.startsWith("Basic ") ? Buffer.from(h.slice(6), "base64").toString().split(/:(.*)/s) : [];
      if (user === "admin" && same(pass || "", password)) return next();
      res.set("WWW-Authenticate", 'Basic realm="Trang admin AI Zalo", charset="UTF-8"');
      return res.status(401).send("Cần đăng nhập");
    }
    // chưa đặt mật khẩu: chỉ máy này, không qua proxy / tunnel
    const proxied = req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"];
    if (isLoopback(req.socket.remoteAddress) && !proxied) return next();
    return res.status(403).send("Trang admin chỉ mở trên máy chạy bot. Muốn xem từ xa, đặt ADMIN_WEB_PASSWORD trong .env.");
  }

  const db = () => store.db;
  const member = (k) => store.member(k);
  const brief = (m) => (m ? { key: m.key, no: m.no, name: m.name, phone: m.phone || "", role: m.role, channel: m.channel } : null);

  // nguồn gia nhập: trường ghi lúc ĐK (bản mới); người đăng ký trước đó thì suy từ lượt quét QR, rồi từ tin ĐK trong nhật ký
  function joinInfo(m, claimed, firstDk) {
    if (m.joinedVia) return { via: m.joinedVia, at: m.joinedAt || m.createdAt, leaderKey: m.joinedLeaderKey };
    if (claimed.has(m.key)) return { via: "qr", at: new Date(claimed.get(m.key)).toISOString(), leaderKey: null };
    const dk = firstDk.get(m.key);
    if (dk) return { via: /^\d[\d\s.]{7,}$/.test(dk.arg) ? "leader_phone" : "code", at: new Date(dk.t).toISOString(), leaderKey: null };
    return { via: "unknown", at: m.createdAt, leaderKey: null };
  }

  app.get("/admin", guard, (_req, res) => res.type("html").set("Cache-Control", "no-store").send(fs.readFileSync(path.join(here, "admin.html"), "utf8")));

  // tổng quan: đội, người hỗ trợ, NMG (hạng, nguồn gia nhập, hoạt động gần nhất)
  app.get("/api/admin/overview", guard, (_req, res) => {
    const since = dayOf(Date.now() - 30 * 86400000);
    const logs = chatlog ? chatlog.range(null, since) : [];
    const last = new Map(), count = new Map();
    // tin ĐK đầu tiên của từng người (trong thời gian nhật ký còn giữ)
    const firstDk = new Map();
    for (const e of chatlog ? chatlog.range(null, "0000-00-00") : []) {
      if (e.d !== "in" || firstDk.has(e.k)) continue;
      const mm = /^\s*(?:DK|ĐK)\s+(\S+)/i.exec(e.x);
      if (mm) firstDk.set(e.k, { t: e.t, arg: mm[1] });
    }
    for (const e of logs) {
      last.set(e.k, Math.max(last.get(e.k) || 0, e.t));
      if (e.d === "in") count.set(e.k, (count.get(e.k) || 0) + 1);
    }
    // NMG tự nhắn tới, chưa phân người hỗ trợ: gom thành một nhóm để admin thấy
    const noTeam = (m) => m.role === "ctv" && m.status === "active" && !store.team(m.teamId);
    const groups = [...db().teams, ...(db().members.some(noTeam) ? [{ id: null, code: "", createdAt: null, leaderKey: null }] : [])];
    const teams = groups.map((t) => {
      const claimed = invites && t.id ? invites.stats(t.id).claimed : new Map();
      const leader = member(t.leaderKey);
      const ctvs = db()
        .members.filter((m) => (t.id ? m.role === "ctv" && m.teamId === t.id : noTeam(m)))
        .map((m) => {
          const j = joinInfo(m, claimed, firstDk);
          return {
            ...brief(m),
            status: m.status,
            level: m.level ? LEVEL[m.level] : null,
            gender: m.gender || null,
            joinedAt: j.at,
            via: j.via,
            viaLabel: VIA[j.via] || j.via,
            joinedLeader: (j.leaderKey && member(j.leaderKey)?.name) || leader?.name || "",
            lastAt: last.get(m.key) || null,
            msgs30: count.get(m.key) || 0,
            history: (m.teamHistory || []).map((h) => ({ team: store.teamTitle(store.team(h.teamId)) || h.teamId, leader: member(h.leaderKey)?.name || "", at: h.at, via: VIA[h.via] || h.via })),
          };
        })
        .sort((a, b) => String(b.joinedAt).localeCompare(String(a.joinedAt)));
      return {
        id: t.id,
        code: t.code,
        name: t.id ? store.teamTitle(t) : "Chưa có người hỗ trợ",
        createdAt: t.createdAt,
        leader: leader ? { ...brief(leader), lastAt: last.get(leader.key) || null, msgs30: count.get(leader.key) || 0 } : null,
        ctvs,
        qr: invites && t.id ? { opens: invites.stats(t.id).opens, devices: invites.stats(t.id).devices } : null,
      };
    });
    const admins = db().members.filter((m) => m.role === "admin").map(brief);
    const loose = db().members.filter((m) => m.role === "ctv" && !store.team(m.teamId)).map((m) => ({ ...brief(m), status: m.status }));
    const ctvAll = teams.flatMap((t) => t.ctvs);
    res.json({
      now: Date.now(),
      stats: {
        teams: db().teams.length,
        ctvs: ctvAll.filter((c) => c.status === "active").length,
        unranked: ctvAll.filter((c) => c.status === "active" && !c.level).length,
        viaQr: ctvAll.filter((c) => c.via === "qr").length,
        active7: ctvAll.filter((c) => c.lastAt && c.lastAt > Date.now() - 7 * 86400000).length,
      },
      teams,
      admins,
      loose,
    });
  });

  // hội thoại của một người (NMG hoặc người hỗ trợ), có phân loại tin
  app.get("/api/admin/chat", guard, (req, res) => {
    const m = member(String(req.query.key || ""));
    if (!m) return res.status(404).json({ error: "Không có người này" });
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const list = chatlog ? chatlog.range([m.key], dayOf(Date.now() - (days - 1) * 86400000)) : [];
    const team = store.team(m.teamId);
    res.json({
      person: { ...brief(m), status: m.status, level: m.level ? LEVEL[m.level] : null, team: team ? { name: store.teamTitle(team), code: team.code } : null, leader: brief(member(team?.leaderKey)), profile: profileLines(m) },
      days,
      messages: list.map((e) => ({ t: e.t, dir: e.d, type: classify(e, m.role), group: !!e.g, text: maskSecrets(e.x) })),
    });
  });

  // ---------- booking: gom theo căn (mỗi căn tối đa 3 lượt giữ) ----------
  const BK_LABEL = { holding: "Đang giữ", deposited: "Đã cọc", sold: "Đã bán", cancelled: "Đã huỷ", expired: "Hết hạn" };
  app.get("/api/admin/bookings", guard, (_req, res) => {
    const units = new Map();
    for (const b of db().bookings) {
      const u = store.unit(b.unitCode);
      const p = db().projects.find((x) => x.id === u?.projectId);
      const ctv = member(b.ctvKey);
      const team = store.team(b.teamId);
      const key = b.unitCode;
      if (!units.has(key)) units.set(key, { code: b.unitCode, project: p?.name || "", block: u?.block || "", price: u?.price || b.price, status: u?.status || "", webStatus: u?.webStatus || null, bookings: [] });
      const tx = b.bankTxId ? db().bankTx.find((t) => t.id === b.bankTxId) : null;
      units.get(key).bookings.push({
        id: b.id,
        status: b.status,
        statusLabel: BK_LABEL[b.status] || b.status,
        ctv: ctv ? { key: ctv.key, name: ctv.name, no: ctv.no, phone: ctv.phone || "" } : null,
        team: store.teamTitle(team),
        leader: member(team?.leaderKey)?.name || "",
        customer: b.customerName,
        customerPhone: b.customerPhone,
        deposit: b.deposit,
        rate: b.rate,
        position: b.position || null,
        depositReported: !!b.depositReported,
        holdExpiresAt: b.holdExpiresAt,
        createdAt: b.createdAt,
        depositedAt: b.depositedAt || null,
        soldAt: b.soldAt || null,
        cancelReason: b.cancelReason || "",
        bank: tx ? { id: tx.id, amount: tx.amount, at: tx.at } : null,
      });
    }
    const list = [...units.values()].map((u) => ({ ...u, holding: u.bookings.filter((b) => b.status === "holding").length + (u.webStatus === "held" ? 1 : 0) }));
    list.sort((a, b) => String(b.bookings.at(-1)?.createdAt).localeCompare(String(a.bookings.at(-1)?.createdAt)));
    const all = db().bookings;
    res.json({
      maxHolds: 3,
      stats: {
        holding: all.filter((b) => b.status === "holding").length,
        reported: all.filter((b) => b.status === "holding" && b.depositReported).length,
        deposited: all.filter((b) => b.status === "deposited").length,
        sold: all.filter((b) => b.status === "sold").length,
      },
      units: list,
    });
  });

  // ---------- cơ chế NMG: suất từng hạng, căn độc quyền, data quảng cáo, thưởng (chỉ xem) ----------
  app.get("/api/admin/nmg", guard, (_req, res) => {
    if (!core?.nmg) return res.json({ enabled: false });
    const { levels, nmg } = core;
    const person = (key) => { const m = member(key); return m ? { ...brief(m), level: m.level ? LEVEL[m.level] : null, team: store.teamTitle(store.team(m.teamId)) } : null; };
    const ctvs = db().members.filter((m) => m.role === "ctv" && m.status === "active");
    res.json({
      enabled: true,
      points: levels.points(),
      visitsNeed: EXCLUSIVE_VISITS,
      maxMissed: MAX_MISSED,
      quota: ["connector", "partner", "elite"].map((l) => ({ name: LEVEL_NAME[l], count: levels.countLevel(l), limit: LEVEL_LIMIT[l] })),
      progress: ctvs.filter((m) => m.level === "connector" || m.level === "partner").map((m) => ({ ...person(m.key), target: LEVEL_NAME[m.level === "connector" ? "partner" : "elite"], ready: !!levels.readyFor(m), conditions: levels.conditions(m).map(({ ok, text }) => ({ ok, text })) })),
      exclusives: (db().exclusives || []).slice().reverse().map((x) => ({ unit: x.unitCode, owner: person(x.memberKey), status: x.status, reason: x.endReason || "", grantedAt: x.grantedAt, expiresAt: x.expiresAt, visits: nmg.visitsOf(x) })),
      ads: (db().leads || []).filter((l) => l.source === "ads").slice(-100).reverse().map((l) => ({ id: l.id, owner: person(l.memberKey), name: l.name, phone: l.phone, createdAt: l.createdAt, calledAt: l.calledAt || null, missed: !!l.missed })),
      locked: ctvs.filter((m) => m.dataLocked).map((m) => ({ ...person(m.key), at: m.dataLocked })),
    });
  });

  // ---------- mã QR của các đội + phễu tuyển NMG ----------
  const base = () => String(publicUrl || "").replace(/\/+$/, "");
  app.get("/api/admin/qr", guard, (req, res) => {
    if (!invites) return res.json({ enabled: false, teams: [] });
    const days = String(req.query.days || "all");
    const since = days === "all" ? 0 : Date.now() - Number(days) * 86400000;
    const b = base();
    res.json({
      enabled: true,
      publicUrl: b,
      days,
      teams: db().teams.map((t) => ({
        id: t.id,
        code: t.code,
        name: store.teamTitle(t),
        leader: member(t.leaderKey)?.name || "",
        links: b ? { page: `${b}/moi/${t.code}`, print: `${b}/qr/${t.code}` } : null,
        funnel: qrFunnel({ store, invites, team: t, since }),
      })),
    });
  });
  // ảnh QR (PNG) của đội để xem / tải về; mã trỏ tới link mời công khai
  app.get("/api/admin/qr.png", guard, (req, res) => {
    const t = store.teamByCode(String(req.query.team || ""));
    if (!t || !base()) return res.status(404).end();
    res.type("png").set("Cache-Control", "no-store").send(qrPng(`${base()}/moi/${t.code}`).data);
  });

  // ---------- dọn dữ liệu thử ----------
  // POST chỉ nhận khi có header X-Admin (trang khác không tự gửi được header này), lưu bản sao trước khi xoá
  const write = (req, res, next) => (req.headers["x-admin"] === "1" ? next() : res.status(400).json({ error: "Thiếu xác nhận" }));
  const bodyKey = (req) => String(req.query.key || "");
  app.post("/api/admin/clear-chat", guard, write, (req, res) => {
    if (!core) return res.status(501).json({ error: "Chưa bật" });
    const r = core.clearConversation(bodyKey(req));
    logger.log?.(`[admin] xoá hội thoại ${bodyKey(req)}: ${r.ok ? r.removed + " tin" : r.error}`);
    res.status(r.ok ? 200 : 400).json(r);
  });
  app.post("/api/admin/remove-member", guard, write, (req, res) => {
    if (!core) return res.status(501).json({ error: "Chưa bật" });
    const r = core.removeMember(bodyKey(req));
    logger.log?.(`[admin] xoá tài khoản ${bodyKey(req)}: ${r.ok ? r.name : r.error}`);
    res.status(r.ok ? 200 : 400).json(r);
  });

  const readJson = (req, res, next) => {
    if (req.body && typeof req.body === "object") return next(); // đã có express.json ở ngoài
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on("end", () => { try { req.body = raw ? JSON.parse(raw) : {}; next(); } catch { res.status(400).json({ error: "Dữ liệu không đọc được" }); } });
  };
  // tra số Zalo rồi tạo người hỗ trợ. Số điện thoại nằm trong thân POST, không nằm trên địa chỉ và không ghi log
  app.post("/api/admin/find-zalo", guard, write, readJson, async (req, res) => {
    if (!core) return res.status(501).json({ error: "Chưa bật" });
    const r = await core.findZalo(req.body.phone);
    res.status(r.ok ? 200 : 400).json(r);
  });
  app.post("/api/admin/create-leader", guard, write, readJson, async (req, res) => {
    if (!core) return res.status(501).json({ error: "Chưa bật" });
    const r = await core.createLeader(req.body || {});
    logger.log?.(`[admin] tạo người hỗ trợ: ${r.ok ? `#${r.no} ${r.name} (${r.team.code})` : r.error}`);
    res.status(r.ok ? 200 : 400).json(r);
  });

  app.post("/api/admin/welcome-leader", guard, write, async (req, res) => {
    if (!core) return res.status(501).json({ error: "Chưa bật" });
    const r = await core.welcomeLeader(bodyKey(req));
    logger.log?.(`[admin] lời chào người hỗ trợ: ${r.ok ? r.name : r.error}`);
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---------- giỏ hàng: xem và nhập dự án / căn ----------
  const cat = () => core?.catalogAdmin;
  const catalogJson = () => ({
    owned: cat().owned(),
    hasWebapp: cat().hasWebapp(),
    maxHolds: 3,
    projects: db().projects.map((p) => ({
      id: p.id, name: p.name, location: p.location || "", developer: p.developer || "", description: p.description || "",
      commissionRate: p.commissionRate || 0, nmg: !!p.nmg, holdHours: p.holdHours || 24, deposit: p.deposit || 0,
      bankName: p.bank?.name || "", bankAccount: p.bank?.account || "", bankHolder: p.bank?.holder || "",
      status: p.status === "closed" ? "closed" : "open", source: p.source || "", qrReady: qrReady(p.bank),
    })),
    units: db().units.map((u) => ({
      code: u.code, projectId: u.projectId, block: u.block || "", kind: u.kind || "", area: u.area || 0, direction: u.direction || "",
      price: u.price || 0, note: u.note || "", status: u.status, slots: cat().usedSlots(u), deposit: u.deposit || 0, depositUsed: cat().depositOf(u),
      base: u.locked ? "locked" : u.webStatus === "sold" ? "sold" : "available",
      bookings: db().bookings.filter((b) => b.unitCode === u.code && ["holding", "deposited", "sold"].includes(b.status)).length,
    })),
  });
  const catGuard = (_req, res, next) => (cat() ? next() : res.status(501).json({ error: "Chưa bật" }));
  // còn lấy từ web app thì không sửa trên trang này (lần đồng bộ sau sẽ ghi đè)
  const ownedOnly = (_req, res, next) => (cat().owned() || !cat().hasWebapp() ? next() : res.status(409).json({ error: "Giỏ hàng đang lấy từ web app. Bấm “Chuyển sang nhập trên trang này” trước." }));
  const run = (fn, what) => (req, res) => {
    try {
      const r = fn(req.body || {});
      logger.log?.(`[admin] giỏ hàng: ${what(req.body || {}, r)}`);
      res.json({ ok: true, result: r ?? null, catalog: catalogJson() });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  };
  app.get("/api/admin/catalog", guard, catGuard, (_req, res) => res.json(catalogJson()));
  app.post("/api/admin/catalog/own", guard, write, catGuard, async (_req, res) => {
    try {
      await cat().own();
      logger.log?.("[admin] giỏ hàng: chuyển sang nhập trên trang quản trị (thôi đồng bộ web app)");
      res.json({ ok: true, catalog: catalogJson() });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  app.post("/api/admin/catalog/project", guard, write, catGuard, ownedOnly, readJson,
    run((d) => { const p = cat().upsertProject(d); return { id: p.id }; }, (d, r) => `lưu dự án ${r?.id} ${d.name}`));
  app.post("/api/admin/catalog/unit", guard, write, catGuard, ownedOnly, readJson,
    run((d) => { const u = cat().upsertUnit(d); return { code: u.code }; }, (_d, r) => `lưu căn ${r?.code}`));
  app.post("/api/admin/catalog/unit-delete", guard, write, catGuard, ownedOnly, readJson,
    run((d) => cat().deleteUnit(String(d.code || "")), (d) => `xoá căn ${d.code}`));
  app.post("/api/admin/catalog/import", guard, write, catGuard, ownedOnly, readJson,
    run((d) => cat().importUnits(String(d.projectId || ""), String(d.text || "")), (d, r) => `dán căn vào ${d.projectId}: thêm ${r.added}, cập nhật ${r.updated}, lỗi ${r.errors.length}`));

  // các câu AI chuyển lên người hỗ trợ / admin và câu trả lời
  app.get("/api/admin/questions", guard, (_req, res) => {
    res.json(
      db()
        .questions.slice(-200)
        .reverse()
        .map((q) => ({ id: q.id, from: brief(member(q.fromKey)), team: store.teamTitle(store.team(q.teamId)), to: q.toRole === "leader" ? "Người hỗ trợ" : "Admin", text: q.text, reason: q.reason, status: q.status, answer: q.answer || "", answeredBy: member(q.answeredBy)?.name || "", createdAt: q.createdAt, answeredAt: q.answeredAt }))
    );
  });

  if (!password) logger.log("[admin] Trang admin: http://localhost:" + (app.get("port") || "3300") + "/admin (chỉ mở trên máy này; đặt ADMIN_WEB_PASSWORD để xem từ xa)");
}

export { ROLE, VIA };
