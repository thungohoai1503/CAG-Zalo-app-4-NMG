import { qrPng } from "./invite.js";
import { vietqrPayload, bankBin, transferNote } from "./vietqr.js";
// GIỎ HÀNG & BOOKING qua chat — cùng cơ cấu web app booking:
//   dự án -> căn (available/held/deposited/sold/locked) -> booking (holding/deposited/sold/cancelled/expired) -> hoa hồng (pending/paid)
//
// Mỗi lệnh có "match" kiểm tra đúng dạng tham số. Không khớp thì trả null để core chuyển câu cho AI,
// tránh trường hợp câu tự nhiên như "căn góc giá bao nhiêu", "cọc bao nhiêu" bị hiểu nhầm là lệnh.

// mã căn: chữ cái đầu, có ít nhất một chữ số: B05, A-01, T1-501
const UNIT_RE = /^(?=[A-Z0-9-]*\d)[A-Z][A-Z0-9-]{1,9}$/i;
const BK_RE = /^(BK)?\d+$/i;
const PHONE_RE = /(?:\+?84|0)\d{8,10}/;
const HOUR = 3600 * 1000;
export const MAX_HOLDS = 3; // tối đa 3 NMG cùng giữ chỗ một căn (giống web app booking)

export const BK_STATUS = { holding: "đang giữ", deposited: "đã cọc", sold: "đã bán", cancelled: "đã huỷ", expired: "hết hạn" };
export const UNIT_STATUS = { available: "còn trống", held: "đang giữ", deposited: "đã cọc", sold: "đã bán", locked: "khoá" };

// cách gọi theo giới tính: "anh" / "chị", chưa biết thì "anh/chị"
export const pronoun = (m) => (m?.gender === "male" ? "anh" : m?.gender === "female" ? "chị" : "anh/chị");
// "Nguyễn Văn An" -> "anh An" / "chị An" / "anh/chị An"
// tên để gọi: tên người đó tự giới thiệu khi trò chuyện (callName), không có thì chữ cuối của họ tên đã đăng ký
export const firstName = (m) => m?.callName || String(m?.name || "").trim().split(/\s+/).at(-1) || "";
export const xung = (m) => (firstName(m) ? `${pronoun(m)} ${firstName(m)}` : pronoun(m));
// "anh tên là Thu Thu", "chị tên Hoa nhé", "anh là Thu", "gọi chị là Lan nha" -> { gender, name: "Thu" }; không phải tự giới thiệu thì null.
// Câu có số (SĐT, mã căn), có chữ "khách", hoặc em vừa hỏi tên khách thì bỏ qua: có thể đang đưa thông tin khách.
const INTRO_RE = /^(?:(?:dạ|vâng|ừ|à|em ơi|e ơi|hi|hello|chào em)[\s,.!]+)*(?:(anh|chị|a|c)\s+(tên(?:\s+là)?|là)|(?:cứ\s+)?gọi\s+(anh|chị|a|c)\s+(là))\s+(\p{L}+(?:\s+\p{L}+){0,4})\s*(?:[.,!]|$)/iu;
const NOT_NAME = /(?:^|\s)(?:gì|ai|sao|nào|đâu|người|môi|giới|nmg|ctv|sale|muốn|cần|hỏi|mua|bán|chủ|bạn|đội|trưởng|hỗ|trợ)(?=\s|$)/iu;
export function selfIntro(text, lastReply = "") {
  const s = String(text || "").normalize("NFC").trim();
  if (/\d|khách/iu.test(s) || /khách/iu.test(lastReply) && /tên|sđt|số điện thoại/iu.test(lastReply)) return null;
  const x = INTRO_RE.exec(s);
  if (!x) return null;
  const words = x[5].replace(/(?:\s+(?:nhé|nha|nhe|nè|á|ạ|em|e|đó|đây|nghen|ha))+$/iu, "").split(/\s+/);
  if (NOT_NAME.test(words.join(" "))) return null;
  // "anh là …" dễ là câu khác ("anh là dân văn phòng"): chỉ nhận khi viết hoa như tên riêng
  if (/^là$/i.test(x[2] || "") && !words.every((w) => /^\p{Lu}/u.test(w))) return null;
  const last = words.at(-1);
  return { gender: /^(anh|a)$/i.test(x[1] || x[3]) ? "male" : "female", name: last[0].toUpperCase() + last.slice(1) };
}
// Đoán cách gọi khi người đó tự xưng "anh" / "a" hay "chị" / "c" lúc trò chuyện. Chỉ nhận khi CẢ HAI khớp:
// lời người đó chỉ có một cách xưng, và AI (đọc cả ngữ cảnh) cũng gọi "anh <tên>" / "chị <tên>" trong câu trả lời.
// Mã căn / booking (A02, A-02, BK11) không tính là chữ xưng hô. Lời có nhắc tên trùng tên mình ("khách là anh Thu") thì bỏ qua, có thể đang nói về khách.
export function selfGender(m, saidTexts, reply) {
  const name = firstName(m).toLowerCase();
  if (!name) return null;
  const words = (t) => String(t || "").normalize("NFC").toLowerCase().replace(/\p{L}+-?\d+/gu, " ").split(/[^\p{L}]+/u).filter(Boolean);
  const said = new Set(saidTexts.flatMap(words));
  if (said.has(name)) return null;
  const male = said.has("anh") || said.has("a");
  const female = said.has("chị") || said.has("c");
  if (male === female) return null;
  const r = words(reply);
  const calls = (p) => r.some((w, i) => w === p && r[i + 1] === name);
  if (male && calls("anh") && !calls("chị")) return "male";
  if (female && calls("chị") && !calls("anh")) return "female";
  return null;
}
// đổi "anh/chị" trong tin gửi cho một người thành đúng cách gọi người đó
export function adaptPronoun(text, m) {
  const p = pronoun(m);
  if (p === "anh/chị" || typeof text !== "string") return text;
  return text.replace(/Anh\/chị/g, p[0].toUpperCase() + p.slice(1)).replace(/anh\/chị/g, p);
}

export const fmtTy = (v) => (v / 1e9).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " tỷ";
// dưới 1 triệu thì ghi số đồng (vd cọc thử 2.000đ), trên thì ghi triệu, lẻ 1 chữ số (1,5 triệu)
export const fmtTr = (v) => (Math.abs(v) < 1e6 ? Math.round(v).toLocaleString("vi-VN") + "đ" : (v / 1e6).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) + " triệu");
const fmtTime = (iso) =>
  new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export function createBooking({ store, sendTo, sendMany, sendImageTo = null, remember = () => {}, label, activeAdmins, nmg = null, now = () => Date.now() }) {
  const db = () => store.db;
  // hoa hồng theo người bán: dự án bật cơ chế NMG thì theo hạng, không thì theo % của dự án
  const rateOf = (m, p) => (nmg ? nmg.rateOf(m, p) : p?.commissionRate || 0);
  const pctVN = (v) => `${Number(v).toLocaleString("vi-VN")}%`;
  const project = (id) => db().projects.find((p) => p.id === id) || db().projects[0];
  const leaderOf = (teamId) => store.member(store.team(teamId)?.leaderKey);
  const stamp = () => new Date(now()).toISOString();

  // trạng thái căn suy ra từ booking, giống web app
  function syncUnit(code) {
    const u = store.unit(code);
    if (!u) return;
    const bs = db().bookings.filter((b) => b.unitCode === u.code);
    const has = (st) => bs.some((b) => b.status === st);
    // không có booking trên Zalo: theo trạng thái bên web app (căn đồng bộ từ web app), không thì còn trống
    u.status = has("sold") ? "sold" : has("deposited") ? "deposited" : has("holding") ? "held" : u.locked ? "locked" : u.webStatus || "available";
  }

  // lượt giữ của một căn: booking đang giữ trên Zalo + 1 lượt nếu web app báo căn đang được giữ bên đó
  const holdsOf = (u) => db().bookings.filter((b) => b.unitCode === u.code && b.status === "holding");
  const usedSlots = (u) => holdsOf(u).length + (u.webStatus === "held" ? 1 : 0);
  // còn nhận giữ chỗ: căn trống, hoặc đang giữ nhưng chưa đủ MAX_HOLDS lượt
  const isOpen = (u) => u.status === "available" || (u.status === "held" && usedSlots(u) < MAX_HOLDS);
  const slotNote = (u) => (u.status === "held" ? ` · còn ${MAX_HOLDS - usedSlots(u)}/${MAX_HOLDS} lượt giữ` : "");
  // lý do không giữ được (null = giữ được)
  function holdBlock(u, member, phone) {
    if (!openProject(u.projectId)) return `Dạ tiếc quá, dự án của căn ${u.code} đang tạm ngừng nhận giữ chỗ ạ.`;
    if (!["available", "held"].includes(u.status)) return `Dạ tiếc quá, căn ${u.code} hiện ${UNIT_STATUS[u.status]} rồi ạ. Gõ GIO để xem căn còn trống nhé.`;
    if (usedSlots(u) >= MAX_HOLDS) return `Dạ tiếc quá, căn ${u.code} đã đủ ${MAX_HOLDS} lượt giữ chỗ rồi ạ. Gõ GIO để xem căn khác nhé.`;
    if (member && holdsOf(u).some((b) => b.ctvKey === member.key)) return `Dạ anh/chị đang giữ căn ${u.code} rồi ạ.`;
    if (phone && holdsOf(u).some((b) => b.customerPhone === phone)) return `Dạ khách ${phone} đang được giữ căn ${u.code} rồi ạ.`;
    return null;
  }

  // "GIO A" khớp block "A", "Khu A"; "GIO T1" khớp "Tháp T1"
  const inBlock = (u, b) => {
    if (!b) return true;
    const blk = String(u.block || "").toUpperCase();
    return blk === b || blk.split(/\s+/).at(-1) === b;
  };
  // tìm dự án theo tên NMG gõ / nói: "An Phú", "khu đô thị an phu", "Riverside". Mọi từ (trừ từ chung) phải có trong tên dự án.
  const flat = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const COMMON = new Set(["DU", "AN", "KHU", "DO", "THI", "CAN", "HO", "MAU", "HANG", "GIO", "CUA", "TOAN", "BO", "DANH", "SACH", "XEM", "CAC", "NHUNG"]);
  function findProject(words) {
    const q = flat(words.join(" ")).split(" ").filter(Boolean);
    const key = q.filter((w) => !COMMON.has(w));
    const cand = projectsWithUnits().filter((p) => {
      const name = flat(p.name).split(" ");
      // "An Phú": AN là từ chung nhưng cũng là một phần tên -> xét cả cụm
      return (key.length ? key : q).every((w) => name.includes(w)) && q.some((w) => name.includes(w) && !["KHU", "DU", "MAU", "CAN", "HO", "DO", "THI"].includes(w));
    });
    return cand.length === 1 ? cand[0] : null;
  }
  // căn của dự án đang mở bán (dự án đóng thì không hiện, không nhận giữ chỗ)
  const openProject = (id) => (db().projects.find((p) => p.id === id)?.status || "open") !== "closed";
  const liveUnits = () => db().units.filter((u) => openProject(u.projectId));
  const projectsWithUnits = () => db().projects.filter((p) => openProject(p.id) && db().units.some((u) => u.projectId === p.id));
  const blocksOf = (p) => [...new Set(db().units.filter((u) => u.projectId === p.id).map((u) => String(u.block || "").split(/\s+/).at(-1)).filter(Boolean))];
  // tiền cọc của một căn: căn có mức riêng thì theo căn, không thì theo dự án
  const depositOf = (u, p = project(u?.projectId)) => (u?.deposit > 0 ? u.deposit : p?.deposit || 0);
  // ảnh mã QR chuyển cọc (VietQR, tạo ngay trên máy). null nếu dự án chưa có tài khoản nhận cọc hợp lệ.
  function depositQr(b) {
    const p = project(store.unit(b.unitCode)?.projectId);
    const bin = bankBin(p?.bank?.name);
    if (!bin || !p.bank.account || !(b.deposit > 0)) return null;
    const note = transferNote(`${b.id} ${b.customerName}`);
    return { ...qrPng(vietqrPayload({ bin, account: p.bank.account, amount: b.deposit, note }), 8), filename: `coc-${b.id}.png`, note };
  }
  async function sendDepositQr(member, b) {
    const img = sendImageTo && depositQr(b);
    if (!img) return false;
    return sendImageTo(member, img, `Mã QR chuyển cọc ${b.id} · ${fmtTr(b.deposit)} · căn ${b.unitCode}\nQuét bằng app ngân hàng, số tiền và nội dung "${img.note}" tự điền sẵn ạ.`);
  }
  const bankLine = (p) => (p?.bank?.account ? `${p.bank.name} ${p.bank.account}${p.bank.holder ? " – " + p.bank.holder : ""}` : "");

  // Gộp dự án + căn đọc từ web app (readWebapp) vào giỏ hàng.
  // Căn có booking đang chạy trên Zalo giữ trạng thái của Zalo; căn đó mà bên web app cũng đã giữ / cọc / bán / khoá
  // thì trả về để báo admin (2 hệ thống chưa ghi chung một chỗ). Căn đang có booking mà web app bỏ đi thì giữ lại.
  function applyCatalog({ projects, units }) {
    const ACTIVE = ["holding", "deposited", "sold"];
    const key = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const active = db().bookings.filter((b) => ACTIVE.includes(b.status));
    const bookedKeys = new Set(active.map((b) => key(b.unitCode)));
    const next = units.map((w) => ({ ...w, locked: w.webStatus === "locked", status: w.webStatus }));
    const seen = new Set(next.map((u) => key(u.code)));
    const kept = db().units.filter((u) => bookedKeys.has(key(u.code)) && !seen.has(key(u.code)));
    for (const u of kept) next.push({ ...u, webStatus: undefined, note: "Không còn trên giỏ hàng web app" });
    const pids = new Set(projects.map((p) => p.id));
    const keptProjects = db().projects.filter((p) => !pids.has(p.id) && kept.some((u) => u.projectId === p.id));
    db().projects = [...projects, ...keptProjects];
    db().units = next;
    for (const u of next) syncUnit(u.code);

    const conflicts = [];
    const sent = new Set(db().syncAlerts || []);
    for (const u of next) {
      if (!u.webStatus || u.webStatus === "available" || u.webStatus === "held") continue;
      for (const b of active.filter((x) => key(x.unitCode) === key(u.code))) {
        const k = `${b.id}:${u.webStatus}`;
        if (sent.has(k)) continue;
        sent.add(k);
        conflicts.push({ booking: b, unit: u, webStatus: u.webStatus });
      }
    }
    db().syncAlerts = [...sent].slice(-500);
    db().webSync = { at: stamp(), projects: projects.length, units: units.length };
    store.save();
    return { projects: projects.length, units: units.length, free: next.filter((u) => u.status === "available").length, kept: kept.map((u) => u.code), conflicts };
  }

  const unitLine = (u) => `${u.code} · ${u.kind} ${u.area}m² · hướng ${u.direction} · ${fmtTy(u.price)}`;
  const bkLine = (b, withCtv) => {
    const ctv = store.member(b.ctvKey);
    let s = `${b.id} · căn ${b.unitCode} · ${BK_STATUS[b.status]}`;
    if (b.status === "holding") s += ` đến ${fmtTime(b.holdExpiresAt)}${b.depositReported ? " (đã báo cọc, chờ xác nhận)" : ""}`;
    s += ` · khách ${b.customerName}`;
    if (withCtv) s += ` · NMG ${ctv?.name || "?"}`;
    return s;
  };

  // kiểm tra người này có quyền với booking không
  function canTouch(member, b) {
    if (member.role === "admin") return true;
    if (member.role === "leader") return b.teamId === member.teamId;
    return b.ctvKey === member.key;
  }

  // ---------- lệnh ----------
  async function GIO(ctx, args) {
    if (!liveUnits().length) return ctx.reply("Dạ giỏ hàng hiện chưa có căn nào ạ.");
    const isBlock = args.length === 1 && /^[A-Z]\d{0,2}$/i.test(args[0]);
    const proj = args.length && !isBlock ? findProject(args) : null;
    if (proj) return projectCart(ctx, proj);
    const block = isBlock ? args[0].toUpperCase() : undefined;
    const projs = projectsWithUnits();
    if (!block && projs.length > 1) {
      const lines = projs.map((p) => {
        const all = liveUnits().filter((u) => u.projectId === p.id);
        const bl = blocksOf(p);
        return `• ${p.name}: còn ${all.filter(isOpen).length}/${all.length} căn nhận giữ chỗ${bl.length ? ` (xem: ${bl.map((b) => "GIO " + b).join(", ")})` : ""}`;
      });
      return ctx.reply(`Dạ giỏ hàng ${projs.length} dự án đang mở bán:\n${lines.join("\n")}\nXem chi tiết: CAN <mã căn> · Giữ chỗ: GIU <mã căn> <tên khách> <SĐT khách>`);
    }
    const free = liveUnits().filter((u) => isOpen(u) && inBlock(u, block));
    const total = liveUnits().filter((u) => inBlock(u, block));
    const pName = project(total[0]?.projectId)?.name || "";
    const head = `Giỏ hàng ${pName}${block ? " – block " + block : ""}: còn ${free.length}/${total.length} căn nhận giữ chỗ.`;
    if (!total.length) return ctx.reply(`${head}\nDạ em không thấy khu này ạ. Gõ GIO để xem các khu đang mở nhé.`);
    const bl = [...new Set(total.map((u) => String(u.block || "").split(/\s+/).at(-1)).filter(Boolean))];
    const filter = !block && bl.length > 1 ? `\nLọc theo khu: ${bl.slice(0, 6).map((b) => "GIO " + b).join(" · ")}` : "";
    return ctx.reply(`${head}\n${unitList(total)}${filter}\n\nXem một căn: gõ CAN <mã căn>. Giữ chỗ: nhắn em mã căn, tên và SĐT khách ạ.`);
  }

  // danh sách căn trong giỏ: căn còn trống lên trên; căn đã có booking (đang giữ / đã cọc / đã bán) xuống dưới, vẫn hiện.
  // Căn admin khoá không hiện. Căn đang giữ mà còn lượt thì ghi rõ vẫn nhận giữ.
  const BOOKED_ORDER = { held: 0, deposited: 1, sold: 2 };
  const bookedNote = (u) =>
    u.status === "held" ? (isOpen(u) ? ` · đang giữ, còn ${MAX_HOLDS - usedSlots(u)}/${MAX_HOLDS} lượt` : ` · đang giữ, đủ ${MAX_HOLDS} lượt`) : ` · ${UNIT_STATUS[u.status]}`;
  function unitList(units, { maxFree = 10, maxBooked = 5 } = {}) {
    const free = units.filter((u) => u.status === "available");
    const booked = units.filter((u) => u.status in BOOKED_ORDER).sort((a, b) => BOOKED_ORDER[a.status] - BOOKED_ORDER[b.status] || (isOpen(b) ? 1 : 0) - (isOpen(a) ? 1 : 0));
    const out = free.slice(0, maxFree).map(unitLine);
    if (free.length > maxFree) out.push(`… và ${free.length - maxFree} căn trống nữa.`);
    if (!free.length) out.push("Dạ tiếc quá, hiện không còn căn trống ạ.");
    if (booked.length) {
      out.push(`Đã có booking (${booked.length}):`);
      out.push(...booked.slice(0, maxBooked).map((u) => unitLine(u) + bookedNote(u)));
      if (booked.length > maxBooked) out.push(`… và ${booked.length - maxBooked} căn nữa.`);
    }
    return out.join("\n");
  }

  // giỏ hàng một dự án, gợi ý lọc theo khu / tháp
  function projectCart(ctx, p) {
    const total = liveUnits().filter((u) => u.projectId === p.id);
    const bl = blocksOf(p);
    const head = `Giỏ hàng ${p.name}: còn ${total.filter(isOpen).length}/${total.length} căn nhận giữ chỗ.`;
    const filter = bl.length > 1 ? `\nLọc theo khu: ${bl.map((b) => "GIO " + b).join(" · ")}` : "";
    return ctx.reply(`${head}\n${unitList(total)}${filter}\nXem chi tiết: CAN <mã căn> · Giữ chỗ: GIU <mã căn> <tên khách> <SĐT khách>`);
  }

  async function CAN(ctx, args) {
    const u = store.unit(args[0]);
    // căn của dự án tạm ngừng: coi như không có (admin vẫn xem được)
    if (!u || (ctx.member?.role !== "admin" && !openProject(u.projectId))) return ctx.reply(`Dạ tiếc quá, em không thấy căn ${args[0]} trong giỏ hàng ạ. Gõ GIO để xem các căn đang mở nhé.`);
    const p = project(u.projectId);
    const lines = [`Căn ${u.code} – ${/^(khu|tháp|block|toà|tòa|lô)\b/i.test(u.block) ? u.block : "block " + u.block}${projectsWithUnits().length > 1 && p ? " · " + p.name : ""}`, `${u.kind}, ${u.area}m², hướng ${u.direction}`, `Giá: ${fmtTy(u.price)}`, `Trạng thái: ${UNIT_STATUS[u.status]}${u.status === "held" ? ` (${usedSlots(u)}/${MAX_HOLDS} lượt giữ)` : ""}`];
    if (u.note) lines.push(`Ghi chú: ${u.note}`);
    if (isOpen(u) && p) {
      const rate = rateOf(ctx.member, p);
      lines.push(`Hoa hồng ${pctVN(rate)} ≈ ${fmtTr((u.price * rate) / 100)} (trước thuế)`);
      const x = p.nmg && nmg?.exclusiveOf(u.code);
      if (x) lines.push(x.memberKey === ctx.member?.key ? "Căn độc quyền của anh/chị: bán được nhận thêm 0,5%." : "Căn có người quản lý độc quyền, giữ chỗ xong bạn ấy sẽ cùng hỗ trợ tư vấn.");
      if (depositOf(u, p)) lines.push(`Cọc giữ chỗ: ${fmtTr(depositOf(u, p))}`);
      lines.push(`Giữ chỗ: GIU ${u.code} <tên khách> <SĐT khách>`);
    }
    return ctx.reply(lines.join("\n"));
  }

  async function GIU(ctx, args, raw) {
    const m = ctx.member;
    const u = store.unit(args[0]);
    if (!u) return ctx.reply(`Dạ tiếc quá, em không thấy căn ${args[0]} trong giỏ hàng ạ. Gõ GIO để xem các căn đang mở nhé.`);
    const rest = raw.split(/\s+/).slice(2).join(" ");
    const phone = (rest.match(PHONE_RE) || [""])[0];
    const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
    const blocked = holdBlock(u, m, phone);
    if (blocked) return ctx.reply(blocked);
    if (!name || !phone) return ctx.reply(`Dạ cho em xin tên và SĐT khách ạ.\nVí dụ: GIU ${u.code} Trần Văn Bình 0901234567`);
    // chính sách: mỗi khách giữ tối đa 2 căn cùng lúc
    const active = db().bookings.filter((b) => b.customerPhone === phone && (b.status === "holding" || b.status === "deposited"));
    if (active.length >= 2) return ctx.reply(`Dạ tiếc quá, khách ${phone} đang giữ ${active.length} căn rồi ạ (${active.map((b) => b.unitCode).join(", ")}). Mỗi khách giữ tối đa 2 căn cùng lúc, huỷ bớt một căn thì giữ được căn mới ạ.`);
    const p = project(u.projectId);
    const b = {
      id: `BK${store.next("booking")}`,
      unitCode: u.code,
      ctvKey: m.key,
      teamId: m.teamId,
      customerName: name,
      customerPhone: phone,
      price: u.price,
      rate: rateOf(m, p),
      deposit: depositOf(u, p),
      status: "holding",
      holdExpiresAt: new Date(now() + p.holdHours * HOUR).toISOString(),
      depositReported: false,
      warned: false,
      createdAt: stamp(),
      updatedAt: stamp(),
    };
    db().bookings.push(b);
    b.position = usedSlots(u); // lượt giữ thứ mấy của căn
    syncUnit(u.code);
    store.save();
    if (m.role === "ctv") {
      await sendTo(leaderOf(m.teamId), `📌 ${label(m)} giữ căn ${u.code} · ${fmtTy(u.price)}\nKhách: ${name} – ${phone}\n${b.id} · lượt ${b.position}/${MAX_HOLDS} · hết hạn ${fmtTime(b.holdExpiresAt)}`);
    }
    await ctx.reply(
      `🎉 Dạ tuyệt quá, em đã giữ căn ${u.code} cho khách ${name} rồi ạ! Mã booking ${b.id}, giữ đến ${fmtTime(b.holdExpiresAt)} (${p.holdHours} giờ).${b.position > 1 ? `\nĐây là lượt giữ thứ ${b.position}/${MAX_HOLDS} của căn, khách nào được xác nhận cọc trước thì được căn ạ.` : ""}\n` +
        `Khách chuyển cọc ${fmtTr(b.deposit)} vào tài khoản ${bankLine(p) || "công ty"}, nội dung: ${b.id} ${name}
Chuyển xong anh/chị báo: COC ${b.id}`
    );
    await sendDepositQr(m, b); // ảnh QR chuyển cọc gửi ngay sau, NMG chuyển tiếp cho khách quét
    await nmg?.onHold(b, m);
  }

  async function BK(ctx) {
    const list = db().bookings.filter((b) => b.ctvKey === ctx.member.key && b.status !== "cancelled").slice(-15);
    if (!list.length) return ctx.reply(`Dạ ${xung(ctx.member)} chưa có booking nào ạ.`);
    return ctx.reply(`Dạ đây là booking của ${xung(ctx.member)} ạ:\n` + list.map((b) => bkLine(b)).join("\n"));
  }

  async function BKDOI(ctx) {
    const list = db().bookings.filter((b) => b.teamId === ctx.member.teamId && ["holding", "deposited", "sold"].includes(b.status));
    if (!list.length) return ctx.reply("Các NMG anh/chị hỗ trợ chưa có booking nào đang chạy.");
    const sold = list.filter((b) => b.status === "sold").reduce((s, b) => s + b.price, 0);
    return ctx.reply(`Booking của NMG anh/chị hỗ trợ (${list.length}):\n${list.map((b) => bkLine(b, true)).join("\n")}\nDoanh số đã bán: ${fmtTy(sold)}`);
  }

  async function BKALL(ctx) {
    const list = db().bookings.filter((b) => b.status === "holding" || b.status === "deposited");
    const waiting = list.filter((b) => b.depositReported && b.status === "holding");
    if (!list.length) return ctx.reply("Không có booking nào đang giữ hoặc đã cọc.");
    let s = `Đang giữ / đã cọc (${list.length}):\n${list.map((b) => bkLine(b, true)).join("\n")}`;
    if (waiting.length) s += `\n\nChờ xác nhận cọc: ${waiting.map((b) => "XNCOC " + b.id).join(", ")}`;
    return ctx.reply(s);
  }

  async function COC(ctx, args) {
    const b = store.booking(args[0]);
    if (!b || !canTouch(ctx.member, b)) return ctx.reply("Dạ tiếc quá, em không thấy booking này ạ. Gõ BK để xem mã nhé.");
    if (b.status !== "holding") return ctx.reply(`Dạ tiếc quá, ${b.id} hiện ${BK_STATUS[b.status]} nên không báo cọc được nữa ạ.`);
    if (b.depositReported) return ctx.reply(`Dạ vâng, ${b.id} đã báo cọc rồi, phòng kinh doanh đang kiểm tra ạ.`);
    b.depositReported = true;
    b.updatedAt = stamp();
    store.save();
    // tiền đã về trước (đúng mã, đủ tiền) thì xác nhận luôn
    const tx = db().bankTx.find((t) => t.status === "waiting" && t.bookingId === b.id);
    if (tx) {
      await matchTx(b, tx);
      return ctx.reply(`🎉 Dạ chúc mừng anh/chị! Tiền cọc ${b.id} đã về, em xác nhận cọc luôn ạ.`);
    }
    const ctv = store.member(b.ctvKey);
    const msg = `💰 ${label(ctv)} báo đã nhận cọc\nCăn ${b.unitCode} · ${b.id} · ${fmtTr(b.deposit)}\nKhách: ${b.customerName}`;
    await sendMany(activeAdmins(), `${msg}\nKiểm tra tài khoản công ty rồi xác nhận: XNCOC ${b.id}`);
    if (ctx.member.role === "ctv") await sendTo(leaderOf(b.teamId), msg);
    return ctx.reply(`Dạ tuyệt quá, em đã ghi nhận cọc ${b.id}! Phòng kinh doanh xác nhận xong em báo ngay, căn vẫn được giữ ạ.`);
  }

  async function XNCOC(ctx, args) {
    const b = store.booking(args[0]);
    if (!b) return ctx.reply("Không tìm thấy booking. Gõ BKALL để xem.");
    if (b.status !== "holding") return ctx.reply(`${b.id} hiện ${BK_STATUS[b.status]}.`);
    await confirmDeposit(b, { by: ctx.member.key });
    return ctx.reply(`Đã xác nhận cọc ${b.id}.`);
  }

  // dùng chung cho admin xác nhận tay (XNCOC) và tự đối chiếu tin ngân hàng
  async function confirmDeposit(b, { by, tx = null }) {
    Object.assign(b, { status: "deposited", depositedAt: stamp(), updatedAt: stamp(), confirmedBy: tx ? `bank:${tx.id}` : by });
    // căn đã có khách cọc: các lượt giữ khác của căn này tự huỷ (ai được xác nhận cọc trước thì được căn)
    const losers = db().bookings.filter((x) => x !== b && x.unitCode === b.unitCode && x.status === "holding");
    for (const x of losers) Object.assign(x, { status: "cancelled", updatedAt: stamp(), cancelReason: `căn đã được cọc qua ${b.id}` });
    syncUnit(b.unitCode);
    store.save();
    for (const x of losers) {
      const msgLose = `Dạ tiếc quá, căn ${x.unitCode} đã có khách khác được xác nhận cọc nên ${x.id} (khách ${x.customerName}) tự huỷ ạ. Gõ GIO để xem căn khác nhé.`;
      await sendTo(store.member(x.ctvKey), msgLose);
      await sendTo(leaderOf(x.teamId), `❌ ${x.id} · căn ${x.unitCode} tự huỷ (căn đã cọc qua ${b.id})`);
    }
    const how = tx ? ` (tiền đã về tài khoản công ty, ${fmtTr(tx.amount)})` : "";
    const msg = `✅ Đã xác nhận cọc ${b.id}${how} – căn ${b.unitCode}, khách ${b.customerName}. Giữ chỗ có hiệu lực 7 ngày, hẹn khách ký hợp đồng.`;
    await sendTo(store.member(b.ctvKey), msg);
    await sendTo(leaderOf(b.teamId), msg);
    await nmg?.onDeposit(b);
  }

  // ---------- tin báo tiền vào từ điện thoại giữ tài khoản ----------
  // Quy tắc tự xác nhận (cả hai điều kiện): nội dung chuyển khoản có mã booking đang giữ, số tiền >= tiền cọc,
  // VÀ NMG đã báo cọc (COC). Tiền về trước thì chờ NMG báo; NMG báo trước thì chờ tiền về.
  // Mọi trường hợp khác báo admin xử lý tay, không tự xác nhận.
  async function onBankMessage(parsed, { from = "" } = {}) {
    // điện thoại / app chuyển tiếp hay gửi lặp. Tin ngân hàng có giờ + số dư nên 2 giao dịch thật không trùng chữ.
    const dup = db().bankTx.find((t) => t.text === parsed.text);
    if (dup) return { ...dup, status: "duplicate" };
    const tx = {
      id: `NH${store.next("bank")}`, at: stamp(), from, text: parsed.text, amount: parsed.amount,
      content: parsed.content, bookingId: parsed.bookingId, status: "unmatched", note: "",
    };
    db().bankTx.push(tx);
    const head = `🏦 Tiền vào ${fmtTr(tx.amount)} (${tx.id}), nội dung: "${tx.content}".`;
    const b = tx.bookingId ? store.booking(tx.bookingId) : null;
    if (!b) {
      tx.note = tx.bookingId ? `không có booking ${tx.bookingId}` : "nội dung không có mã booking";
      store.save();
      await sendMany(activeAdmins(), `${head}\nKhông tự xác nhận được: ${tx.note}. Kiểm tra rồi XNCOC <mã booking> nếu đúng là tiền cọc.`);
      return tx;
    }
    tx.bookingId = b.id;
    if (b.status !== "holding") {
      tx.status = "late";
      tx.note = `${b.id} hiện ${BK_STATUS[b.status]}`;
      store.save();
      await sendMany(activeAdmins(), `${head}\n${tx.note}, không tự xác nhận. Phòng kinh doanh xử lý (giữ lại căn hoặc hoàn tiền cho khách).`);
      return tx;
    }
    if (tx.amount < b.deposit) {
      tx.status = "short";
      tx.note = `thiếu so với cọc ${fmtTr(b.deposit)}`;
      store.save();
      await sendMany(activeAdmins(), `${head}\n${b.id}: số tiền ${tx.note}, không tự xác nhận. Đủ thì XNCOC ${b.id}.`);
      await sendTo(store.member(b.ctvKey), `🏦 Tài khoản công ty nhận ${fmtTr(tx.amount)} cho ${b.id}, chưa đủ cọc ${fmtTr(b.deposit)}. Anh/chị báo khách chuyển thêm nhé.`);
      return tx;
    }
    if (!b.depositReported) {
      tx.status = "waiting";
      b.bankTxId = tx.id; // tiền đã về: không để giữ chỗ tự hết hạn trong lúc chờ NMG báo
      store.save();
      await sendTo(store.member(b.ctvKey), `🏦 Tài khoản công ty đã nhận ${fmtTr(tx.amount)} ghi mã ${b.id} (căn ${b.unitCode}). Đúng là khách ${b.customerName} chuyển cọc thì anh/chị báo: COC ${b.id}`);
      await sendMany(activeAdmins(), `${head}\nKhớp ${b.id}, chờ NMG báo cọc rồi tự xác nhận.`);
      return tx;
    }
    await matchTx(b, tx);
    return tx;
  }

  async function matchTx(b, tx) {
    tx.status = "matched";
    b.bankTxId = tx.id;
    await confirmDeposit(b, { tx });
    await sendMany(activeAdmins(), `🤖 Tự xác nhận cọc ${b.id} (căn ${b.unitCode}, khách ${b.customerName}): NMG đã báo cọc và tài khoản nhận ${fmtTr(tx.amount)} (${tx.id}, nội dung "${tx.content}"). Sai thì HUY ${b.id}.`);
  }

  async function BAN(ctx, args) {
    const b = store.booking(args[0]);
    if (!b) return ctx.reply("Không tìm thấy booking. Gõ BKALL để xem.");
    if (b.status !== "deposited") return ctx.reply(`${b.id} hiện ${BK_STATUS[b.status]}. Chỉ booking đã cọc mới chốt bán được.`);
    Object.assign(b, { status: "sold", soldAt: stamp(), updatedAt: stamp() });
    const amount = Math.round((b.price * b.rate) / 100);
    db().commissions.push({ bookingId: b.id, ctvKey: b.ctvKey, amount, rate: b.rate, status: "pending", paidAt: null, createdAt: stamp() });
    syncUnit(b.unitCode);
    store.save();
    const ctv = store.member(b.ctvKey);
    await sendTo(ctv, `🎉 Chúc mừng! Căn ${b.unitCode} (${b.id}) đã ký hợp đồng. Hoa hồng ${pctVN(b.rate)} = ${fmtTr(amount)} (trước thuế), chi theo chính sách. Gõ HH để xem.`);
    await sendTo(leaderOf(b.teamId), `🎉 ${label(ctv)} bán được căn ${b.unitCode} · ${fmtTy(b.price)}`);
    await nmg?.onSold(b);
    return ctx.reply(`Đã chốt bán ${b.id}, ghi hoa hồng ${fmtTr(amount)} cho ${label(ctv)}.`);
  }

  async function TRAHH(ctx, args) {
    const id = store.booking(args[0])?.id;
    const all = db().commissions.filter((x) => x.bookingId === id);
    if (!all.length) return ctx.reply("Không có hoa hồng cho booking này.");
    const due = all.filter((x) => x.status === "pending");
    const review = all.some((x) => x.status === "review") ? `\nPhí độc quyền còn chờ kiểm tra: TRẢ PHÍ ${id} hoặc THU PHÍ ${id}.` : "";
    if (!due.length) return ctx.reply(`Hoa hồng ${id} đã chi rồi.${review}`);
    for (const c of due) Object.assign(c, { status: "paid", paidAt: stamp() });
    store.save();
    for (const c of due) await sendTo(store.member(c.ctvKey), `💵 Công ty đã chi ${c.kind === "exclusive" ? "phí độc quyền" : "hoa hồng"} ${fmtTr(c.amount)} cho booking ${id}.`);
    return ctx.reply(`Đã ghi chi hoa hồng ${id}.${review}`);
  }

  async function HH(ctx) {
    const list = db().commissions.filter((c) => c.ctvKey === ctx.member.key);
    if (!list.length) return ctx.reply(`Dạ ${xung(ctx.member)} chưa có hoa hồng nào ạ.`);
    const sum = (st) => list.filter((c) => c.status === st).reduce((s, c) => s + c.amount, 0);
    return ctx.reply(
      `Dạ hoa hồng của ${xung(ctx.member)} (trước thuế) ạ:\n` +
        list.map((c) => `${c.bookingId}${c.kind === "exclusive" ? " · phí độc quyền" : ""} · ${fmtTr(c.amount)} · ${{ paid: "đã chi", review: "chờ kiểm tra", revoked: "đã thu hồi" }[c.status] || "chờ chi"}`).join("\n") +
        `\nĐã chi: ${fmtTr(sum("paid"))} · Chờ chi: ${fmtTr(sum("pending"))}`
    );
  }

  async function HUY(ctx, args) {
    const m = ctx.member;
    const b = store.booking(args[0]);
    if (!b || !canTouch(m, b)) return ctx.reply("Dạ tiếc quá, em không thấy booking này ạ. Gõ BK để xem mã nhé.");
    if (b.status === "deposited" && m.role !== "admin") return ctx.reply(`Dạ tiếc quá, ${b.id} đã cọc nên phòng kinh doanh mới huỷ được ạ. Nhắn GAP <lý do> để em báo người hỗ trợ ạ.`);
    if (b.status !== "holding" && b.status !== "deposited") return ctx.reply(`Dạ ${b.id} hiện ${BK_STATUS[b.status]}, không cần huỷ ạ.`);
    Object.assign(b, { status: "cancelled", updatedAt: stamp() });
    syncUnit(b.unitCode);
    store.save();
    if (b.ctvKey !== m.key) await sendTo(store.member(b.ctvKey), `Booking ${b.id} (căn ${b.unitCode}) đã bị huỷ bởi ${m.name}.`);
    if (m.role === "ctv") await sendTo(leaderOf(b.teamId), `❌ ${label(m)} huỷ giữ căn ${b.unitCode} · ${b.id}`);
    return ctx.reply(`Dạ vâng, em đã huỷ ${b.id}, căn ${b.unitCode} trở lại giỏ hàng ạ.`);
  }

  const none = (a) => a.length === 0;
  const oneBk = (a) => a.length === 1 && BK_RE.test(a[0]);
  // roles: ai được dùng; priv: lệnh có dữ liệu riêng (SĐT khách, hoa hồng) — không chạy trong nhóm
  const TABLE = {
    // GIO / GIO A (khu, tháp) / GIO An Phú (tên dự án). Câu khác bắt đầu bằng "giỏ…" thì để AI trả lời.
    GIO: { roles: ["admin", "leader", "ctv"], match: (a) => none(a) || (a.length === 1 && /^[A-Z]\d{0,2}$/i.test(a[0])) || !!findProject(a), fn: GIO },
    CAN: { roles: ["admin", "leader", "ctv"], match: (a) => a.length === 1 && UNIT_RE.test(a[0]), fn: CAN },
    GIU: { roles: ["leader", "ctv"], priv: true, match: (a) => a.length >= 2 && UNIT_RE.test(a[0]), fn: GIU },
    BK: { roles: ["leader", "ctv"], priv: true, match: none, fn: BK },
    COC: { roles: ["leader", "ctv"], priv: true, match: oneBk, fn: COC },
    HUY: { roles: ["admin", "leader", "ctv"], priv: true, match: oneBk, fn: HUY },
    HH: { roles: ["leader", "ctv"], priv: true, match: none, fn: HH },
    BKDOI: { roles: ["leader"], priv: true, match: none, fn: BKDOI },
    BKALL: { roles: ["admin"], priv: true, match: none, fn: BKALL },
    XNCOC: { roles: ["admin"], priv: true, match: oneBk, fn: XNCOC },
    BAN: { roles: ["admin"], priv: true, match: oneBk, fn: BAN },
    TRAHH: { roles: ["admin"], priv: true, match: oneBk, fn: TRAHH },
  };

  // trả về { fn, priv } nếu tin nhắn đúng là lệnh giỏ hàng, ngược lại null
  function route(role, cmd, args) {
    const t = TABLE[cmd];
    return t && t.roles.includes(role) && t.match(args) ? t : null;
  }

  // Hết hạn giữ chỗ + hỏi khéo MỘT lần khi còn 1 giờ mà NMG chưa báo cọc. Booking đã báo cọc thì không tự huỷ (chờ admin xác nhận).
  async function expireHolds() {
    const t = now();
    for (const b of db().bookings) {
      if (b.status !== "holding" || b.depositReported || b.bankTxId) continue;
      const left = Date.parse(b.holdExpiresAt) - t;
      const ctv = store.member(b.ctvKey);
      if (left <= 0) {
        Object.assign(b, { status: "expired", updatedAt: stamp() });
        syncUnit(b.unitCode);
        await sendTo(ctv, `⌛ ${b.id} (căn ${b.unitCode}) đã hết hạn giữ chỗ, căn trở lại giỏ hàng.`);
        await sendTo(leaderOf(b.teamId), `⌛ Hết hạn giữ căn ${b.unitCode} · ${b.id}\nNMG: ${label(ctv)}`);
      } else if (left <= HOUR && !b.warned) {
        b.warned = true;
        const ask = `Dạ không biết khách ${b.customerName} mình đã chuyển cọc chưa anh/chị ha?`;
        await sendTo(ctv, ask);
        if (ctv) remember(ctv.key, ask); // để AI hiểu khi NMG đáp "rồi em" / "chưa em"
      }
    }
    store.save();
  }

  // Giỏ hàng hiện tại cho AI đọc. inGroup: bỏ thông tin khách để không lộ trong nhóm.
  function cartContext(member, { inGroup = false } = {}) {
    if (!liveUnits().length) return "";
    const projs = projectsWithUnits();
    const lines = [`Cập nhật lúc ${fmtTime(stamp())}.${db().webSync && !db().catalogOwned ? " Đồng bộ từ web app booking, hoa hồng / giữ tạm / tiền cọc dưới đây là số chính thức của từng dự án." : ""}`];
    for (const p of projs) {
      const info = [p.location && `vị trí ${p.location}`, p.developer && `chủ đầu tư ${p.developer}`].filter(Boolean).join(", ");
      lines.push(`Dự án: ${p.name}${info ? " (" + info + ")" : ""}. ${p.nmg ? "Hoa hồng theo hạng: Connector 2,5%, Partner 2,5%, Elite 3,5%" : `Hoa hồng ${pctVN(p.commissionRate)}`}, giữ tạm ${p.holdHours} giờ, cọc ${fmtTr(p.deposit || 0)}.${bankLine(p) ? " Tài khoản nhận cọc: " + bankLine(p) + "." : ""}${p.description ? " " + p.description : ""}`);
    }
    const free = liveUnits().filter(isOpen);
    lines.push(`Căn còn nhận giữ chỗ (${free.length}; mỗi căn tối đa ${MAX_HOLDS} NMG cùng giữ, khách nào được xác nhận cọc trước thì được căn):`);
    for (const u of free) lines.push(`- ${unitLine(u)}${u.deposit > 0 ? " · cọc " + fmtTr(u.deposit) : ""}${slotNote(u)}${projs.length > 1 ? " · " + (project(u.projectId)?.name || "") : ""}`);
    const count = {};
    for (const u of liveUnits()) count[u.status] = (count[u.status] || 0) + 1;
    lines.push(`Tổng: ${Object.entries(count).map(([k, v]) => `${UNIT_STATUS[k]} ${v}`).join(", ")}.`);
    if (!inGroup) {
      const mine =
        member.role === "leader"
          ? db().bookings.filter((b) => b.teamId === member.teamId && ["holding", "deposited", "sold"].includes(b.status))
          : db().bookings.filter((b) => b.ctvKey === member.key && b.status !== "cancelled");
      if (mine.length) {
        lines.push(member.role === "leader" ? "Booking của các NMG người hỏi đang hỗ trợ:" : "Booking của người hỏi:");
        for (const b of mine.slice(-10)) lines.push(`- ${bkLine(b, member.role === "leader")}`);
      }
    }
    return lines.join("\n");
  }

  // AI đề xuất thao tác (GIU/COC/HUY) -> kiểm tra trước, mô tả để người dùng xác nhận.
  // Chỉ đọc, không đổi dữ liệu. Lệnh thật vẫn chạy qua route() nên mọi kiểm tra được làm lại lúc thực hiện.
  function preview(member, action) {
    const { cmd, args } = action;
    if (!route(member.role, cmd, args)) return { ok: false, text: "Dạ thao tác này em chưa hỗ trợ được cho anh/chị ạ. Anh/chị nhắn GAP <nội dung> để em chuyển người hỗ trợ nhé." };
    if (cmd === "GIU") {
      const u = store.unit(args[0]);
      if (!u) return { ok: false, text: `Dạ tiếc quá, em không thấy căn ${args[0]} trong giỏ hàng ạ. Gõ GIO để xem các căn đang mở nhé.` };
      const rest = args.slice(1).join(" ");
      const phone = (rest.match(PHONE_RE) || [""])[0];
      const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
      const blocked = holdBlock(u, member, phone);
      if (blocked) return { ok: false, text: blocked };
      if (!name || !phone) return { ok: false, text: "Dạ anh/chị cho em xin thêm tên và số điện thoại khách để em giữ căn nhé." };
      const p = project(u.projectId);
      return { ok: true, text: `Giữ căn ${unitLine(u)} cho khách ${name} – ${phone}, giữ tạm ${p.holdHours} giờ.` };
    }
    const b = store.booking(args[0]);
    if (!b || !canTouch(member, b)) return { ok: false, text: "Dạ tiếc quá, em không thấy booking này ạ. Gõ BK để xem mã nhé." };
    if (cmd === "COC") {
      if (b.status !== "holding") return { ok: false, text: `Dạ ${b.id} hiện ${BK_STATUS[b.status]} nên không báo cọc được nữa ạ.` };
      if (b.depositReported) return { ok: false, text: `Dạ vâng, ${b.id} đã báo cọc rồi, phòng kinh doanh đang kiểm tra ạ.` };
      return { ok: true, text: `Báo khách ${b.customerName} đã chuyển cọc ${fmtTr(b.deposit)} cho căn ${b.unitCode} (${b.id}).` };
    }
    if (b.status === "deposited" && member.role !== "admin") return { ok: false, text: `Dạ ${b.id} khách đã cọc rồi nên phải phòng kinh doanh huỷ ạ. Anh/chị nhắn GAP <lý do> để em báo người hỗ trợ nhé.` };
    if (b.status !== "holding" && b.status !== "deposited") return { ok: false, text: `Dạ ${b.id} hiện ${BK_STATUS[b.status]}, không cần huỷ ạ.` };
    return { ok: true, text: `Huỷ ${b.id}: căn ${b.unitCode}, khách ${b.customerName}. Căn sẽ trở lại giỏ hàng.` };
  }

  // ---------- nhập giỏ hàng trên trang quản trị (khi không lấy từ web app nữa) ----------
  const num = (v) => {
    const s = String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!s) return 0;
    // "3,14 tỷ", "3.14 ty", "3140 triệu", "3.140.000.000", "3140000000"
    const unit = /t[ỷy]/.test(s) ? 1e9 : /tri[ệe]u|tr\b/.test(s) ? 1e6 : 1;
    let n = s.replace(/[^\d.,]/g, "");
    if (unit > 1) n = n.replace(/\./g, "").replace(",", ".");
    else n = n.replace(/[.,](?=\d{3}(\D|$))/g, "").replace(",", ".");
    const x = Number(n);
    return Number.isFinite(x) ? Math.round(x * unit) : 0;
  };
  const text = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

  function upsertProject(d) {
    const name = text(d.name, 120);
    if (!name) throw new Error("Dự án cần có tên");
    let p = d.id ? db().projects.find((x) => x.id === d.id) : null;
    if (!p) {
      let id;
      do id = `P${store.next("project")}`; while (db().projects.some((x) => x.id === id)); // web app có thể đã dùng P1, P2…
      p = { id, source: "admin" };
      db().projects.push(p);
    }
    Object.assign(p, {
      name,
      location: text(d.location),
      developer: text(d.developer),
      description: text(d.description, 500),
      commissionRate: Math.max(0, Number(String(d.commissionRate ?? 0).replace(",", ".")) || 0),
      nmg: d.nmg === true || d.nmg === "1", // hoa hồng theo hạng NMG + căn độc quyền
      holdHours: Math.max(1, Math.round(Number(d.holdHours) || 24)),
      deposit: num(d.deposit),
      bank: text(d.bankAccount) ? { name: text(d.bankName, 80), account: text(d.bankAccount, 40), holder: text(d.bankHolder, 80) } : null,
      status: d.status === "closed" ? "closed" : "open",
    });
    store.save();
    return p;
  }

  // trạng thái gốc admin đặt: available | locked | sold (đã bán ngoài hệ thống). Booking trên Zalo vẫn đè lên.
  function setBase(u, base) {
    u.locked = base === "locked";
    u.webStatus = base === "sold" ? "sold" : undefined;
  }

  function upsertUnit(d) {
    const code = text(d.code, 20).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code)) throw new Error(`Mã căn "${d.code}" không hợp lệ`);
    const p = db().projects.find((x) => x.id === d.projectId);
    if (!p) throw new Error("Chưa chọn dự án");
    let u = db().units.find((x) => x.code.toUpperCase() === code);
    if (u && u.projectId !== p.id) throw new Error(`Mã căn ${code} đã có ở dự án khác`);
    if (!u) {
      u = { code, projectId: p.id, status: "available" };
      db().units.push(u);
    }
    Object.assign(u, {
      block: text(d.block, 40),
      kind: text(d.kind, 40),
      area: Number(String(d.area ?? "").replace(",", ".")) || 0,
      direction: text(d.direction, 30),
      price: num(d.price),
      note: text(d.note, 200),
      deposit: num(d.deposit) || undefined, // trống = theo mức cọc của dự án
    });
    if (d.base) setBase(u, d.base);
    syncUnit(u.code);
    store.save();
    return u;
  }

  function deleteUnit(code) {
    const u = store.unit(code);
    if (!u) throw new Error("Không có căn này");
    if (db().bookings.some((b) => b.unitCode === u.code && ["holding", "deposited", "sold"].includes(b.status))) throw new Error(`Căn ${u.code} đang có booking, không xoá được`);
    if (nmg?.exclusiveOf(u.code)) throw new Error(`Căn ${u.code} đang giao độc quyền, thu hồi trước rồi mới xoá`);
    db().units = db().units.filter((x) => x !== u);
    store.save();
  }

  // dán từ Excel: mỗi dòng "Mã | Khu/Tháp | Loại | Diện tích | Hướng | Giá" (cách nhau bằng Tab hoặc dấu ;). Dòng tiêu đề tự bỏ qua.
  function importUnits(projectId, raw) {
    const out = { added: 0, updated: 0, errors: [] };
    const lines = String(raw || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const [i, line] of lines.entries()) {
      const c = line.split(/\t|;/).map((x) => x.trim());
      if (i === 0 && /m[ãa]/i.test(c[0]) && !/\d/.test(c[0])) continue; // tiêu đề
      if (c.length < 6) {
        out.errors.push(`Dòng ${i + 1}: cần đủ 6 cột (mã, khu, loại, diện tích, hướng, giá)`);
        continue;
      }
      try {
        const existed = !!store.unit(c[0]);
        upsertUnit({ projectId, code: c[0], block: c[1], kind: c[2], area: c[3], direction: c[4], price: c[5], note: c[6] || "" });
        existed ? out.updated++ : out.added++;
      } catch (e) {
        out.errors.push(`Dòng ${i + 1}: ${e.message}`);
      }
    }
    return out;
  }

  // thôi lấy từ web app: giữ danh sách hiện có làm giỏ hàng của bot; lượt giữ bên web app không còn tính
  function ownCatalog() {
    db().catalogOwned = true;
    for (const p of db().projects) p.source = p.source === "web" ? "web-copy" : p.source;
    for (const u of db().units) {
      if (u.webStatus === "held" || u.webStatus === "available") u.webStatus = undefined;
      else if (u.webStatus === "deposited") u.webStatus = "sold"; // đã cọc bên web app: coi như không còn bán
      syncUnit(u.code);
    }
    store.save();
  }

  return { route, expireHolds, cartContext, syncUnit, preview, onBankMessage, applyCatalog, usedSlots, depositOf, depositQr, upsertProject, upsertUnit, deleteUnit, importUnits, ownCatalog, parsePrice: num };
}

// ---------- dữ liệu thử: 36 căn block A/B/C, giá khớp bảng giá trong test/knowledge/du-an-mau.md ----------
export function seedCart(store) {
  const db = store.db;
  db.projects = [{ id: "P1", name: "Khu nhà phố Mẫu", commissionRate: 1.5, holdHours: 24, deposit: 100_000_000 }];
  const base = { A: [5.2, 6.0], B: [4.8, 5.5], C: [4.5, 5.0] };
  const dirs = ["Đông", "Tây", "Nam", "Bắc", "Đông Nam", "Tây Bắc"];
  db.units = [];
  for (const block of ["A", "B", "C"]) {
    const [lo, hi] = base[block];
    for (let i = 1; i <= 12; i++) {
      const corner = i === 1 || i === 12;
      const area = 80 + ((i * 7) % 41); // 80–120 m²
      let price = lo + ((hi - lo) * (area - 80)) / 40;
      if (corner) price *= 1.08;
      db.units.push({
        code: `${block}${String(i).padStart(2, "0")}`,
        projectId: "P1",
        block,
        kind: corner ? "Căn góc" : "Nhà phố",
        area,
        direction: dirs[(i + block.charCodeAt(0)) % dirs.length],
        price: Math.round(price * 100) * 1e7, // làm tròn 10 triệu
        status: "available",
        locked: false,
        note: "",
      });
    }
  }
  const a12 = db.units.find((u) => u.code === "A12");
  Object.assign(a12, { locked: true, status: "locked", note: "Công ty giữ lại, chưa mở bán" });
  db.bookings = [];
  db.commissions = [];
  db.seq.booking = 0;
}
