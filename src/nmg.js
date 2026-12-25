// CƠ CHẾ NMG của Villa Ny'ah (bàn Tablen "Villa Ny'ah SSOT", thread "Lộ trình NMG và cơ chế độc quyền", bản 19/12/2026).
// M1 / M2 / M3 trên Tablen = Connector / Partner / Elite trên Zalo. Điều kiện lên hạng nằm ở src/levels.js; file này lo:
//  - Phí NMG theo hạng: Connector 2,5% · Partner 2,5% · Elite 3,5% (chỉ dự án bật "theo hạng NMG")
//  - Căn độc quyền: 30 ngày, tối thiểu 2 lượt khách tham quan; người giữ nhận thêm 0,5% khi căn bán được
//    (tự bán: tổng tối đa 3,5%, nên Elite tự bán căn của mình không cộng thêm)
//  - Luật 15 phút khi Elite nhận data khách: lỡ 3 lần liên tiếp thì ngưng data và khoá phí độc quyền
//  - Khách quan tâm NMG ghi nhận, và thưởng 500k của Connector dự kick-off có tin check-in
//
// Dữ liệu trong db.json:
//  leads:      { id: 'KH1'|'D1', memberKey, name, phone, source: 'self'|'ads', note, createdAt, dueAt?, calledAt?, missed? }
//  exclusives: { id, unitCode, memberKey, grantedBy, grantedAt, cycleAt, expiresAt, status: 'active'|'ended'|'sold', endReason, warned }
//  bonuses:    { memberKey, amount, proofId, status: 'pending'|'paid', createdAt, paidAt }
import { fmtTr } from "./booking.js";

export const RATE = { connector: 2.5, partner: 2.5, elite: 3.5 };
export const EXCLUSIVE_FEE = 0.5;
// tự bán căn độc quyền của mình: tổng phí (phí bán + 0,5% độc quyền) tối đa theo hạng.
// Partner 2,5 + 0,5 = 3%; Elite đã 3,5% nên không cộng thêm.
export const MAX_TOTAL = { connector: 3, partner: 3, elite: 3.5 };
export const MAX_TOTAL_RATE = MAX_TOTAL.elite;
export const EXCLUSIVE_DAYS = 30;
export const EXCLUSIVE_VISITS = 2;
export const CALL_MIN = 15;
export const MAX_MISSED = 3;
export const KICKOFF_BONUS = 500_000;

const DAY = 24 * 3600 * 1000;
const PHONE_RE = /(?:\+?84|0)\d{8,10}/;
const UNIT_RE = /^(?=[A-Z0-9-]*\d)[A-Z][A-Z0-9-]{1,9}$/i;
const flat = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase();
const day = (iso) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).replace("-", "/");
export const pctVN = (v) => `${Number(v).toLocaleString("vi-VN")}%`;
// tách "<tên> <SĐT>" (số viết liền, đứng cuối hoặc trước ghi chú)
export function namePhone(text) {
  const s = String(text || "").replace(/(\d)[ .-](?=\d)/g, "$1");
  const phone = (s.match(PHONE_RE) || [""])[0];
  const i = s.indexOf(phone);
  return { name: phone ? s.slice(0, i).trim() : s.trim(), phone: phone.replace(/^\+?84/, "0"), rest: phone ? s.slice(i + phone.length).trim() : "" };
}

export function createNmg({ store, sendTo, sendMany, label, activeAdmins, now = () => Date.now() }) {
  const db = () => store.db;
  const leads = () => (db().leads ||= []);
  const exclusives = () => (db().exclusives ||= []);
  const bonuses = () => (db().bonuses ||= []);
  const stamp = (t = now()) => new Date(t).toISOString();
  const leaderOf = (m) => store.member(store.team(m?.teamId)?.leaderKey);
  const project = (u) => db().projects.find((p) => p.id === u?.projectId);

  // ---------- phí NMG ----------
  // hoa hồng bán hàng của một người ở một dự án. Người hỗ trợ tự bán: mức khởi điểm.
  const rateOf = (m, p) => (p?.nmg ? RATE[m?.level] || RATE.connector : p?.commissionRate || 0);

  // ---------- căn độc quyền ----------
  const exclusiveOf = (code) => exclusives().find((x) => x.status === "active" && x.unitCode === store.unit(code)?.code);
  const activeOf = (key) => exclusives().filter((x) => x.status === "active" && x.memberKey === key);
  const isRiver = (u) => /\b(VILLA|VEN) SONG\b(?! LAP)|\bRIVER\b/.test(flat(`${u?.kind} ${u?.block} ${u?.note}`));
  const visitsOf = (x) => (db().proofs || []).filter((p) => p.memberKey === x.memberKey && p.kind === "visit" && p.status === "approved" && Date.parse(p.createdAt) >= Date.parse(x.cycleAt)).length;
  // đang có khách cọc thì giữ nguyên quyền tới khi chốt, không tự thu hồi
  const depositedNow = (x) => db().bookings.some((b) => b.unitCode === x.unitCode && b.status === "deposited");

  function end(x, reason, status = "ended") {
    Object.assign(x, { status, endReason: reason, endedAt: stamp() });
  }
  async function revoke(x, reason) {
    end(x, reason);
    store.save();
    const m = store.member(x.memberKey);
    await sendTo(m, `Dạ em báo anh/chị: căn ${x.unitCode} đã hết quyền độc quyền và trở về rổ chung ạ. Lý do: ${reason}.`);
    if (m) await sendTo(leaderOf(m), `🔓 Căn ${x.unitCode} về rổ chung\n${label(m)}\nLý do: ${reason}\nGiao người khác: ĐỘC QUYỀN ${x.unitCode} <số NMG>`);
  }
  // rời đội, xuống hạng: trả căn. onlyRiver: về Partner thì chỉ mất căn Villa Sông (quyền riêng của Elite)
  async function releaseAll(m, reason, { onlyRiver = false } = {}) {
    for (const x of activeOf(m.key)) if (!onlyRiver || isRiver(store.unit(x.unitCode))) await revoke(x, reason);
  }

  // ĐỘC QUYỀN <mã căn> <số NMG>
  async function DOCQUYEN(ctx, args) {
    const u = store.unit(args[0]);
    const m = store.memberByNo(String(args[1]).replace("#", ""));
    if (!u) return ctx.reply(`Không có căn ${args[0]} trong giỏ hàng.`);
    const p = project(u);
    if (!p?.nmg || p.status === "closed") return ctx.reply(`Căn ${u.code} thuộc dự án không áp dụng cơ chế độc quyền NMG.`);
    if (!m || m.role !== "ctv" || m.status !== "active" || (ctx.member.role === "leader" && m.teamId !== ctx.member.teamId)) return ctx.reply("Không tìm thấy NMG này trong số NMG anh/chị hỗ trợ.");
    if (m.level !== "partner" && m.level !== "elite") return ctx.reply(`${label(m)} chưa lên Partner nên chưa nhận căn độc quyền được.`);
    const cur = exclusiveOf(u.code);
    if (cur) return ctx.reply(`Căn ${u.code} đang giao độc quyền cho ${label(store.member(cur.memberKey))} đến ${day(cur.expiresAt)}.`);
    if (u.status !== "available") return ctx.reply(`Căn ${u.code} không còn trống nên chưa giao độc quyền được.`);
    const river = isRiver(u);
    if (river && m.level !== "elite") return ctx.reply(`Căn ${u.code} là Villa Sông, chỉ giao độc quyền cho Elite.`);
    const same = activeOf(m.key).find((x) => isRiver(store.unit(x.unitCode)) === river);
    if (same) return ctx.reply(`${label(m)} đang giữ độc quyền căn ${same.unitCode}. Partner được 1 căn; Elite được 1 căn và thêm 1 căn Villa Sông.`);
    const t = now();
    const x = { id: `DQ${store.next("exclusive")}`, unitCode: u.code, memberKey: m.key, grantedBy: ctx.member.key, grantedAt: stamp(), cycleAt: stamp(), expiresAt: stamp(t + EXCLUSIVE_DAYS * DAY), status: "active", warned: false };
    exclusives().push(x);
    store.save();
    await sendTo(
      m,
      `🔑 Dạ chúc mừng anh/chị! Anh/chị được giao độc quyền căn ${u.code} đến ${day(x.expiresAt)}.\n` +
        (m.level === "elite" ? `NMG khác bán được căn này thì anh/chị nhận thêm ${pctVN(EXCLUSIVE_FEE)}; tự bán thì phí vẫn là ${pctVN(MAX_TOTAL_RATE)}.\n\n` : `Căn bán được là anh/chị nhận thêm ${pctVN(EXCLUSIVE_FEE)}, kể cả khi NMG khác bán.\n\n`) +
        `Để giữ quyền:\n• Trong ${EXCLUSIVE_DAYS} ngày có ít nhất ${EXCLUSIVE_VISITS} lượt khách tham quan (gửi ảnh kèm chữ "khách tham quan <tên khách> <SĐT>").\n• NMG khác có khách hỏi căn này thì anh/chị hỗ trợ tư vấn.\nGõ ĐỘC QUYỀN để xem tiến độ.`
    );
    return ctx.reply(`Đã giao độc quyền căn ${u.code} cho ${label(m)} đến ${day(x.expiresAt)}.`);
  }
  // THU HỒI <mã căn> <lý do>
  async function THUHOI(ctx, args) {
    const x = exclusiveOf(args[0]);
    const m = x && store.member(x.memberKey);
    if (!x || (ctx.member.role === "leader" && m?.teamId !== ctx.member.teamId)) return ctx.reply(`Căn ${args[0]} không có độc quyền nào của NMG anh/chị hỗ trợ.`);
    const reason = args.slice(1).join(" ").trim();
    if (!reason) return ctx.reply(`Anh/chị ghi lý do giúp em, ví dụ: THU HỒI ${x.unitCode} không hỗ trợ NMG khác`);
    await revoke(x, reason);
    return ctx.reply(`Đã thu hồi độc quyền căn ${x.unitCode} của ${label(m)}.`);
  }
  const exLine = (x) => `Căn ${x.unitCode} · đến ${day(x.expiresAt)} · khách tham quan ${visitsOf(x)}/${EXCLUSIVE_VISITS}`;
  // ĐỘC QUYỀN: NMG xem căn của mình, người hỗ trợ xem cả đội, admin xem hết
  async function myExclusives(ctx) {
    const m = ctx.member;
    if (m.role === "ctv") {
      const mine = activeOf(m.key);
      if (!mine.length) return ctx.reply("Dạ anh/chị chưa có căn độc quyền nào ạ. Lên Partner thì người hỗ trợ giao căn độc quyền cho anh/chị.");
      return ctx.reply(`Dạ căn độc quyền của anh/chị ạ:\n${mine.map(exLine).join("\n")}${m.dataLocked ? "\n⚠️ Phí độc quyền đang tạm khoá, anh/chị giải trình với Ban quản lý để mở lại." : ""}`);
    }
    const list = exclusives().filter((x) => x.status === "active" && (m.role === "admin" || store.member(x.memberKey)?.teamId === m.teamId));
    return ctx.reply((list.length ? `Căn đang giao độc quyền (${list.length}):\n${list.map((x) => `${exLine(x)} · ${label(store.member(x.memberKey))}`).join("\n")}\n` : "Chưa có căn nào giao độc quyền.\n") + "Giao: ĐỘC QUYỀN <mã căn> <số NMG> · Thu hồi: THU HỒI <mã căn> <lý do>");
  }

  // ---------- nối với booking ----------
  // NMG khác giữ căn độc quyền: báo chủ rổ vào hỗ trợ, và cho người bán biết ai hỗ trợ (không gửi SĐT khách cho chủ rổ)
  async function onHold(b, seller) {
    const x = exclusiveOf(b.unitCode);
    if (!x || x.memberKey === seller.key) return;
    const owner = store.member(x.memberKey);
    await sendTo(owner, `🤝 ${label(seller)}${seller.phone ? ` – ${seller.phone}` : ""} đang có khách cho căn độc quyền ${b.unitCode} của anh/chị (${b.id}).\nAnh/chị liên hệ ngay để cùng tư vấn và hỗ trợ chốt nhé. Không hỗ trợ thì khoản phí ${pctVN(EXCLUSIVE_FEE)} sẽ bị thu hồi.`);
    await sendTo(seller, `Căn ${b.unitCode} do ${owner?.name}${owner?.phone ? ` (${owner.phone})` : ""} quản lý độc quyền, bạn ấy sẽ cùng tư vấn và hỗ trợ anh/chị chốt ạ.`);
  }
  // cọc được xác nhận: chốt người được phí độc quyền tại thời điểm này
  async function onDeposit(b) {
    const x = exclusiveOf(b.unitCode);
    const owner = x && store.member(x.memberKey);
    if (!owner) return;
    b.exclusiveKey = owner.key;
    b.exclusiveLocked = !!owner.dataLocked;
    store.save();
    if (owner.key !== b.ctvKey) await sendTo(store.member(b.ctvKey), `Anh/chị cho em hỏi: ${owner.name} có hỗ trợ anh/chị tư vấn căn ${b.unitCode} không ạ?\nCó: gõ HỖ TRỢ ${b.id} CÓ\nKhông: gõ HỖ TRỢ ${b.id} KHÔNG`);
  }
  // chốt bán: ghi phí độc quyền thành một dòng hoa hồng riêng
  async function onSold(b) {
    const x = exclusiveOf(b.unitCode);
    if (x) end(x, `đã bán qua ${b.id}`, "sold");
    const owner = store.member(b.exclusiveKey);
    if (!owner) return;
    const selfSold = owner.key === b.ctvKey;
    const rate = selfSold ? Math.max(0, Math.min(EXCLUSIVE_FEE, (MAX_TOTAL[owner.level] ?? MAX_TOTAL.partner) - (b.rate || 0))) : EXCLUSIVE_FEE;
    if (!rate) return; // Elite tự bán căn của mình: tổng phí vẫn 3,5%, không cộng thêm
    const why = b.exclusiveLocked ? "đang bị khoá vì lỡ data khách" : b.support === "no" ? "người bán báo không được hỗ trợ" : "";
    const c = { bookingId: b.id, ctvKey: owner.key, kind: "exclusive", amount: Math.round((b.price * rate) / 100), rate, status: why ? "review" : "pending", paidAt: null, createdAt: stamp() };
    db().commissions.push(c);
    store.save();
    if (why) return sendMany(activeAdmins(), `⚠️ Phí độc quyền ${b.id} (căn ${b.unitCode}) ${fmtTr(c.amount)} của ${label(owner)} đang chờ kiểm tra: ${why}.\nCho nhận: TRẢ PHÍ ${b.id} · Thu hồi: THU PHÍ ${b.id}`);
    return sendTo(owner, `🔑 Căn độc quyền ${b.unitCode} đã bán! Anh/chị nhận phí độc quyền ${pctVN(rate)} = ${fmtTr(c.amount)} (trước thuế). Gõ HH để xem.`);
  }
  // HỖ TRỢ <BK> CÓ|KHÔNG: người bán xác nhận chủ rổ có hỗ trợ hay không
  async function HOTRO(ctx, args) {
    const b = store.booking(args[0]);
    if (!b || b.ctvKey !== ctx.member.key || !b.exclusiveKey || b.exclusiveKey === ctx.member.key) return ctx.reply("Dạ booking này không cần xác nhận hỗ trợ ạ.");
    b.support = flat(args[1]) === "CO" ? "yes" : "no";
    const c = db().commissions.find((x) => x.bookingId === b.id && x.kind === "exclusive");
    if (c?.status === "pending" && b.support === "no") c.status = "review";
    store.save();
    if (b.support === "no") await sendMany(activeAdmins(), `⚠️ ${label(ctx.member)} báo ${label(store.member(b.exclusiveKey))} KHÔNG hỗ trợ khi bán căn độc quyền ${b.unitCode} (${b.id}). Kiểm tra rồi quyết định phí ${pctVN(EXCLUSIVE_FEE)}: TRẢ PHÍ ${b.id} hoặc THU PHÍ ${b.id} (sau khi chốt bán).`);
    return ctx.reply("Dạ em ghi nhận rồi ạ, cảm ơn anh/chị!");
  }
  // admin: TRẢ PHÍ / THU PHÍ <BK> cho khoản phí độc quyền đang chờ kiểm tra
  async function decideFee(ctx, args, keep) {
    const c = db().commissions.find((x) => x.kind === "exclusive" && x.bookingId === store.booking(args[0])?.id);
    if (!c) return ctx.reply("Booking này chưa có phí độc quyền (phí ghi khi chốt bán).");
    if (c.status === "paid") return ctx.reply("Khoản phí này đã chi rồi.");
    c.status = keep ? "pending" : "revoked";
    store.save();
    const owner = store.member(c.ctvKey);
    await sendTo(owner, keep ? `✅ Phí độc quyền ${c.bookingId}: ${fmtTr(c.amount)} đã được duyệt cho anh/chị ạ.` : `Dạ em rất tiếc, phí độc quyền ${c.bookingId} (${fmtTr(c.amount)}) đã bị thu hồi sau khi Ban quản lý kiểm tra ạ.`);
    return ctx.reply(`${keep ? "Đã cho nhận" : "Đã thu hồi"} phí độc quyền ${c.bookingId} của ${label(owner)}.`);
  }

  // ---------- khách quan tâm ----------
  function addLead(m, { name, phone, source = "self", note = "" }) {
    const mine = leads().find((l) => l.memberKey === m.key && l.phone === phone);
    if (mine) return { lead: mine, isNew: false };
    const lead = { id: `${source === "ads" ? "D" : "KH"}${store.next(source === "ads" ? "adlead" : "lead")}`, memberKey: m.key, name, phone, source, note, createdAt: stamp() };
    leads().push(lead);
    return { lead, isNew: true };
  }
  // KH <tên> <SĐT>: ghi khách quan tâm; KH: xem danh sách
  async function KH(ctx, args) {
    const m = ctx.member;
    if (!args.length) {
      const list = leads().filter((l) => l.memberKey === m.key).slice(-20);
      return ctx.reply(list.length ? `Dạ khách của anh/chị (${list.length} gần nhất):\n${list.map((l) => `${l.name} – ${l.phone} · ${day(l.createdAt)}${l.source === "ads" ? " · data công ty" : ""}`).join("\n")}` : "Dạ anh/chị chưa ghi khách nào ạ. Gõ KH <tên khách> <SĐT> để ghi khách quan tâm.");
    }
    if (!m.level) return ctx.reply("Dạ anh/chị lên Connector trước rồi em ghi khách giúp nhé. Gõ LÀM BÀI để bắt đầu ạ.");
    const { name, phone } = namePhone(args.join(" "));
    const { isNew } = addLead(m, { name, phone });
    store.save();
    return ctx.reply(isNew ? `Dạ em đã ghi khách ${name} – ${phone} quan tâm Villa Ny'ah ạ.` : `Dạ khách ${phone} anh/chị đã ghi rồi ạ.`);
  }

  // ---------- data khách từ quảng cáo (chỉ Elite), luật 15 phút ----------
  // admin: DATA <số NMG> <tên khách> <SĐT> [ghi chú]
  async function DATA(ctx, args) {
    const m = store.memberByNo(args[0].replace("#", ""));
    if (!m || m.role !== "ctv" || m.status !== "active") return ctx.reply("Không tìm thấy NMG này.");
    if (m.level !== "elite") return ctx.reply(`${label(m)} chưa phải Elite, data quảng cáo chỉ giao cho Elite.`);
    if (m.dataLocked) return ctx.reply(`${label(m)} đang ngưng nhận data vì lỡ ${MAX_MISSED} lần liên tiếp. Mở lại sau khi giải trình: MỞ KHOÁ ${m.no}`);
    const { name, phone, rest } = namePhone(args.slice(1).join(" "));
    if (!name || !phone) return ctx.reply("Cú pháp: DATA <số NMG> <tên khách> <SĐT> <ghi chú>");
    const { lead, isNew } = addLead(m, { name, phone, source: "ads", note: rest });
    if (!isNew) return ctx.reply(`${label(m)} đã có khách ${phone} rồi.`);
    lead.dueAt = stamp(now() + CALL_MIN * 60000);
    store.save();
    await sendTo(m, `📲 Khách mới từ quảng cáo Villa Ny'ah (${lead.id}):\n${name} – ${phone}${rest ? `\nGhi chú: ${rest}` : ""}\nAnh/chị gọi khách trong ${CALL_MIN} phút, gọi xong gõ ĐÃ GỌI ${lead.id} giúp em nhé.`);
    return ctx.reply(`Đã giao data ${lead.id} cho ${label(m)}, hạn liên hệ ${CALL_MIN} phút.`);
  }
  // NMG: ĐÃ GỌI <D1>
  async function DAGOI(ctx, args) {
    const l = leads().find((x) => x.id === args[0].toUpperCase() && x.memberKey === ctx.member.key && x.source === "ads");
    if (!l) return ctx.reply("Dạ em không thấy mã data này của anh/chị ạ.");
    if (l.calledAt) return ctx.reply(`Dạ ${l.id} anh/chị đã báo gọi rồi ạ.`);
    await missIfDue(l); // vừa quá hạn mà chưa tới lượt kiểm tra định kỳ
    l.calledAt = stamp();
    if (!l.missed) ctx.member.missedData = 0;
    store.save();
    return ctx.reply(l.missed ? `Dạ em ghi nhận đã gọi ${l.id} ạ, lần này đã quá ${CALL_MIN} phút.` : `Dạ tuyệt quá, em ghi nhận anh/chị đã gọi ${l.id} đúng hẹn ạ!`);
  }
  async function missIfDue(l) {
    if (l.calledAt || l.missed || !l.dueAt || now() <= Date.parse(l.dueAt)) return;
    l.missed = true;
    const m = store.member(l.memberKey);
    if (!m) return;
    m.missedData = (m.missedData || 0) + 1;
    const lock = m.missedData >= MAX_MISSED && !m.dataLocked;
    if (lock) m.dataLocked = stamp();
    store.save();
    await sendTo(m, `⏰ Data ${l.id} (khách ${l.name}) đã quá ${CALL_MIN} phút chưa liên hệ, lỡ ${m.missedData}/${MAX_MISSED} lần liên tiếp.` + (lock ? `\nEm tạm ngưng giao data và khoá phí độc quyền ${pctVN(EXCLUSIVE_FEE)}. Anh/chị giải trình với Ban quản lý để mở lại ạ.` : `\nAnh/chị gọi khách ngay giúp em rồi gõ ĐÃ GỌI ${l.id} nhé.`));
    await sendMany(activeAdmins(), `⏰ ${label(m)} chưa gọi data ${l.id} (${l.name}) sau ${CALL_MIN} phút, lỡ ${m.missedData}/${MAX_MISSED} lần liên tiếp.${lock ? `\n🔒 Đã ngưng data và khoá phí độc quyền. Mở lại sau khi giải trình: MỞ KHOÁ ${m.no}` : ""}`);
  }
  // admin: MỞ KHOÁ <số NMG> sau khi giải trình
  async function MOKHOA(ctx, args) {
    const m = store.memberByNo(args[0].replace("#", ""));
    if (!m?.dataLocked) return ctx.reply("NMG này không bị khoá.");
    Object.assign(m, { dataLocked: null, missedData: 0 });
    store.save();
    await sendTo(m, "✅ Ban quản lý đã mở lại data khách và phí độc quyền cho anh/chị ạ. Có khách mới anh/chị gọi trong 15 phút nhé!");
    return ctx.reply(`Đã mở khoá cho ${label(m)}.`);
  }

  // ---------- thưởng 500k của Connector ----------
  const bonusOf = (key) => bonuses().find((b) => b.memberKey === key);
  // ảnh check-in kick-off được duyệt: ghi thưởng một lần, công ty chi tay
  async function grantBonus(m, proofId) {
    if (bonusOf(m.key)) return false;
    bonuses().push({ memberKey: m.key, amount: KICKOFF_BONUS, proofId, status: "pending", createdAt: stamp(), paidAt: null });
    store.save();
    await sendTo(m, `🎁 Dạ chúc mừng anh/chị! Anh/chị đủ điều kiện nhận thưởng ${KICKOFF_BONUS.toLocaleString("vi-VN")}đ vì đã dự kick-off và đăng tin check-in Villa Ny'ah. Ban tổ chức chi thưởng cho anh/chị ạ.`);
    await sendMany(activeAdmins(), `🎁 ${label(m)} đủ điều kiện thưởng ${KICKOFF_BONUS.toLocaleString("vi-VN")}đ (dự kick-off, tin check-in ${proofId} đã duyệt).\nChi xong gõ: TRẢ THƯỞNG ${m.no}`);
    return true;
  }
  async function TRATHUONG(ctx, args) {
    const m = store.memberByNo(args[0].replace("#", ""));
    const b = m && bonusOf(m.key);
    if (!b) return ctx.reply("NMG này chưa có thưởng 500k nào.");
    if (b.status === "paid") return ctx.reply(`${label(m)} đã nhận thưởng rồi.`);
    Object.assign(b, { status: "paid", paidAt: stamp() });
    store.save();
    await sendTo(m, `💵 Công ty đã chi thưởng ${b.amount.toLocaleString("vi-VN")}đ cho anh/chị ạ. Cảm ơn anh/chị đã đồng hành cùng Villa Ny'ah!`);
    return ctx.reply(`Đã ghi chi thưởng cho ${label(m)}.`);
  }

  // ---------- kiểm tra định kỳ (mỗi phút) ----------
  async function tick() {
    // máy chủ vừa tắt một lúc: NMG không báo được nên lùi hạn 15 phút tương ứng, không tính lỡ oan
    const gap = db().nmgTickAt ? now() - Date.parse(db().nmgTickAt) : 0;
    if (gap > 3 * 60000) for (const l of leads()) if (l.dueAt && !l.calledAt && !l.missed && l.dueAt > db().nmgTickAt) l.dueAt = stamp(Date.parse(l.dueAt) + gap);
    db().nmgTickAt = stamp();
    for (const l of leads()) await missIfDue(l);
    for (const x of exclusives()) {
      if (x.status !== "active" || depositedNow(x)) continue;
      const m = store.member(x.memberKey);
      const n = visitsOf(x);
      const left = Date.parse(x.expiresAt) - now();
      if (left <= 0) {
        if (n < EXCLUSIVE_VISITS) await revoke(x, `sau ${EXCLUSIVE_DAYS} ngày mới có ${n}/${EXCLUSIVE_VISITS} lượt khách tham quan`);
        else {
          Object.assign(x, { cycleAt: stamp(), expiresAt: stamp(now() + EXCLUSIVE_DAYS * DAY), warned: false });
          await sendTo(m, `🔑 Dạ tuyệt quá, anh/chị đạt đủ khách tham quan nên được giữ độc quyền căn ${x.unitCode} thêm ${EXCLUSIVE_DAYS} ngày, đến ${day(x.expiresAt)} ạ.`);
        }
      } else if (left <= 7 * DAY && n < EXCLUSIVE_VISITS && !x.warned) {
        x.warned = true;
        await sendTo(m, `⏰ Căn độc quyền ${x.unitCode} còn ${Math.ceil(left / DAY)} ngày mà mới có ${n}/${EXCLUSIVE_VISITS} lượt khách tham quan ạ. Anh/chị sắp xếp đưa khách xuống dự án để giữ quyền nhé.`);
      }
    }
    store.save();
  }

  // xoá tài khoản: gỡ mọi dữ liệu NMG của người đó, trả về phần đã xoá để lưu bản sao
  function removeOf(key) {
    const pick = (list) => list.filter((x) => x.memberKey === key);
    const data = { leads: pick(leads()), exclusives: pick(exclusives()), bonuses: pick(bonuses()) };
    for (const k of Object.keys(data)) db()[k] = db()[k].filter((x) => x.memberKey !== key);
    return data;
  }

  const none = (a) => a.length === 0;
  const no = (a) => /^#?\d+$/.test(a[0] || "");
  const oneNo = (a) => a.length === 1 && no(a);
  const oneBk = (a) => a.length === 1 && /^(BK)?\d+$/i.test(a[0]);
  const unit = (a) => UNIT_RE.test(a[0] || "");
  const isLead = (a) => {
    const { name, phone, rest } = namePhone(a.join(" "));
    return !!phone && !rest && !!name && !/\d/.test(name) && name.split(/\s+/).length <= 5;
  };
  const give = [(a) => none(a) || (a.length === 2 && unit(a) && no(a.slice(1))), (c, a) => (none(a) ? myExclusives(c) : DOCQUYEN(c, a))];
  const commands = {
    ctv: {
      KH: [(a) => none(a) || isLead(a), KH],
      DOCQUYEN: [none, myExclusives],
      DAGOI: [(a) => a.length === 1 && /^D\d+$/i.test(a[0]), DAGOI],
      HOTRO: [(a) => a.length === 2 && /^BK\d+$/i.test(a[0]) && /^(CO|KHONG)$/.test(flat(a[1])), HOTRO],
    },
    leader: { DOCQUYEN: give, THUHOI: [unit, THUHOI] },
    admin: {
      DOCQUYEN: give,
      THUHOI: [unit, THUHOI],
      DATA: [(a) => a.length >= 3 && no(a), DATA],
      MOKHOA: [oneNo, MOKHOA],
      TRATHUONG: [oneNo, TRATHUONG],
      TRAPHI: [oneBk, (c, a) => decideFee(c, a, true)],
      THUPHI: [oneBk, (c, a) => decideFee(c, a, false)],
    },
  };

  return { rateOf, exclusiveOf, activeOf, visitsOf, onHold, onDeposit, onSold, addLead, grantBonus, bonusOf, releaseAll, removeOf, tick, commands };
}
