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

export const BK_STATUS = { holding: "đang giữ", deposited: "đã cọc", sold: "đã bán", cancelled: "đã huỷ", expired: "hết hạn" };
export const UNIT_STATUS = { available: "còn trống", held: "đang giữ", deposited: "đã cọc", sold: "đã bán", locked: "khoá" };

// cách gọi theo giới tính: "anh" / "chị", chưa biết thì "anh/chị"
export const pronoun = (m) => (m?.gender === "male" ? "anh" : m?.gender === "female" ? "chị" : "anh/chị");
// "Nguyễn Văn An" -> "anh An" / "chị An" / "anh/chị An"
export const xung = (m) => (m?.name ? `${pronoun(m)} ${String(m.name).trim().split(/\s+/).at(-1)}` : pronoun(m));
// đổi "anh/chị" trong tin gửi cho một người thành đúng cách gọi người đó
export function adaptPronoun(text, m) {
  const p = pronoun(m);
  if (p === "anh/chị" || typeof text !== "string") return text;
  return text.replace(/Anh\/chị/g, p[0].toUpperCase() + p.slice(1)).replace(/anh\/chị/g, p);
}

export const fmtTy = (v) => (v / 1e9).toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " tỷ";
export const fmtTr = (v) => Math.round(v / 1e6).toLocaleString("vi-VN") + " triệu";
const fmtTime = (iso) =>
  new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export function createBooking({ store, sendTo, sendMany, label, activeAdmins, now = () => Date.now() }) {
  const db = () => store.db;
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

  // "GIO A" khớp block "A", "Khu A"; "GIO T1" khớp "Tháp T1"
  const inBlock = (u, b) => {
    if (!b) return true;
    const blk = String(u.block || "").toUpperCase();
    return blk === b || blk.split(/\s+/).at(-1) === b;
  };
  const projectsWithUnits = () => db().projects.filter((p) => db().units.some((u) => u.projectId === p.id));
  const blocksOf = (p) => [...new Set(db().units.filter((u) => u.projectId === p.id).map((u) => String(u.block || "").split(/\s+/).at(-1)).filter(Boolean))];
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
      if (!u.webStatus || u.webStatus === "available") continue;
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
    if (withCtv) s += ` · CTV ${ctv?.name || "?"}`;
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
    if (!db().units.length) return ctx.reply("Dạ giỏ hàng hiện chưa mở căn nào ạ. Có căn mới em báo anh/chị ngay nhé.");
    const block = args[0]?.toUpperCase();
    const projs = projectsWithUnits();
    if (!block && projs.length > 1) {
      const lines = projs.map((p) => {
        const all = db().units.filter((u) => u.projectId === p.id);
        const bl = blocksOf(p);
        return `• ${p.name}: còn ${all.filter((u) => u.status === "available").length}/${all.length} căn trống${bl.length ? ` (xem: ${bl.map((b) => "GIO " + b).join(", ")})` : ""}`;
      });
      return ctx.reply(`Dạ em gửi ${xung(ctx.member)} giỏ hàng ${projs.length} dự án đang mở bán:\n${lines.join("\n")}\nAnh/chị xem căn nào thì gõ CAN <mã căn>, khách ưng là giữ chỗ luôn: GIU <mã căn> <tên khách> <SĐT khách> nhé.`);
    }
    const free = db().units.filter((u) => u.status === "available" && inBlock(u, block));
    const total = db().units.filter((u) => inBlock(u, block));
    const pName = project(total[0]?.projectId)?.name || "";
    const head = `Giỏ hàng ${pName}${block ? " – block " + block : ""}: còn ${free.length}/${total.length} căn trống.`;
    if (!free.length) return ctx.reply(`${head}\nDạ khu này tạm hết căn trống rồi ạ, anh/chị gõ GIO để xem các khu khác nhé.`);
    const shown = free.slice(0, 15).map(unitLine);
    const bl = [...new Set(total.map((u) => String(u.block || "").split(/\s+/).at(-1)).filter(Boolean))];
    const more = free.length > 15 ? `\n… và ${free.length - 15} căn nữa.${!block && bl.length > 1 ? ` Gõ ${bl.slice(0, 4).map((b) => "GIO " + b).join(" / ")} để lọc theo block.` : ""}` : "";
    return ctx.reply(`${head}\n${shown.join("\n")}${more}\nAnh/chị xem kỹ căn nào thì gõ CAN <mã căn>, khách ưng là giữ chỗ luôn: GIU <mã căn> <tên khách> <SĐT khách> nhé.`);
  }

  async function CAN(ctx, args) {
    const u = store.unit(args[0]);
    if (!u) return ctx.reply(`Dạ em chưa tìm thấy căn ${args[0]} trong giỏ hàng ạ. Anh/chị kiểm tra lại mã giúp em, hoặc gõ GIO để xem các căn đang mở nhé.`);
    const p = project(u.projectId);
    const lines = [`Căn ${u.code} – ${/^(khu|tháp|block|toà|tòa|lô)\b/i.test(u.block) ? u.block : "block " + u.block}${projectsWithUnits().length > 1 && p ? " · " + p.name : ""}`, `${u.kind}, ${u.area}m², hướng ${u.direction}`, `Giá: ${fmtTy(u.price)}`, `Trạng thái: ${UNIT_STATUS[u.status]}`];
    if (u.note) lines.push(`Ghi chú: ${u.note}`);
    if (u.status === "available" && p) {
      lines.push(`Hoa hồng ${p.commissionRate}% ≈ ${fmtTr((u.price * p.commissionRate) / 100)} (trước thuế)`);
      lines.push(`Khách ưng thì anh/chị giữ chỗ ngay: GIU ${u.code} <tên khách> <SĐT khách> nhé.`);
    }
    return ctx.reply(lines.join("\n"));
  }

  async function GIU(ctx, args, raw) {
    const m = ctx.member;
    const u = store.unit(args[0]);
    if (!u) return ctx.reply(`Dạ em chưa tìm thấy căn ${args[0]} trong giỏ hàng ạ. Anh/chị kiểm tra lại mã giúp em, hoặc gõ GIO để xem các căn đang mở nhé.`);
    if (u.status !== "available") return ctx.reply(`Dạ tiếc quá, căn ${u.code} hiện ${UNIT_STATUS[u.status]}, không giữ được nữa ạ. Anh/chị gõ GIO để em gợi ý căn còn trống tương tự cho khách nhé.`);
    const rest = raw.split(/\s+/).slice(2).join(" ");
    const phone = (rest.match(PHONE_RE) || [""])[0];
    const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
    if (!name || !phone) return ctx.reply(`Dạ anh/chị cho em xin thêm tên và số điện thoại khách để em giữ căn ${u.code} nhé.\nVí dụ: GIU ${u.code} Trần Văn Bình 0901234567`);
    // chính sách: mỗi khách giữ tối đa 2 căn cùng lúc
    const active = db().bookings.filter((b) => b.customerPhone === phone && (b.status === "holding" || b.status === "deposited"));
    if (active.length >= 2) return ctx.reply(`Dạ khách ${phone} đang giữ ${active.length} căn rồi ạ (${active.map((b) => b.unitCode).join(", ")}). Theo chính sách mỗi khách giữ tối đa 2 căn cùng lúc, anh/chị huỷ bớt một căn thì em giữ căn mới ngay nhé.`);
    const p = project(u.projectId);
    const b = {
      id: `BK${store.next("booking")}`,
      unitCode: u.code,
      ctvKey: m.key,
      teamId: m.teamId,
      customerName: name,
      customerPhone: phone,
      price: u.price,
      rate: p.commissionRate,
      deposit: p.deposit,
      status: "holding",
      holdExpiresAt: new Date(now() + p.holdHours * HOUR).toISOString(),
      depositReported: false,
      warned: false,
      createdAt: stamp(),
      updatedAt: stamp(),
    };
    db().bookings.push(b);
    syncUnit(u.code);
    store.save();
    if (m.role === "ctv") {
      await sendTo(leaderOf(m.teamId), `📌 CTV ${label(m)} giữ căn ${u.code} (${fmtTy(u.price)}) cho khách ${name} – ${phone}. Mã ${b.id}, hết hạn ${fmtTime(b.holdExpiresAt)}.`);
    }
    return ctx.reply(
      `🎉 Dạ em đã giữ căn ${u.code} cho khách ${name} rồi ạ. Mã booking ${b.id}.\n` +
        `Căn được giữ tạm đến ${fmtTime(b.holdExpiresAt)} (${p.holdHours} giờ). Anh/chị nhắc khách chuyển cọc ${fmtTr(p.deposit)} vào tài khoản ${bankLine(p) || "công ty"}, nội dung chuyển khoản ghi: ${b.id} ${name}
Khách chuyển xong anh/chị báo em: COC ${b.id} là em lo phần xác nhận nhé. Chúc anh/chị chốt nhanh!`
    );
  }

  async function BK(ctx) {
    const list = db().bookings.filter((b) => b.ctvKey === ctx.member.key && b.status !== "cancelled").slice(-15);
    if (!list.length) return ctx.reply(`Dạ ${xung(ctx.member)} chưa có booking nào ạ. Anh/chị gõ GIO xem giỏ hàng, có khách quan tâm là em giữ căn giúp ngay nhé.`);
    return ctx.reply(`Dạ đây là booking của ${xung(ctx.member)} ạ:\n` + list.map((b) => bkLine(b)).join("\n"));
  }

  async function BKDOI(ctx) {
    const list = db().bookings.filter((b) => b.teamId === ctx.member.teamId && ["holding", "deposited", "sold"].includes(b.status));
    if (!list.length) return ctx.reply("Đội chưa có booking nào đang chạy.");
    const sold = list.filter((b) => b.status === "sold").reduce((s, b) => s + b.price, 0);
    return ctx.reply(`Booking của đội (${list.length}):\n${list.map((b) => bkLine(b, true)).join("\n")}\nDoanh số đã bán: ${fmtTy(sold)}`);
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
    if (!b || !canTouch(ctx.member, b)) return ctx.reply("Dạ em chưa tìm thấy booking này của anh/chị ạ. Anh/chị gõ BK để xem lại mã giúp em nhé.");
    if (b.status !== "holding") return ctx.reply(`Dạ ${b.id} hiện ${BK_STATUS[b.status]} nên không báo cọc được nữa ạ. Có gì vướng anh/chị nhắn GAP <nội dung> để em chuyển đội trưởng nhé.`);
    if (b.depositReported) return ctx.reply(`Dạ ${b.id} anh/chị đã báo cọc rồi ạ, phòng kinh doanh đang kiểm tra. Có xác nhận là em báo ngay nhé.`);
    b.depositReported = true;
    b.updatedAt = stamp();
    store.save();
    // tiền đã về trước (đúng mã, đủ tiền) thì xác nhận luôn
    const tx = db().bankTx.find((t) => t.status === "waiting" && t.bookingId === b.id);
    if (tx) {
      await matchTx(b, tx);
      return ctx.reply(`🎉 Dạ tiền cọc ${b.id} đã về tài khoản công ty rồi, em xác nhận cọc luôn cho anh/chị ạ. Chúc mừng anh/chị!`);
    }
    const ctv = store.member(b.ctvKey);
    const msg = `💰 ${label(ctv)} báo khách ${b.customerName} đã chuyển cọc ${fmtTr(b.deposit)} cho căn ${b.unitCode} (${b.id}).`;
    await sendMany(activeAdmins(), `${msg}\nKiểm tra tài khoản công ty rồi xác nhận: XNCOC ${b.id}`);
    if (ctx.member.role === "ctv") await sendTo(leaderOf(b.teamId), msg);
    return ctx.reply(`Dạ em đã ghi nhận khách chuyển cọc cho ${b.id} ạ. Phòng kinh doanh kiểm tra tài khoản xong em báo anh/chị ngay. Trong lúc chờ, căn vẫn được giữ cho khách nhé.`);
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
    syncUnit(b.unitCode);
    store.save();
    const how = tx ? ` (tiền đã về tài khoản công ty, ${fmtTr(tx.amount)})` : "";
    const msg = `✅ Đã xác nhận cọc ${b.id}${how} – căn ${b.unitCode}, khách ${b.customerName}. Giữ chỗ có hiệu lực 7 ngày, hẹn khách ký hợp đồng.`;
    await sendTo(store.member(b.ctvKey), msg);
    await sendTo(leaderOf(b.teamId), msg);
  }

  // ---------- tin báo tiền vào từ điện thoại giữ tài khoản ----------
  // Quy tắc tự xác nhận (cả hai điều kiện): nội dung chuyển khoản có mã booking đang giữ, số tiền >= tiền cọc,
  // VÀ CTV đã báo cọc (COC). Tiền về trước thì chờ CTV báo; CTV báo trước thì chờ tiền về.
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
      b.bankTxId = tx.id; // tiền đã về: không để giữ chỗ tự hết hạn trong lúc chờ CTV báo
      store.save();
      await sendTo(store.member(b.ctvKey), `🏦 Tài khoản công ty đã nhận ${fmtTr(tx.amount)} ghi mã ${b.id} (căn ${b.unitCode}). Đúng là khách ${b.customerName} chuyển cọc thì anh/chị báo: COC ${b.id}`);
      await sendMany(activeAdmins(), `${head}\nKhớp ${b.id}, chờ CTV báo cọc rồi tự xác nhận.`);
      return tx;
    }
    await matchTx(b, tx);
    return tx;
  }

  async function matchTx(b, tx) {
    tx.status = "matched";
    b.bankTxId = tx.id;
    await confirmDeposit(b, { tx });
    await sendMany(activeAdmins(), `🤖 Tự xác nhận cọc ${b.id} (căn ${b.unitCode}, khách ${b.customerName}): CTV đã báo cọc và tài khoản nhận ${fmtTr(tx.amount)} (${tx.id}, nội dung "${tx.content}"). Sai thì HUY ${b.id}.`);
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
    await sendTo(ctv, `🎉 Chúc mừng! Căn ${b.unitCode} (${b.id}) đã ký hợp đồng. Hoa hồng ${b.rate}% = ${fmtTr(amount)} (trước thuế), chi theo chính sách. Gõ HH để xem.`);
    await sendTo(leaderOf(b.teamId), `🎉 CTV ${label(ctv)} đã bán căn ${b.unitCode} (${fmtTy(b.price)}).`);
    return ctx.reply(`Đã chốt bán ${b.id}, ghi hoa hồng ${fmtTr(amount)} cho ${label(ctv)}.`);
  }

  async function TRAHH(ctx, args) {
    const c = db().commissions.find((x) => x.bookingId === store.booking(args[0])?.id);
    if (!c) return ctx.reply("Không có hoa hồng cho booking này.");
    if (c.status === "paid") return ctx.reply(`Hoa hồng ${c.bookingId} đã chi rồi.`);
    Object.assign(c, { status: "paid", paidAt: stamp() });
    store.save();
    await sendTo(store.member(c.ctvKey), `💵 Công ty đã chi hoa hồng ${fmtTr(c.amount)} cho booking ${c.bookingId}.`);
    return ctx.reply(`Đã ghi chi hoa hồng ${c.bookingId}.`);
  }

  async function HH(ctx) {
    const list = db().commissions.filter((c) => c.ctvKey === ctx.member.key);
    if (!list.length) return ctx.reply(`Dạ ${xung(ctx.member)} chưa có hoa hồng nào ạ. Giao dịch đầu tiên sắp tới rồi, cần hỗ trợ gì anh/chị cứ nhắn em nhé! 💪`);
    const sum = (st) => list.filter((c) => c.status === st).reduce((s, c) => s + c.amount, 0);
    return ctx.reply(
      `Dạ hoa hồng của ${xung(ctx.member)} (trước thuế) ạ:\n` +
        list.map((c) => `${c.bookingId} · ${fmtTr(c.amount)} · ${c.status === "paid" ? "đã chi" : "chờ chi"}`).join("\n") +
        `\nĐã chi: ${fmtTr(sum("paid"))} · Chờ chi: ${fmtTr(sum("pending"))}`
    );
  }

  async function HUY(ctx, args) {
    const m = ctx.member;
    const b = store.booking(args[0]);
    if (!b || !canTouch(m, b)) return ctx.reply("Dạ em chưa tìm thấy booking này ạ. Anh/chị gõ BK để xem lại mã giúp em nhé.");
    if (b.status === "deposited" && m.role !== "admin") return ctx.reply(`Dạ ${b.id} khách đã cọc rồi nên phải phòng kinh doanh huỷ ạ. Anh/chị nhắn GAP <lý do> để em báo đội trưởng xử lý giúp nhé.`);
    if (b.status !== "holding" && b.status !== "deposited") return ctx.reply(`Dạ ${b.id} hiện ${BK_STATUS[b.status]} nên không cần huỷ nữa ạ.`);
    Object.assign(b, { status: "cancelled", updatedAt: stamp() });
    syncUnit(b.unitCode);
    store.save();
    if (b.ctvKey !== m.key) await sendTo(store.member(b.ctvKey), `Booking ${b.id} (căn ${b.unitCode}) đã bị huỷ bởi ${m.name}.`);
    if (m.role === "ctv") await sendTo(leaderOf(b.teamId), `CTV ${label(m)} đã huỷ giữ căn ${b.unitCode} (${b.id}).`);
    return ctx.reply(`Dạ em đã huỷ ${b.id}, căn ${b.unitCode} trở lại giỏ hàng rồi ạ. Khách cần xem căn khác anh/chị cứ nhắn em nhé.`);
  }

  const none = (a) => a.length === 0;
  const oneBk = (a) => a.length === 1 && BK_RE.test(a[0]);
  // roles: ai được dùng; priv: lệnh có dữ liệu riêng (SĐT khách, hoa hồng) — không chạy trong nhóm
  const TABLE = {
    GIO: { roles: ["admin", "leader", "ctv"], match: (a) => none(a) || (a.length === 1 && /^[A-Z]\d{0,2}$/i.test(a[0])), fn: GIO },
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

  // Hết hạn giữ chỗ + nhắc trước 2 giờ. Booking đã báo cọc thì không tự huỷ (chờ admin xác nhận).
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
        await sendTo(leaderOf(b.teamId), `⌛ Hết hạn giữ căn ${b.unitCode} của CTV ${label(ctv)} (${b.id}).`);
      } else if (left <= 2 * HOUR && !b.warned) {
        b.warned = true;
        await sendTo(ctv, `⏰ ${b.id} (căn ${b.unitCode}, khách ${b.customerName}) hết hạn giữ lúc ${fmtTime(b.holdExpiresAt)}. Khách đã cọc thì báo: COC ${b.id}`);
      }
    }
    store.save();
  }

  // Giỏ hàng hiện tại cho AI đọc. inGroup: bỏ thông tin khách để không lộ trong nhóm.
  function cartContext(member, { inGroup = false } = {}) {
    if (!db().units.length) return "";
    const projs = projectsWithUnits();
    const lines = [`Cập nhật lúc ${fmtTime(stamp())}.${db().webSync ? " Đồng bộ từ web app booking, hoa hồng / giữ tạm / tiền cọc dưới đây là số chính thức của từng dự án." : ""}`];
    for (const p of projs) {
      const info = [p.location && `vị trí ${p.location}`, p.developer && `chủ đầu tư ${p.developer}`].filter(Boolean).join(", ");
      lines.push(`Dự án: ${p.name}${info ? " (" + info + ")" : ""}. Hoa hồng ${p.commissionRate}%, giữ tạm ${p.holdHours} giờ, cọc ${fmtTr(p.deposit || 0)}.${bankLine(p) ? " Tài khoản nhận cọc: " + bankLine(p) + "." : ""}${p.description ? " " + p.description : ""}`);
    }
    const free = db().units.filter((u) => u.status === "available");
    lines.push(`Căn còn trống (${free.length}):`);
    for (const u of free) lines.push(`- ${unitLine(u)}${projs.length > 1 ? " · " + (project(u.projectId)?.name || "") : ""}`);
    const count = {};
    for (const u of db().units) count[u.status] = (count[u.status] || 0) + 1;
    lines.push(`Tổng: ${Object.entries(count).map(([k, v]) => `${UNIT_STATUS[k]} ${v}`).join(", ")}.`);
    if (!inGroup) {
      const mine =
        member.role === "leader"
          ? db().bookings.filter((b) => b.teamId === member.teamId && ["holding", "deposited", "sold"].includes(b.status))
          : db().bookings.filter((b) => b.ctvKey === member.key && b.status !== "cancelled");
      if (mine.length) {
        lines.push(member.role === "leader" ? "Booking của đội người hỏi:" : "Booking của người hỏi:");
        for (const b of mine.slice(-10)) lines.push(`- ${bkLine(b, member.role === "leader")}`);
      }
    }
    return lines.join("\n");
  }

  // AI đề xuất thao tác (GIU/COC/HUY) -> kiểm tra trước, mô tả để người dùng xác nhận.
  // Chỉ đọc, không đổi dữ liệu. Lệnh thật vẫn chạy qua route() nên mọi kiểm tra được làm lại lúc thực hiện.
  function preview(member, action) {
    const { cmd, args } = action;
    if (!route(member.role, cmd, args)) return { ok: false, text: "Dạ thao tác này em chưa hỗ trợ được cho anh/chị ạ. Anh/chị nhắn GAP <nội dung> để em chuyển đội trưởng nhé." };
    if (cmd === "GIU") {
      const u = store.unit(args[0]);
      if (!u) return { ok: false, text: `Dạ em chưa tìm thấy căn ${args[0]} trong giỏ hàng ạ. Anh/chị kiểm tra lại mã giúp em, hoặc gõ GIO để xem các căn đang mở nhé.` };
      if (u.status !== "available") return { ok: false, text: `Dạ tiếc quá, căn ${u.code} hiện ${UNIT_STATUS[u.status]}, không giữ được nữa ạ. Anh/chị gõ GIO để em gợi ý căn còn trống tương tự cho khách nhé.` };
      const rest = args.slice(1).join(" ");
      const phone = (rest.match(PHONE_RE) || [""])[0];
      const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim();
      if (!name || !phone) return { ok: false, text: "Dạ anh/chị cho em xin thêm tên và số điện thoại khách để em giữ căn nhé." };
      const p = project(u.projectId);
      return { ok: true, text: `Giữ căn ${unitLine(u)} cho khách ${name} – ${phone}, giữ tạm ${p.holdHours} giờ.` };
    }
    const b = store.booking(args[0]);
    if (!b || !canTouch(member, b)) return { ok: false, text: "Dạ em chưa tìm thấy booking này của anh/chị ạ. Anh/chị gõ BK để xem lại mã giúp em nhé." };
    if (cmd === "COC") {
      if (b.status !== "holding") return { ok: false, text: `Dạ ${b.id} hiện ${BK_STATUS[b.status]} nên không báo cọc được nữa ạ.` };
      if (b.depositReported) return { ok: false, text: `Dạ ${b.id} anh/chị đã báo cọc rồi ạ, phòng kinh doanh đang kiểm tra. Có xác nhận là em báo ngay nhé.` };
      return { ok: true, text: `Báo khách ${b.customerName} đã chuyển cọc ${fmtTr(b.deposit)} cho căn ${b.unitCode} (${b.id}).` };
    }
    if (b.status === "deposited" && member.role !== "admin") return { ok: false, text: `Dạ ${b.id} khách đã cọc rồi nên phải phòng kinh doanh huỷ ạ. Anh/chị nhắn GAP <lý do> để em báo đội trưởng nhé.` };
    if (b.status !== "holding" && b.status !== "deposited") return { ok: false, text: `Dạ ${b.id} hiện ${BK_STATUS[b.status]} nên không cần huỷ nữa ạ.` };
    return { ok: true, text: `Huỷ ${b.id}: căn ${b.unitCode}, khách ${b.customerName}. Căn sẽ trở lại giỏ hàng.` };
  }

  return { route, expireHolds, cartContext, syncUnit, preview, onBankMessage, applyCatalog };
}

// ---------- dữ liệu thử: 36 căn block A/B/C, giá khớp bảng giá trong knowledge/du-an-mau.md ----------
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
