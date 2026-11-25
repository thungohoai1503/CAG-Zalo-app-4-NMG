// LÕI: AI -> {đội trưởng} -> {CTV}. Không phụ thuộc kênh (giả lập, Zalo cá nhân, Zalo OA sau này).
//
// Kênh gọi core.handle({ channel, userId, displayName, text, reply }) cho mỗi tin nhắn đến.
// Core gửi tin cho người khác qua adapters[channel].sendUser(userId, text).

import crypto from "node:crypto";
import path from "node:path";
import { createLevels, LEVEL_NAME, TIER_NAME, KIND_NAME, ELITE_POSTS_PER_MONTH } from "./levels.js";
import { createBooking, seedCart, UNIT_STATUS, BK_STATUS, xung, adaptPronoun } from "./booking.js";
import { parseBankMessage, isCardMessage } from "./bank.js";
import { timeOf } from "./chatlog.js";
import { VISIT_RE, qrPng } from "./invite.js";
import { PASS_SCORE, QUIZ_SIZE } from "./quiz.js";

export const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase();

// lệnh gõ hai chữ có dấu -> mã lệnh
const TWO_WORD = { "TU CHOI": "TUCHOI", "DONG BO": "DONGBO", "DUYET ANH": "DUYETANH" };
// tin bot gửi: viết lệnh có dấu cho dễ đọc. Chỉ đổi chữ in hoa đứng riêng (không đụng tên người, mã căn)
const ACCENT = [
  [/\bLAM TIEP\b/g, "LÀM TIẾP"], [/\bLAM LAI\b/g, "LÀM LẠI"], [/\bXUNG CHI\b/g, "XƯNG CHỊ"], [/\bXUNG\b/g, "XƯNG"],
  [/\bDUYETANH\b/g, "DUYỆT ẢNH"], [/\bTUCHOIANH\b/g, "TỪ CHỐI ẢNH"], [/\bNANG HANG\b/g, "NÂNG HẠNG"], [/\bTUCHOI\b/g, "TỪ CHỐI"], [/\bDONGBO\b/g, "ĐỒNG BỘ"], [/\bGIO\b/g, "GIỎ"], [/\bCAN\b/g, "CĂN"], [/\bGIU\b/g, "GIỮ"],
  [/\bCOC\b/g, "CỌC"], [/\bHUY\b/g, "HUỶ"], [/\bBAI\b/g, "BÀI"], [/\bDUNG\b/g, "DỪNG"], [/\bGAP\b/g, "GẶP"],
  [/\bTOI\b/g, "TÔI"], [/\bNHAN\b/g, "NHẮN"], [/\bVAO\b/g, "VÀO"], [/\bMA\b/g, "MÃ"], [/\bCHO\b/g, "CHỜ"],
  [/\bDUYET\b/g, "DUYỆT"], [/\bDK\b/g, "ĐK"], [/\bDT\b/g, "ĐT"], [/\bMOI\b/g, "MỜI"], [/\bCHUYEN\b/g, "CHUYỂN"],
];
export const accentCommands = (t) => (typeof t === "string" ? ACCENT.reduce((s, [re, v]) => s.replace(re, v), t) : t);

const ROLE_LABEL = { admin: "Admin", leader: "Đội trưởng", ctv: "CTV" };
const LEVEL_LABEL = { connector: "Connector", partner: "Partner", elite: "Elite" };
// tin trả lời bài kiểm tra (đã bỏ dấu, viết hoa)
const QUIZ_START_RE = /^(BAI|LAM BAI|LAM LAI|BAT DAU|TIEP|LAM TIEP)$/;
const QUIZ_PAUSE_RE = /^(DUNG|TAM DUNG|DUNG LAI)$/;
// CTV đã vào đội gõ để bắt đầu / làm tiếp bài kiểm tra kế tiếp (không có "TIEP" đứng một mình vì hay gặp trong câu chat)
const QUIZ_GO_RE = /^(BAI|LAM BAI|LAM LAI|LAM TIEP|BAT DAU LAM BAI|BAI CO BAN|BAI CAO CAP|BAI CHUYEN SAU|LAM BAI CAO CAP|LAM BAI CHUYEN SAU)$/;
// hỏi về hạng: trả tiến độ lên hạng kế tiếp
const LEVEL_RE = /^(NANG HANG|NANG CAP|LEN HANG|HANG|HANG CUA TOI|XEM HANG|LEN CONNECTOR|LEN PARTNER|LEN ELITE)$/;
const LEVEL_ASK_RE = /\b(NANG HANG|LEN HANG|THANG HANG|LEN (CONNECTOR|PARTNER|ELITE))\b/;
const PHONE_RE = /(?:\+?84|0)\d{8,10}/;
const PENDING_MS = 10 * 60 * 1000;
// trả lời xác nhận / từ chối (đã bỏ dấu, viết hoa). Không dùng "đúng" vì bỏ dấu trùng "dừng".
const YES_RE = /^(CO|CO A|CO EM|OK|OKE|OKAY|DONG Y|XAC NHAN|U|UH|YES|Y|CHOT|LAM DI)$/;
const NO_RE = /^(KHONG|KHONG A|KO|K|NO|THOI|BO|BO QUA|HUY|DUNG LAI)$/;

const HELP = {
  guest: [
    "Dạ em chào anh/chị ạ! Em là trợ lý hỗ trợ đội ngũ cộng tác viên bất động sản 😊",
    "Để em hỗ trợ được, anh/chị đăng ký vào đội giúp em nhé:",
    "• CTV: DK <mã đội> <họ tên> <số điện thoại>",
    "   ví dụ: DK D2-482 Nguyễn Văn An 0901234567",
    "• Đội trưởng nhận đội: DT <mã mời> <tên đội>",
    "Mã đội anh/chị xin đội trưởng của mình nhé. Đăng ký xong mình làm bài kiểm tra ngắn 10 câu ngay trên Zalo là bắt đầu được ạ.",
  ].join("\n"),
  ctv: [
    "Anh/chị cứ nhắn em như nói chuyện bình thường, cần giá, căn trống, chính sách hay giữ chỗ cho khách em đều hỗ trợ ạ. Hoặc gõ nhanh:",
    "• GIO: xem giỏ hàng (GIO A, GIO T1… để lọc theo block)",
    "• CAN <mã căn>: chi tiết một căn, ví dụ CAN B05",
    "• GIU <mã căn> <tên khách> <SĐT khách>: giữ chỗ",
    "• COC <mã booking>: báo khách đã chuyển cọc",
    "• HUY <mã booking>: huỷ giữ chỗ",
    "• BK: booking của mình · HH: hoa hồng của mình",
    "• GAP <nội dung>: gửi thẳng cho đội trưởng",
    "• BAI: làm bài kiểm tra để lên hạng (cơ bản → Connector, cao cấp → Partner, chuyên sâu → Elite)",
    "• NANG HANG: xem hạng hiện tại và cần làm gì để lên hạng tiếp",
    "• Gửi ảnh vào khung chat: ảnh tham gia training (để lên Partner), ảnh bài viết mỗi tuần (để lên / giữ Elite)",
    "• TOI: xem thông tin của mình · XUNG ANH / XUNG CHI: chọn cách em gọi anh/chị",
    "Lưu ý nhỏ: nội dung anh/chị trao đổi với em được lưu lại và đội trưởng xem được ạ.",
  ].join("\n"),
  leader: [
    "Lệnh đội trưởng:",
    "• DS: danh sách CTV trong đội",
    "• CHO: CTV chưa lên hạng Connector và tiến độ bài kiểm tra",
    "• TUCHOI <số>: mời CTV rời đội",
    "• ẢNH: ảnh CTV gửi đang chờ duyệt · DUYETANH <mã> · TUCHOIANH <mã> <lý do>",
    "• TB <nội dung>: thông báo cho cả đội",
    "• CH: câu hỏi CTV đang chờ trả lời",
    "• TL <mã câu hỏi> <nội dung>: trả lời CTV (ví dụ: TL Q3 Căn này còn)",
    "• NHAN <số hoặc tên CTV> <nội dung>: nhắn riêng cho một CTV (ví dụ NHAN Bích mai họp 3h)",
    "• VAO <số hoặc tên CTV>: trò chuyện trực tiếp với CTV (AI tạm dừng) · RA: kết thúc",
    "• MA: xem mã đội để phát cho CTV",
    "• QR: tạo mã QR + link mời CTV vào đội · TKQR: thống kê lượt quét, số CTV đăng ký qua QR",
    "• BKDOI: booking của cả đội",
    "• LS <số, tên hoặc SĐT CTV>: xem 20 tin gần nhất CTV nhắn với trợ lý (ví dụ LS An)",
    "• LSDOI: tóm tắt hôm nay cả đội hỏi trợ lý những gì",
    "• GIO, CAN, GIU, COC, HUY, BK, HH: như CTV",
    "Nhắn tự do thì AI trả lời như trợ lý.",
  ].join("\n"),
  admin: [
    "Lệnh admin:",
    "• MOI: tạo mã mời đội trưởng mới",
    "• DSDOI: danh sách đội",
    "• TBALL <nội dung>: thông báo cho tất cả",
    "• TBDT <nội dung>: thông báo cho các đội trưởng",
    "• CH: câu hỏi đội trưởng chuyển lên",
    "• TL <mã câu hỏi> <nội dung>: trả lời đội trưởng",
    "• NHAN <số> <nội dung>: nhắn riêng · VAO <số>: trò chuyện trực tiếp · RA: kết thúc",
    "• CHUYEN <số CTV> <mã đội>: chuyển CTV sang đội khác",
    "• GIO / CAN <mã căn>: giỏ hàng · BKALL: booking đang giữ và đã cọc",
    "• XNCOC <mã booking>: xác nhận đã nhận cọc",
    "• BAN <mã booking>: chốt bán, ghi hoa hồng · TRAHH <mã booking>: đã chi hoa hồng",
    "• HUY <mã booking>: huỷ booking",
    "• LS <số>: lịch sử chat của một người · LSDOI <mã đội>: tóm tắt hôm nay của đội",
    "• TKQR: thống kê link mời / QR của các đội",
    "• DUYET <số, tên hoặc SĐT>: cho CTV lên hạng Connector luôn (không cần qua bài kiểm tra)",
    "• DONGBO: lấy lại dự án và giỏ hàng từ web app ngay (bình thường tự đồng bộ vài phút một lần)",
  ].join("\n"),
};

export function createCore({ store, ai, adapters = {}, adminCode, chatlog = null, invites = null, quiz = null, publicUrl = "", catalog = null, proofDir = null, relayIdleMs = 30 * 60000, logger = console, now = () => Date.now() }) {
  const db = () => store.db;
  // nhật ký trò chuyện cho đội trưởng / admin xem (LS, LSDOI). Không có chatlog thì bỏ qua.
  const logChat = (key, dir, text, group) => chatlog?.add({ key, dir, text, group });

  const keyOf = (channel, userId) => `${channel}:${userId}`;
  const label = (m) => (m ? `${m.name} (#${m.no})` : "?");

  // tin do người viết (💬 nhắn / trả lời, 📢 thông báo) và bản ghi lịch sử (📋, Lịch sử) giữ nguyên chữ
  const keepWording = (t) => /^(💬|📢|📋|Lịch sử )/.test(String(t));
  const personal = (t, m) => (keepWording(t) ? t : accentCommands(adaptPronoun(t, m)));
  const forGroup = (t) => (keepWording(t) ? t : accentCommands(t));

  // đọc giới tính từ hồ sơ Zalo một lần cho mỗi người (kênh không hỗ trợ thì bỏ qua)
  async function ensureGender(m) {
    if (!m || m.gender || m.genderTried) return;
    const ad = adapters[m.channel];
    if (typeof ad?.gender !== "function") return;
    m.genderTried = true;
    try {
      const g = await ad.gender(m.userId);
      if (g === "male" || g === "female") Object.assign(m, { gender: g, genderSource: "zalo" });
    } catch (e) {
      logger.warn?.("[core] đọc giới tính lỗi:", e.message);
    }
    store.save();
  }

  async function sendTo(member, text) {
    if (!member) return;
    text = personal(text, member);
    const ad = adapters[member.channel];
    if (!ad) return logger.warn(`[core] không có kênh ${member.channel} để gửi cho ${member.name}`);
    try {
      await ad.sendUser(member.userId, text);
      logChat(member.key, "note", text);
    } catch (e) {
      logger.error(`[core] gửi cho ${member.name} lỗi:`, e.message);
    }
  }
  async function sendMany(members, text) {
    for (const m of members) await sendTo(m, text);
  }
  // Ghi lời đội trưởng / admin vào trí nhớ AI của người đó. Lịch sử gửi Claude phải bắt đầu bằng lượt "user"
  // (store.pushHistory tự bỏ lượt "assistant" đứng đầu), nên khi lịch sử còn trống thì ghi thành ghi chú.
  function staffNote(key, text) {
    if ((store.db.history[key] || []).length) store.pushHistory(key, "assistant", text);
    else store.pushHistory(key, "user", `[Ghi chú cho trợ lý, không phải câu hỏi] ${text}`);
  }
  const activeAdmins = () => db().admins.map((k) => store.member(k)).filter(Boolean);
  // thao tác AI đề xuất, chờ người dùng xác nhận: memberKey -> { action: { cmd, args }, expiresAt }
  const pending = new Map();
  const levels = createLevels({ store, quiz, dir: proofDir || path.join(path.dirname(store.file), "proofs"), now });
  const booking = createBooking({ store, sendTo, sendMany, label: (m) => label(m), activeAdmins, now });

  // ---------- đồng bộ giỏ hàng từ web app (chỉ đọc) ----------
  // catalog.read() trả { projects, units } (src/webapp-sync.js). Căn trùng giữa 2 hệ thống thì báo admin + đội trưởng.
  async function syncCatalog() {
    if (!catalog) return null;
    const r = booking.applyCatalog(catalog.read());
    for (const c of r.conflicts) {
      const ctv = store.member(c.booking.ctvKey);
      const msg =
        `⚠️ Căn ${c.unit.code}: web app đang ghi "${UNIT_STATUS[c.webStatus]}", trong khi trên Zalo có ${c.booking.id} (${BK_STATUS[c.booking.status]}) của CTV ${ctv ? label(ctv) : "?"}, khách ${c.booking.customerName}. ` +
        "Phòng kinh doanh kiểm tra ngay để tránh bán trùng.";
      await sendMany(activeAdmins(), msg);
      const leader = store.member(store.team(c.booking.teamId)?.leaderKey);
      if (leader) await sendTo(leader, msg);
    }
    return r;
  }
  async function cmdDONGBO(ctx) {
    if (!catalog) return ctx.reply("Chưa bật đồng bộ web app. Đặt WEBAPP_DB trong .env (đường dẫn tới data/app.db của web app) rồi khởi động lại.");
    try {
      const r = await syncCatalog();
      return ctx.reply(
        `Đã đồng bộ từ web app: ${r.projects} dự án, ${r.units} căn (còn trống ${r.free}).` +
          (r.kept.length ? `\nGiữ lại vì đang có booking trên Zalo: ${r.kept.join(", ")}.` : "") +
          (r.conflicts.length ? `\nCăn trùng mới phát hiện: ${r.conflicts.length} (đã báo ở tin riêng).` : "")
      );
    } catch (e) {
      logger.error("[webapp] đồng bộ lỗi:", e.message);
      return ctx.reply(`Đồng bộ lỗi: ${e.message}`);
    }
  }

  function createMember({ channel, userId, name, phone = "", role, teamId = null, status = "active" }) {
    const m = {
      key: keyOf(channel, userId),
      no: store.next("member"),
      channel,
      userId: String(userId),
      name,
      phone,
      role,
      teamId,
      status,
      createdAt: new Date().toISOString(),
    };
    db().members.push(m);
    return m;
  }

  function newTeamCode(teamNo) {
    for (;;) {
      const code = `D${teamNo}-${crypto.randomInt(100, 1000)}`;
      if (!store.teamByCode(code)) return code;
    }
  }

  // ---------- đăng ký ----------
  async function cmdAdmin(ctx, args) {
    if (!adminCode || args[0] !== adminCode) return ctx.reply("Mã admin không đúng.");
    let m = store.member(ctx.key);
    if (!m) m = createMember({ channel: ctx.channel, userId: ctx.userId, name: ctx.displayName || "Admin", role: "admin" });
    else m.role = "admin";
    if (!db().admins.includes(m.key)) db().admins.push(m.key);
    store.save();
    return ctx.reply(`Đã nhận quyền admin.\n\n${HELP.admin}`);
  }

  async function cmdDT(ctx, args, raw) {
    if (ctx.member && ctx.member.status === "active") return ctx.reply("Anh/chị đã có trong hệ thống rồi.");
    const code = args[0];
    const inv = db().invites.find((i) => i.code.toUpperCase() === String(code || "").toUpperCase() && !i.usedBy);
    if (!inv) return ctx.reply("Mã mời không đúng hoặc đã dùng. Liên hệ admin để lấy mã mới.");
    const leaderName = ctx.displayName || "Đội trưởng";
    const teamName = raw.split(/\s+/).slice(2).join(" ").trim() || `Đội ${leaderName}`;
    const teamNo = store.next("team");
    const team = { id: `T${teamNo}`, code: newTeamCode(teamNo), name: teamName, leaderKey: ctx.key, createdAt: new Date().toISOString() };
    db().teams.push(team);
    let m = ctx.member;
    if (m) Object.assign(m, { role: "leader", teamId: team.id, status: "active" });
    else m = createMember({ channel: ctx.channel, userId: ctx.userId, name: leaderName, role: "leader", teamId: team.id });
    inv.usedBy = m.key;
    await ensureGender(m);
    store.save();
    await sendMany(activeAdmins(), `✅ ${leaderName} đã nhận đội "${team.name}" (mã đội ${team.code}).`);
    const l = inviteLinks(team);
    await ctx.reply(
      `🎉 Chào đội trưởng ${leaderName}! Đội "${team.name}" đã được tạo.\n` +
        `Mã đội: ${team.code}\n` +
        (l
          ? `Mời CTV: gửi link ${l.page} hoặc cho CTV quét mã QR (em gửi ngay sau tin này). Cần lại mã QR bất cứ lúc nào: gõ QR.\n`
          : `CTV đăng ký: DK ${team.code} <họ tên> <số điện thoại>\n`) +
        `\n${HELP.leader}`
    );
    if (l) await sendTeamQr(m, team);
    return;
  }

  async function cmdDK(ctx, args, raw) {
    if (ctx.member?.status === "active") return ctx.reply(`Dạ ${xung(ctx.member)} đã ở trong ${teamLabel(ctx.member.teamId)} rồi ạ. Cần gì anh/chị cứ nhắn em nhé.`);
    if (ctx.member?.status === "pending") return ctx.reply("Dạ đăng ký của anh/chị em đã nhận rồi ạ. Anh/chị gõ BAI để làm bài 10 câu nhé.");
    const team = invites ? invites.findTeam(args[0]) : store.teamByCode(args[0] || "");
    if (!team) return ctx.reply("Dạ em chưa tìm thấy mã đội này ạ. Anh/chị kiểm tra lại mã với đội trưởng giúp em nhé.\nCú pháp: DK <mã đội> <họ tên> <số điện thoại>");
    let rest = raw.split(/\s+/).slice(2).join(" ");
    const visitId = (rest.match(VISIT_RE) || [])[0];
    if (visitId) rest = rest.replace(VISIT_RE, " ");
    const phone = (rest.match(PHONE_RE) || [""])[0];
    const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim() || ctx.displayName;
    if (!name) return ctx.reply("Dạ anh/chị cho em xin họ tên đầy đủ nhé.\nCú pháp: DK <mã đội> <họ tên> <số điện thoại>");
    // vào đội ngay. Có bài kiểm tra thì chưa có hạng (làm bài để lên Connector); chưa có bài thì là Connector luôn
    const withQuiz = quiz?.enabled();
    const level = withQuiz ? null : "connector";
    let m = ctx.member;
    if (m) Object.assign(m, { name, phone, role: "ctv", teamId: team.id, status: "active", level });
    else m = createMember({ channel: ctx.channel, userId: ctx.userId, name, phone, role: "ctv", teamId: team.id, status: "active" });
    m.level = level;
    store.save();
    await ensureGender(m);
    const viaQr = visitId && invites ? invites.claim(visitId, m.key, team.id) : false;
    const leader = store.member(team.leaderKey);
    await sendTo(
      leader,
      `🆕 CTV mới vào đội${viaQr ? " (qua link mời / QR)" : ""}: ${m.gender === "male" ? "anh " : m.gender === "female" ? "chị " : ""}${name}${phone ? " – " + phone : ""} (#${m.no}).\n` +
        (withQuiz
          ? `Chưa có hạng: hỏi trợ lý được, chưa giữ chỗ được. Làm bài ${QUIZ_SIZE} câu đúng từ ${PASS_SCORE} câu là lên Connector. Không nhận người này: TUCHOI ${m.no}`
          : `Hạng Connector. Không nhận người này: TUCHOI ${m.no}`)
    );
    const head =
      `🎉 Dạ em chào ${xung(m)}, anh/chị đã đăng ký thành công vào "${team.name}"${leader ? ` (đội trưởng ${leader.name})` : ""} rồi ạ!` +
      `${phone ? "" : "\nAnh/chị chưa ghi số điện thoại, đội trưởng sẽ liên hệ lại qua Zalo nhé."}\nLưu ý nhỏ: nội dung anh/chị trao đổi với em được lưu lại và đội trưởng xem được ạ.`;
    if (!withQuiz) return ctx.reply(`${head}\nAnh/chị đang ở hạng Connector, cần thông tin dự án, giỏ hàng hay giữ chỗ cho khách cứ nhắn em nhé.\n\n${HELP.ctv}`);
    return ctx.reply(
      `${head}\n\nTừ giờ anh/chị hỏi em mọi thông tin về dự án, giỏ hàng, chính sách được luôn ạ.\n\n` +
        `⭐ Để lên hạng Connector (được giữ chỗ cho khách và nhận hoa hồng), anh/chị làm bài ${QUIZ_SIZE} câu ngắn về quy trình bán hàng, đúng từ ${PASS_SCORE} câu là lên hạng ngay. Sẵn sàng thì gõ BAI để bắt đầu nhé. Chưa muốn làm cũng không sao ạ.`
    );
  }

  // ---------- bài kiểm tra cơ bản (CTV chờ vào đội) ----------
  // CTV chưa vào đội thì không dùng được AI, nên trong lúc làm bài AI không thể "nhắc bài".
  async function quizTurn(ctx, text, tier = "basic") {
    const m = ctx.member;
    const t = normalize(text).replace(/^(CAU|DAP AN|CHON)\s+/, "").replace(/[.!,):\s]+$/g, "").trim();
    let a = quiz.current(m.key, tier);
    if (QUIZ_START_RE.test(t) || QUIZ_GO_RE.test(t)) {
      const resume = a && a.answers.length > 0;
      a = quiz.start(m.key, tier);
      store.save();
      const intro = resume
        ? `Dạ mình làm tiếp bài ${TIER_NAME[tier]} từ câu ${a.answers.length + 1} nhé.`
        : `Dạ mình bắt đầu bài ${TIER_NAME[tier]} ${a.ids.length} câu nhé. Anh/chị trả lời từng câu bằng A, B, C hoặc D, bận thì gõ DUNG để tạm dừng ạ.`;
      return ctx.reply(`${intro}\n\n${quiz.questionText(a)}`);
    }
    if (QUIZ_PAUSE_RE.test(t)) {
      return ctx.reply(a ? `Dạ em tạm dừng ở câu ${a.answers.length + 1}/${a.ids.length} rồi ạ. Lúc nào rảnh anh/chị gõ BAI để làm tiếp nhé.` : "Dạ anh/chị gõ BAI để bắt đầu bài kiểm tra nhé.");
    }
    if (/^[ABCD]$/.test(t) && a) {
      const n = a.answers.length + 1;
      const r = quiz.answer(a, t);
      store.save();
      if (!r.done) return ctx.reply(`Dạ em ghi nhận câu ${n}: ${t}.\n\n${quiz.questionText(a)}`);
      return finishQuiz(ctx, r, tier);
    }
    if (a) return ctx.reply(`Dạ mình đang làm dở bài kiểm tra ạ, anh/chị chọn giúp em A, B, C hoặc D nhé (bận thì gõ DUNG để tạm dừng).\n\n${quiz.questionText(a)}`);
    return ctx.reply(`Dạ anh/chị gõ BAI để làm bài kiểm tra ${QUIZ_SIZE} câu, đúng từ ${PASS_SCORE} câu là lên hạng Connector nhé.`);
  }

  async function finishQuiz(ctx, r, tier = "basic") {
    const m = ctx.member;
    const team = store.team(m.teamId);
    const leader = team && store.member(team.leaderKey);
    if (tier !== "basic") return finishUpperQuiz(ctx, r, tier, leader);
    if (!r.passed) {
      const { tries } = quiz.summary(m.key);
      if (tries === 1) await sendTo(leader, `📝 CTV ${label(m)} làm bài kiểm tra cơ bản lần đầu được ${r.score}/${r.size}, chưa đạt. Gõ CHO để xem các CTV đang chờ.`);
      return ctx.reply(
        `Dạ em ghi nhận câu ${r.size} rồi ạ. Lần này anh/chị đúng ${r.score}/${r.size} câu, mình cần ${PASS_SCORE}/${QUIZ_SIZE} để lên Connector. Không sao đâu, anh/chị xem lại quy trình giữ chỗ, cọc, hoa hồng một chút rồi gõ BAI làm lại nhé, vẫn ${r.size} câu này, chỉ đổi thứ tự đáp án thôi. Trong lúc đó anh/chị vẫn hỏi em mọi thông tin bình thường ạ. 💪`
      );
    }
    levels.passQuiz(m, "basic");
    if (!m.level) m.level = "connector";
    store.save();
    await sendTo(leader, `✅ CTV ${label(m)} vượt bài kiểm tra cơ bản (${r.score}/${r.size}), đã lên hạng Connector.`);
    return ctx.reply(`🎉 Xuất sắc, đúng ${r.score}/${r.size} câu! Chúc mừng ${m.name} đã lên hạng Connector ạ. Từ giờ anh/chị giữ chỗ cho khách và nhận hoa hồng được rồi, em đồng hành cùng anh/chị nhé.\n\n${HELP.ctv}`);
  }

  // bài cao cấp / chuyên sâu
  async function finishUpperQuiz(ctx, r, tier, leader) {
    const m = ctx.member;
    const target = tier === "advanced" ? "Partner" : "Elite";
    if (!r.passed) {
      const { tries } = quiz.summary(m.key, tier);
      if (tries === 1) await sendTo(leader, `📝 CTV ${label(m)} làm bài ${TIER_NAME[tier]} lần đầu được ${r.score}/${r.size}, chưa đạt.`);
      return ctx.reply(
        `Dạ em ghi nhận câu ${r.size} rồi ạ. Lần này anh/chị đúng ${r.score}/${r.size} câu, bài ${TIER_NAME[tier]} cần ${PASS_SCORE}/${QUIZ_SIZE} ạ. Anh/chị ôn thêm rồi gõ BAI làm lại nhé, vẫn ${r.size} câu này, chỉ đổi thứ tự đáp án. 💪`
      );
    }
    const change = levels.passQuiz(m, tier);
    store.save();
    await sendTo(leader, `✅ CTV ${label(m)} vượt bài ${TIER_NAME[tier]} (${r.score}/${r.size}).`);
    if (change) {
      await announceLevel(m, change, { skipCtv: true });
      return ctx.reply(`🎉 Xuất sắc, đúng ${r.score}/${r.size} câu! Chúc mừng ${m.name} đã lên hạng ${LEVEL_NAME[change.level]} ạ.\n\n${levels.progressText(m)}`);
    }
    const next =
      tier === "advanced"
        ? "Còn một bước nữa để lên Partner: anh/chị gửi ảnh tham gia training vào khung chat này, đội trưởng duyệt là lên hạng ngay ạ."
        : `Còn một bước nữa để lên Elite: đủ ${ELITE_POSTS_PER_MONTH} bài viết được đội trưởng duyệt trong tháng. Mỗi tuần anh/chị gửi ảnh chụp bài viết vào khung chat này nhé.`;
    return ctx.reply(`🎉 Xuất sắc, đúng ${r.score}/${r.size} câu, anh/chị đã qua bài ${TIER_NAME[tier]} ạ!\n${next}\n(Mục tiêu: hạng ${target})`);
  }

  // báo đổi hạng cho CTV và đội trưởng
  async function announceLevel(m, change, { skipCtv = false } = {}) {
    if (!change) return;
    const leader = store.member(store.team(m.teamId)?.leaderKey);
    const name = LEVEL_NAME[change.level];
    if (change.up) {
      if (!skipCtv) await sendTo(m, `🎉 Chúc mừng ${m.name} đã lên hạng ${name}! ${change.reason}.\nGõ NANG HANG để xem bước tiếp theo nhé.`);
      await sendTo(leader, `⬆️ CTV ${label(m)} lên hạng ${name} (${change.reason}).`);
    } else {
      if (!skipCtv) await sendTo(m, `Dạ em báo anh/chị: tài khoản về hạng ${name} ạ. ${change.reason}.\nGõ NANG HANG để xem cách lấy lại hạng nhé.`);
      await sendTo(leader, `⬇️ CTV ${label(m)} về hạng ${name} (${change.reason}).`);
    }
  }

  // ---------- ảnh CTV gửi để xét hạng ----------
  async function sendImageTo(member, image, caption) {
    if (!member) return false;
    caption = personal(caption, member);
    const ad = adapters[member.channel];
    if (typeof ad?.sendImage !== "function") {
      await sendTo(member, `${caption}\n(Ảnh xem trên máy chủ, kênh này chưa gửi được ảnh.)`);
      return false;
    }
    try {
      await ad.sendImage(member.userId, image, caption);
      logChat(member.key, "note", `[ảnh] ${caption}`);
      return true;
    } catch (e) {
      logger.error("[core] gửi ảnh lỗi:", e.message);
      return false;
    }
  }

  async function cmdProof(ctx, image, caption) {
    const m = ctx.member;
    const kind = levels.proofKind(m, caption);
    const block = levels.proofBlock(m, kind);
    const MSG = {
      need_connector: `Dạ ảnh training và ảnh bài viết dùng để xét hạng Partner, Elite ạ. Anh/chị cần lên Connector trước: gõ BAI làm bài ${QUIZ_SIZE} câu nhé.`,
      training_done: "Dạ ảnh tham gia training của anh/chị đã được duyệt rồi ạ, không cần gửi thêm. Gõ NANG HANG để xem còn thiếu gì nhé.",
      training_pending: "Dạ ảnh training trước của anh/chị đang chờ đội trưởng duyệt ạ, có kết quả em báo ngay nhé.",
      need_partner: "Dạ báo cáo bài viết dành cho hạng Partner trở lên ạ. Gõ NANG HANG để xem cách lên Partner nhé.",
    };
    if (block) return ctx.reply(MSG[block]);
    const p = levels.saveProof(m, kind, image, caption);
    store.save();
    const leader = store.member(store.team(m.teamId)?.leaderKey);
    await sendImageTo(
      leader,
      { data: image.data, filename: `${p.id}.${/png/i.test(image.mime || "") ? "png" : "jpg"}`, width: image.width, height: image.height },
      `📷 CTV ${label(m)} gửi ${KIND_NAME[kind]} (mã ${p.id})${caption ? `: ${caption}` : ""}.\nDuyệt: DUYETANH ${p.id} · Từ chối: TUCHOIANH ${p.id} <lý do>`
    );
    const after = kind === "training" ? "Đội trưởng duyệt xong, nếu anh/chị đã qua bài cao cấp là lên Partner ngay ạ." : `Tháng này đã duyệt ${levels.approvedPosts(m.key)}/${ELITE_POSTS_PER_MONTH} bài.`;
    return ctx.reply(`Dạ em đã nhận ${KIND_NAME[kind]} và chuyển đội trưởng duyệt rồi ạ (mã ${p.id}). ${after}`);
  }

  // đội trưởng: xem / duyệt / từ chối ảnh của CTV đội mình
  async function cmdANH(ctx) {
    const list = levels.pendingProofs(ctx.member.teamId);
    if (!list.length) return ctx.reply("Không có ảnh nào đang chờ duyệt.");
    return ctx.reply(
      "Ảnh CTV gửi đang chờ duyệt:\n" +
        list.map((p) => `${p.id} · ${label(store.member(p.memberKey))} · ${KIND_NAME[p.kind]} · ${timeOf(Date.parse(p.createdAt))}`).join("\n") +
        "\nDuyệt: DUYETANH <mã> · Từ chối: TUCHOIANH <mã> <lý do>"
    );
  }
  async function cmdReviewProof(ctx, args, approve) {
    const p = levels.proof(args[0]);
    if (!p || p.teamId !== ctx.member.teamId) return ctx.reply("Không tìm thấy ảnh này của CTV trong đội. Gõ ẢNH để xem ảnh đang chờ.");
    if (p.status !== "pending") return ctx.reply(`Ảnh ${p.id} đã ${p.status === "approved" ? "được duyệt" : "bị từ chối"} rồi.`);
    const note = args.slice(1).join(" ").trim();
    if (!approve && !note) return ctx.reply(`Anh/chị ghi lý do từ chối giúp em, ví dụ: TUCHOIANH ${p.id} ảnh mờ, không thấy tên sự kiện`);
    const { m, change } = levels.review(p, ctx.member, approve, note);
    store.save();
    if (m) {
      if (approve) await sendTo(m, `✅ Đội trưởng đã duyệt ${KIND_NAME[p.kind]} của anh/chị (mã ${p.id}).${change ? "" : "\n" + levels.progressText(m)}`);
      else await sendTo(m, `Dạ ${KIND_NAME[p.kind]} (mã ${p.id}) chưa được duyệt ạ. Lý do: ${note}\nAnh/chị gửi lại ảnh khác vào khung chat này nhé.`);
      if (change) await announceLevel(m, change);
    }
    return ctx.reply(`${approve ? "Đã duyệt" : "Đã từ chối"} ảnh ${p.id} của ${label(m)}.${change ? ` CTV lên hạng ${LEVEL_NAME[change.level]}.` : ""}`);
  }

  // đầu tháng: hạ Elite chưa đủ bài viết (gọi định kỳ)
  async function monthlyEliteCheck() {
    const downs = levels.monthlyEliteCheck();
    store.save();
    for (const { m, reason } of downs) await announceLevel(m, { up: false, level: "partner", reason });
    return downs.length;
  }

  const teamLabel = (teamId) => {
    const t = store.team(teamId);
    return t ? `đội "${t.name}"` : "đội ?";
  };

  // ---------- đội trưởng ----------
  function myTeam(ctx) {
    return ctx.member?.role === "leader" ? store.team(ctx.member.teamId) : null;
  }

  async function cmdDS(ctx) {
    const team = myTeam(ctx);
    const list = store.teamMembers(team.id);
    if (!list.length) return ctx.reply(`Đội "${team.name}" chưa có CTV nào. Mã đội: ${team.code}`);
    return ctx.reply(
      `Đội "${team.name}" – ${list.length} CTV:\n` + list.map((m) => `#${m.no} ${m.name}${m.phone ? " – " + m.phone : ""} · ${m.level ? LEVEL_LABEL[m.level] : "chưa có hạng"}`).join("\n")
    );
  }

  async function cmdCHO(ctx) {
    const team = myTeam(ctx);
    const list = store.teamMembers(team.id, null).filter((m) => m.status === "pending" || (m.status === "active" && !m.level));
    if (!list.length) return ctx.reply("Tất cả CTV trong đội đều đã lên hạng Connector.");
    const quizNote = (m) => {
      if (!quiz?.enabled()) return "";
      const q = quiz.summary(m.key);
      if (q.doing && !q.tries) return ` – đang làm bài (câu ${q.doing.answers.length + 1}/${q.doing.ids.length})`;
      if (q.tries) return ` – đã làm ${q.tries} lần, cao nhất ${q.best}/${QUIZ_SIZE}`;
      return " – chưa làm bài";
    };
    return ctx.reply(
      "CTV chưa lên hạng Connector:\n" + list.map((m) => `#${m.no} ${m.name} ${m.phone}${quizNote(m)}`).join("\n") +
        (quiz?.enabled() ? `\nCTV đúng ${PASS_SCORE}/${QUIZ_SIZE} câu là tự lên Connector. Mời rời đội: TUCHOI <số>` : "\nTrả lời: DUYET <số> hoặc TUCHOI <số>")
    );
  }

  async function cmdDuyet(ctx, args, approve) {
    const team = myTeam(ctx);
    const m = store.memberByNo((args[0] || "").replace("#", ""));
    if (!m || m.teamId !== team.id || m.role !== "ctv") return ctx.reply("Không tìm thấy CTV này trong đội của anh/chị.");
    if (m.status === "rejected") return ctx.reply(`${label(m)} đã không còn trong đội.`);
    if (!approve) {
      // mời rời đội: người đang chờ hoặc đang trong đội
      Object.assign(m, { status: "rejected" });
      store.save();
      await sendTo(m, `Dạ em rất tiếc, anh/chị không còn trong đội "${team.name}" ạ. Anh/chị liên hệ đội trưởng để biết thêm nhé.`);
      return ctx.reply(`Đã mời ${label(m)} rời đội.`);
    }
    if (m.status === "active" && m.level) return ctx.reply(`${label(m)} đã ở hạng ${LEVEL_LABEL[m.level]} rồi.`);
    if (quiz?.enabled() && !m.basicPassedAt) {
      return ctx.reply(`${label(m)} chưa vượt bài kiểm tra cơ bản (đúng ${PASS_SCORE}/${QUIZ_SIZE}). Qua bài là CTV tự lên Connector. Mời rời đội: TUCHOI ${m.no}`);
    }
    Object.assign(m, { status: "active", level: m.level || "connector" });
    store.save();
    await sendTo(m, `🎉 Chào mừng ${m.name} đã vào đội "${team.name}", hạng Connector! Từ giờ em đồng hành cùng anh/chị nhé.\n\n${HELP.ctv}`);
    return ctx.reply(`Đã duyệt ${label(m)}.`);
  }

  // admin: duyệt thẳng CTV đang chờ, kể cả chưa qua bài kiểm tra (đội trưởng thì vẫn phải chờ CTV qua bài)
  async function cmdAdminDuyet(ctx, args) {
    const pending = db().members.filter((x) => x.role === "ctv" && (x.status === "pending" || (x.status === "active" && !x.level)));
    const { m, msg } = pickOne(ctx, findPeople(pending, args), args.join(" "), "DUYET");
    if (!m) return ctx.reply(msg === notFoundMsg(ctx) ? "Không có CTV chưa lên Connector nào khớp (theo số, tên hoặc SĐT)." : msg);
    const team = store.team(m.teamId);
    Object.assign(m, { status: "active", level: m.level || "connector", approvedBy: ctx.member.key, approvedAt: new Date(now()).toISOString() });
    store.save();
    await sendTo(m, `🎉 Chào mừng ${m.name} đã vào đội "${team?.name}", hạng Connector! Từ giờ em đồng hành cùng anh/chị nhé.\n\n${HELP.ctv}`);
    const leader = team && store.member(team.leaderKey);
    if (leader) await sendTo(leader, `✅ Admin đã duyệt CTV ${label(m)} lên hạng Connector (không cần qua bài kiểm tra).`);
    return ctx.reply(`Đã duyệt ${label(m)} lên hạng Connector (đội "${team?.name}").`);
  }

  async function cmdTB(ctx, raw) {
    const team = myTeam(ctx);
    const text = raw.replace(/^\S+\s*/, "").trim();
    if (!text) return ctx.reply("Cú pháp: TB <nội dung thông báo>");
    const list = store.teamMembers(team.id);
    await sendMany(list, `📢 Đội trưởng ${ctx.member.name}:\n${text}`);
    return ctx.reply(`Đã gửi thông báo cho ${list.length} CTV.`);
  }

  async function cmdMA(ctx) {
    const team = myTeam(ctx);
    const l = inviteLinks(team);
    return ctx.reply(`Mã đội "${team.name}": ${team.code}\nCTV đăng ký: DK ${team.code} <họ tên> <số điện thoại>${l ? `\nHoặc gửi link mời: ${l.page}` : ""}`);
  }

  // câu hỏi đang chờ mà người này có quyền trả lời
  function answerableQuestions(member) {
    return db().questions.filter((q) => {
      if (q.status !== "open") return false;
      if (member.role === "admin") return q.toRole === "admin";
      if (member.role === "leader") return q.toRole === "leader" && q.teamId === member.teamId;
      return false;
    });
  }

  async function cmdCH(ctx) {
    const list = answerableQuestions(ctx.member);
    if (!list.length) return ctx.reply("Không có câu hỏi nào đang chờ.");
    return ctx.reply(
      list.map((q) => `[${q.id}] ${label(store.member(q.fromKey))}: ${q.summary || q.text}`).join("\n") + "\nTrả lời: TL <mã> <nội dung>"
    );
  }

  async function cmdTL(ctx, args, raw) {
    const q = store.question(args[0] || "");
    const text = raw.split(/\s+/).slice(2).join(" ").trim();
    if (!q || !text) return ctx.reply("Cú pháp: TL <mã câu hỏi> <nội dung>. Gõ CH để xem các câu đang chờ.");
    if (!answerableQuestions(ctx.member).includes(q)) {
      return ctx.reply(q.status === "answered" ? `Câu ${q.id} đã được trả lời rồi.` : `Anh/chị không có quyền trả lời câu ${q.id}.`);
    }
    Object.assign(q, { status: "answered", answer: text, answeredBy: ctx.key, answeredAt: new Date().toISOString() });
    db().faq.push({ teamId: q.teamId, q: q.summary || q.text, a: text, by: ctx.member.name, at: q.answeredAt });
    const asker = store.member(q.fromKey);
    if (asker) staffNote(asker.key, `(${ROLE_LABEL[ctx.member.role]} ${ctx.member.name} trả lời) ${text}`);
    store.save();
    await sendTo(asker, `💬 ${ROLE_LABEL[ctx.member.role]} ${ctx.member.name} trả lời câu hỏi [${q.id}]:\n${text}`);
    return ctx.reply(`Đã gửi câu trả lời cho ${label(asker)}.`);
  }

  // ---------- admin ----------
  async function cmdMOI(ctx) {
    const code = "M" + crypto.randomInt(100000, 1000000);
    db().invites.push({ code, createdBy: ctx.key, usedBy: null, createdAt: new Date().toISOString() });
    store.save();
    return ctx.reply(`Mã mời đội trưởng: ${code}\nGửi người đó cú pháp: DT ${code} <tên đội>`);
  }

  async function cmdDSDOI(ctx) {
    if (!db().teams.length) return ctx.reply("Chưa có đội nào. Gõ MOI để tạo mã mời đội trưởng.");
    return ctx.reply(
      db()
        .teams.map((t) => {
          const leader = store.member(t.leaderKey);
          const ctvs = store.teamMembers(t.id);
          return `${t.name} (${t.code}) – ĐT: ${leader?.name || "?"} – ${ctvs.length} CTV${ctvs.length ? ": " + ctvs.map((m) => m.name).join(", ") : ""}`;
        })
        .join("\n")
    );
  }

  async function cmdTBALL(ctx, raw, onlyLeaders) {
    const text = raw.replace(/^\S+\s*/, "").trim();
    if (!text) return ctx.reply(`Cú pháp: ${onlyLeaders ? "TBDT" : "TBALL"} <nội dung>`);
    const list = db().members.filter((m) => m.status === "active" && (m.role === "leader" || (!onlyLeaders && m.role === "ctv")));
    await sendMany(list, `📢 Thông báo từ admin:\n${text}`);
    return ctx.reply(`Đã gửi cho ${list.length} người.`);
  }

  async function cmdCHUYEN(ctx, args) {
    const m = store.memberByNo((args[0] || "").replace("#", ""));
    const team = store.teamByCode(args[1] || "");
    if (!m || m.role !== "ctv" || !team) return ctx.reply("Cú pháp: CHUYEN <số CTV> <mã đội>");
    const old = store.team(m.teamId);
    m.teamId = team.id;
    store.save();
    await sendTo(m, `Anh/chị đã được chuyển sang đội "${team.name}".`);
    await sendTo(store.member(team.leaderKey), `CTV ${label(m)} vừa được chuyển vào đội của anh/chị.`);
    if (old) await sendTo(store.member(old.leaderKey), `CTV ${label(m)} đã được chuyển sang đội "${team.name}".`);
    return ctx.reply(`Đã chuyển ${label(m)} sang "${team.name}".`);
  }

  // ---------- link mời / mã QR của đội (giống web app) ----------
  const inviteLinks = (team) => {
    const b = (publicUrl || "").replace(/\/+$/, "");
    return b ? { page: `${b}/moi/${team.code}`, qr: `${b}/qr/${team.code}`, img: `${b}/moi/${team.code}/qr.png` } : null;
  };
  // gửi ảnh mã QR mời CTV của đội vào Zalo đội trưởng (kênh không gửi được ảnh thì chỉ gửi link)
  async function sendTeamQr(member, team) {
    const l = inviteLinks(team);
    if (!l) return false;
    const ad = adapters[member.channel];
    if (typeof ad?.sendImage !== "function") return false;
    try {
      const img = qrPng(l.page);
      await ad.sendImage(member.userId, { ...img, filename: `qr-${team.code}.png` }, `Mã QR mời CTV vào "${team.name}"`);
      logChat(member.key, "out", `[ảnh mã QR ${team.code}]`);
      return true;
    } catch (e) {
      logger.error("[core] gửi ảnh QR lỗi:", e.message);
      return false;
    }
  }

  async function cmdQR(ctx) {
    const team = myTeam(ctx);
    const l = inviteLinks(team);
    if (!l) return ctx.reply(`Chưa cài địa chỉ công khai (PUBLIC_URL) nên chưa có link mời. Tạm thời CTV nhắn: DK ${team.code} <họ tên> <SĐT>`);
    const sent = !ctx.isGroup && (await sendTeamQr(ctx.member, team));
    return ctx.reply(
      `${sent ? "📷 Ảnh mã QR của đội em vừa gửi ở trên, anh/chị lưu lại để gửi CTV hoặc in ra nhé.\n\n" : ""}Link mời "${team.name}" (gửi cho CTV hoặc đăng lên nhóm):\n${l.page}\n\nTrang mã QR để mở trên điện thoại hoặc in ra:\n${l.qr}\nẢnh QR: ${l.img}\n\nCTV quét xong, máy sẽ sao chép sẵn câu đăng ký và mở Zalo trợ lý. Xem lượt quét: TKQR`
    );
  }

  function qrStatsText(team) {
    const s = invites.stats(team.id);
    const ctvs = db().members.filter((m) => m.teamId === team.id && m.role === "ctv");
    const viaQr = ctvs.filter((m) => s.claimed.has(m.key));
    const by = (st) => viaQr.filter((m) => m.status === st).length;
    const lines = [
      `${team.name} (${team.code}): ${s.opens} lượt mở link / quét QR từ ${s.devices} máy, hôm nay ${s.today}.`,
      `Đăng ký qua QR: ${viaQr.length} (đã vào đội ${by("active")}, đang chờ ${by("pending")}, từ chối ${by("rejected")}). Gõ mã trực tiếp: ${ctvs.length - viaQr.length}.`,
    ];
    const recent = viaQr.sort((a, b) => s.claimed.get(b.key) - s.claimed.get(a.key)).slice(0, 5);
    if (recent.length) lines.push("Gần nhất qua QR: " + recent.map((m) => `#${m.no} ${m.name}${m.status === "pending" ? " (chờ duyệt)" : ""}`).join(", "));
    return lines.join("\n");
  }

  // đội trưởng: đội mình · admin: mọi đội
  async function cmdTKQR(ctx) {
    if (!invites) return ctx.reply("Chưa bật link mời / mã QR.");
    const teams = ctx.member.role === "admin" ? db().teams : [myTeam(ctx)];
    if (!teams.length) return ctx.reply("Chưa có đội nào.");
    return ctx.reply("📈 Thống kê link mời / QR\n" + teams.map(qrStatsText).join("\n\n"));
  }

  // ---------- đội trưởng / admin nói chuyện trực tiếp với CTV qua bot ----------
  // Zalo chỉ có chat 1-1 với bot, nên bot đứng giữa chuyển tin hai chiều.
  // Phiên VAO lưu trong db.relays (khởi động lại vẫn còn), tự kết thúc khi im lặng quá relayIdleMs.
  // relays: chỉ mục khoá người (cả 2 phía) -> chính object trong db.relays, nên sửa lastAt là được lưu theo.
  const relays = new Map();
  function loadRelays() {
    relays.clear();
    db().relays = (db().relays || []).filter((r) => store.member(r.staffKey) && store.member(r.targetKey));
    for (const r of db().relays) {
      relays.set(r.staffKey, r);
      relays.set(r.targetKey, r);
    }
  }
  loadRelays();
  const RELAY_PREFIX = "/"; // trong phiên, gõ "/BKDOI" để dùng lệnh thay vì gửi cho người kia
  const who = (m) => `${ROLE_LABEL[m.role]} ${m.name}`;

  // ---------- tìm người theo số, tên hoặc SĐT (LS, NHAN, VAO) ----------
  const digitsOf = (v) => String(v || "").replace(/\D/g, "").replace(/^84/, "0");
  const words = (v) => ` ${String(v || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim()} `;
  // LS: đội trưởng xem CTV đội mình (mọi trạng thái), admin xem mọi người
  const lsScope = (me) => db().members.filter((m) => m.key !== me.key && (me.role === "admin" || (m.role === "ctv" && m.teamId === me.teamId)));
  // NHAN / VAO: người đang hoạt động; đội trưởng: CTV đội mình · admin: CTV hoặc đội trưởng
  const chatScope = (me) =>
    db().members.filter((m) => m.key !== me.key && m.status === "active" && (me.role === "admin" ? m.role === "ctv" || m.role === "leader" : m.role === "ctv" && m.teamId === me.teamId));

  // "3" / "#3" -> số; >= 9 chữ số -> SĐT; còn lại so tên theo từ, không phân biệt dấu ("bich" khớp "Võ Thị Bích")
  function findPeople(pool, parts) {
    const q = parts.join(" ").trim();
    if (!q) return [];
    if (/^#?\d{1,6}$/.test(q)) return pool.filter((m) => m.no === Number(q.replace("#", "")));
    if (/^[\d\s.+()-]+$/.test(q)) {
      const d = digitsOf(q);
      return d.length >= 9 ? pool.filter((m) => digitsOf(m.phone) === d) : [];
    }
    const nq = normalize(q).replace(/\s+/g, " ");
    if (nq.length < 2) return [];
    const loose = pool.filter((m) => ` ${normalize(m.name).replace(/\s+/g, " ")} `.includes(` ${nq} `));
    if (loose.length < 2) return loose;
    const full = loose.filter((m) => normalize(m.name).replace(/\s+/g, " ") === nq);
    if (full.length) return full;
    // gõ đúng dấu thì ưu tiên ("Ân" không lẫn với "An")
    const strict = loose.filter((m) => words(m.name).includes(words(q)));
    return strict.length ? strict : loose;
  }
  // NHAN <người> <nội dung>: thử phần đầu dài nhất (tối đa 4 từ) khớp được người, phần còn lại là nội dung
  function splitTarget(pool, args) {
    if (/^#?\d+$/.test(args[0])) return { people: findPeople(pool, [args[0]]), rest: args.slice(1).join(" "), byNo: true };
    for (let k = Math.min(4, args.length - 1); k >= 1; k--) {
      const people = findPeople(pool, args.slice(0, k));
      if (people.length) return { people, rest: args.slice(k).join(" ") };
    }
    return null;
  }
  // 1 người thì trả về; không thấy / trùng thì trả câu báo
  function pickOne(ctx, people, query, cmd) {
    if (people.length === 1) return { m: people[0] };
    if (!people.length) return { msg: notFoundMsg(ctx) };
    const list = people.slice(0, 8).map((m) => `#${m.no} ${m.name}${m.phone ? " – " + m.phone : ""}`).join("\n");
    return { msg: `Có ${people.length} người khớp "${query}":\n${list}\nGõ lại bằng số, ví dụ: ${cmd} ${people[0].no}` };
  }
  const notFoundMsg = (ctx) =>
    ctx.member.role === "admin" ? "Không tìm thấy người này (theo số, tên hoặc SĐT)." : "Không tìm thấy CTV này trong đội của anh/chị. Gõ DS để xem số và tên CTV.";

  async function cmdNHAN(ctx, args) {
    const t = splitTarget(chatScope(ctx.member), args);
    if (!t || !t.rest) return ctx.reply("Cú pháp: NHAN <số, tên hoặc SĐT CTV> <nội dung>");
    const { m, msg } = pickOne(ctx, t.people, t.byNo ? args[0] : args.slice(0, args.length - t.rest.split(" ").length).join(" "), "NHAN");
    if (!m) return ctx.reply(msg);
    const body = t.rest.trim();
    await sendTo(m, `💬 ${who(ctx.member)}: ${body}`);
    staffNote(m.key, `(${who(ctx.member)} nhắn) ${body}`);
    store.save();
    return ctx.reply(`Đã gửi cho ${label(m)}. Muốn trò chuyện qua lại: VAO ${m.no}`);
  }

  async function cmdVAO(ctx, args) {
    if (ctx.isGroup) return ctx.reply(PRIVATE_NOTE);
    const { m, msg } = pickOne(ctx, findPeople(chatScope(ctx.member), args), args.join(" "), "VAO");
    if (!m) return ctx.reply(msg);
    const mine = relays.get(ctx.key);
    if (mine) {
      if (mine.targetKey === m.key) return ctx.reply(`Anh/chị đang trò chuyện với ${label(m)} rồi. Gõ RA để kết thúc.`);
      return ctx.reply(`Anh/chị đang trò chuyện với ${label(store.member(mine.targetKey === ctx.key ? mine.staffKey : mine.targetKey))}. Gõ RA trước rồi VAO người khác.`);
    }
    const busy = relays.get(m.key);
    if (busy) return ctx.reply(`${label(m)} đang trò chuyện với ${who(store.member(busy.staffKey === m.key ? busy.targetKey : busy.staffKey))}. Thử lại sau nhé.`);
    // đang chờ trả lời CÓ/KHÔNG cho đề xuất của AI thì chữ "có" dễ bị chuyển nhầm
    const pv = pending.get(m.key);
    if (pv && pv.expiresAt >= now()) return ctx.reply(`${label(m)} đang xác nhận một thao tác với trợ lý (tối đa 10 phút). Anh/chị thử lại sau ít phút, hoặc dùng NHAN ${m.no} <nội dung>.`);
    pending.delete(m.key);
    pending.delete(ctx.key); // đề xuất cũ của chính người vào cuộc: bỏ, tránh "có" sau khi RA chạy nhầm
    const r = { staffKey: ctx.key, targetKey: m.key, lastAt: now() };
    relays.set(ctx.key, r);
    relays.set(m.key, r);
    (db().relays ||= []).push(r);
    store.save();
    await sendTo(m, `👋 ${who(ctx.member)} đang trò chuyện trực tiếp với anh/chị. Tin anh/chị nhắn lúc này sẽ gửi thẳng cho ${ctx.member.role === "admin" ? "admin" : "đội trưởng"}, trợ lý AI tạm dừng.`);
    return ctx.reply(
      `Đã vào cuộc trò chuyện với ${label(m)}. Tin anh/chị nhắn từ giờ gửi thẳng cho ${m.name}, trợ lý AI tạm dừng với người này.\n` +
        `Gõ RA để kết thúc (im lặng ${Math.round(relayIdleMs / 60000)} phút thì tự kết thúc). Cần dùng lệnh thì thêm dấu / phía trước, ví dụ /BKDOI`
    );
  }

  async function endRelay(r, reason) {
    relays.delete(r.staffKey);
    relays.delete(r.targetKey);
    db().relays = (db().relays || []).filter((x) => x !== r);
    store.save();
    const staff = store.member(r.staffKey);
    const target = store.member(r.targetKey);
    await sendTo(target, `${reason === "idle" ? "⌛ Cuộc trò chuyện trực tiếp đã tự kết thúc." : `${staff ? who(staff) : "Người quản lý"} đã kết thúc cuộc trò chuyện trực tiếp.`} Trợ lý AI tiếp tục hỗ trợ anh/chị.`);
    if (reason === "idle") await sendTo(staff, `⌛ Cuộc trò chuyện với ${label(target)} đã tự kết thúc vì im lặng quá ${Math.round(relayIdleMs / 60000)} phút.`);
  }

  async function cmdRA(ctx) {
    const r = relays.get(ctx.key);
    if (!r || r.staffKey !== ctx.key) return ctx.reply("Anh/chị không ở trong cuộc trò chuyện trực tiếp nào.");
    const target = store.member(r.targetKey);
    await endRelay(r, "ra");
    return ctx.reply(`Đã kết thúc trò chuyện với ${label(target)}. Trợ lý AI tiếp tục trả lời người này.`);
  }

  // chuyển một tin trong phiên; trả về true nếu đã chuyển
  async function relayTurn(ctx, r, text) {
    r.lastAt = now();
    const fromStaff = r.staffKey === ctx.key;
    const other = store.member(fromStaff ? r.targetKey : r.staffKey);
    if (!other) {
      await endRelay(r, "ra");
      return false;
    }
    await sendTo(other, fromStaff ? `💬 ${who(ctx.member)}: ${text}` : `💬 ${label(ctx.member)}: ${text}`);
    // để AI biết đã trao đổi gì khi tiếp tục trả lời sau phiên
    if (fromStaff) staffNote(r.targetKey, `(${who(ctx.member)} nói) ${text}`);
    else store.pushHistory(r.targetKey, "user", text);
    store.save();
    return true;
  }

  // gọi định kỳ và lúc khởi động: kết thúc phiên im lặng quá lâu (kể cả quá hạn trong lúc máy chủ tắt), báo cho hai bên
  async function expireRelays() {
    const done = new Set();
    for (const r of relays.values()) {
      if (done.has(r) || now() - r.lastAt < relayIdleMs) continue;
      done.add(r);
      await endRelay(r, "idle");
    }
  }

  // ---------- lịch sử trò chuyện ----------
  const LS_LIMIT = 20;
  const LS_MAX_CHARS = 3500; // tin Zalo quá dài dễ bị cắt / lỗi
  const ICON = { in: "👤", out: "🤖", note: "🔔" };
  const short = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s).replace(/\s+/g, " ");

  // đội trưởng: CTV trong đội mình. Admin: bất kỳ ai (CTV, đội trưởng).
  async function cmdLS(ctx, args) {
    if (!chatlog) return ctx.reply("Chưa bật lưu lịch sử trò chuyện.");
    const { m, msg } = pickOne(ctx, findPeople(lsScope(ctx.member), args), args.join(" "), "LS");
    if (!m) return ctx.reply(msg);
    const list = chatlog.recent(m.key, LS_LIMIT);
    if (!list.length) return ctx.reply(`${label(m)} chưa nhắn gì cho trợ lý trong ${chatlog.retentionDays} ngày qua.`);
    const lines = list.map((e) => `${timeOf(e.t)} ${ICON[e.d] || ""}${e.g ? " (nhóm)" : ""} ${short(e.x, 200)}`);
    // quá dài thì bỏ bớt tin cũ
    while (lines.length > 1 && lines.join("\n").length > LS_MAX_CHARS) lines.shift();
    return ctx.reply(`Lịch sử ${label(m)} – ${lines.length} tin gần nhất (👤 CTV nhắn, 🤖 trợ lý trả lời, 🔔 thông báo):\n${lines.join("\n")}`);
  }

  // tóm tắt hôm nay cả đội nhắn gì với trợ lý. Đội trưởng: đội mình. Admin: LSDOI <mã đội>.
  async function cmdLSDOI(ctx, args) {
    if (!chatlog) return ctx.reply("Chưa bật lưu lịch sử trò chuyện.");
    const team = ctx.member.role === "admin" ? store.teamByCode(args[0] || "") : myTeam(ctx);
    if (!team) return ctx.reply("Cú pháp: LSDOI <mã đội>. Gõ DSDOI để xem mã đội.");
    const ctvs = db().members.filter((m) => m.teamId === team.id && m.role === "ctv");
    const byKey = new Map(ctvs.map((m) => [m.key, m]));
    const entries = chatlog.ofDay([...byKey.keys()]);
    const asked = entries.filter((e) => e.d === "in");
    if (!asked.length) return ctx.reply(`Hôm nay chưa CTV nào của "${team.name}" nhắn cho trợ lý.`);
    const count = new Map();
    for (const e of asked) count.set(e.k, (count.get(e.k) || 0) + 1);
    // bản ghi gửi AI tóm tắt: tên CTV + tin nhắn + trả lời (cắt ngắn), mới nhất giữ lại nếu quá dài
    let transcript = entries.map((e) => `[${timeOf(e.t)}] ${e.d === "in" ? byKey.get(e.k).name : (e.d === "out" ? "→ trợ lý trả lời " : "→ thông báo cho ") + byKey.get(e.k).name}: ${short(e.x, 300)}`).join("\n");
    if (transcript.length > 30000) transcript = transcript.slice(-30000);
    let summary = "";
    try {
      summary = (await ai.summarize?.({ teamName: team.name, transcript })) || "";
    } catch (e) {
      logger.error("[core] tóm tắt lỗi:", e.message);
    }
    if (!summary) {
      // không có AI: liệt kê vài câu hỏi gần nhất
      summary = "Câu hỏi gần nhất:\n" + asked.slice(-8).map((e) => `- ${byKey.get(e.k).name}: ${short(e.x, 120)}`).join("\n");
    }
    const who = [...count].map(([k, n]) => `#${byKey.get(k).no} ${byKey.get(k).name} (${n})`).join(", ");
    return ctx.reply(
      `📋 Hôm nay "${team.name}": ${count.size} CTV nhắn ${asked.length} tin cho trợ lý.\n${summary.trim()}\n\nNgười nhắn: ${who}\nXem chi tiết: LS <số CTV>`
    );
  }

  // ---------- chuyển câu hỏi lên trên ----------
  async function escalate(ctx, { text, summary, reason }) {
    const m = ctx.member;
    const toRole = m.role === "ctv" ? "leader" : "admin";
    const q = {
      id: `Q${store.next("question")}`,
      fromKey: m.key,
      teamId: m.teamId,
      toRole,
      text,
      summary: summary || text,
      reason: reason || "",
      status: "open",
      createdAt: new Date().toISOString(),
      reminded: false,
    };
    db().questions.push(q);
    store.save();
    const who = m.role === "ctv" ? `CTV ${label(m)}` : `Đội trưởng ${label(m)} (${teamLabel(m.teamId)})`;
    const msg = `❓ [${q.id}] ${who} hỏi:\n${text}${reason ? `\n(Lý do AI chuyển: ${reason})` : ""}\nTrả lời: TL ${q.id} <nội dung> · Trò chuyện trực tiếp: VAO ${m.no}`;
    if (toRole === "leader") {
      const team = store.team(m.teamId);
      await sendTo(store.member(team?.leaderKey), msg);
    } else {
      await sendMany(activeAdmins(), msg);
    }
    return q;
  }

  async function askAI(ctx, text) {
    const m = ctx.member;
    const team = store.team(m.teamId);
    const leader = team ? store.member(team.leaderKey) : null;
    const faq = db().faq.filter((f) => f.teamId === m.teamId).slice(-30);
    const history = store.db.history[m.key] || [];
    let result;
    // trong nhóm không cho AI đặt chỗ (lộ SĐT khách, dễ nhầm người)
    const allowActions = !ctx.isGroup && ((m.role === "ctv" && !!m.level) || m.role === "leader");
    try {
      const cart = booking.cartContext(m, { inGroup: ctx.isGroup });
      result = await ai.answer({ member: m, team, leader, text, history, faq, cart, allowActions, roleLabel: ROLE_LABEL[m.role] });
    } catch (e) {
      logger.error("[core] AI lỗi:", e.message);
      result = { text: "", escalate: { reason: "AI đang gặp lỗi kỹ thuật", summary: text } };
    }
    store.pushHistory(m.key, "user", text);
    let reply = (result.text || "").trim();
    if (result.action && allowActions && !result.escalate) {
      // AI chỉ đề xuất: kiểm tra trước, hỏi xác nhận; lệnh thật chạy khi người dùng trả lời CÓ
      const pv = booking.preview(m, result.action);
      if (pv.ok) {
        pending.set(m.key, { action: result.action, expiresAt: now() + PENDING_MS });
        reply = `Dạ em xác nhận lại với anh/chị nhé:\n${pv.text}\nAnh/chị trả lời CÓ để em làm ngay, hoặc KHÔNG nếu muốn đổi ạ.`;
      } else {
        reply = pv.text;
      }
    }
    if (result.escalate) {
      const q = await escalate(ctx, { text, summary: result.escalate.summary, reason: result.escalate.reason });
      const target = m.role === "ctv" ? `đội trưởng ${leader?.name || ""}`.trim() : "admin";
      reply = `${reply ? reply + "\n\n" : ""}Dạ câu này em xin phép chuyển cho ${target} (mã ${q.id}) để trả lời chính xác cho ${xung(m)}, có phản hồi em báo ngay nhé.`;
    }
    if (!reply) reply = "Dạ câu này em chưa có thông tin chính xác ạ. Anh/chị nhắn GAP <câu hỏi> để em chuyển đội trưởng giúp nhé.";
    store.pushHistory(m.key, "assistant", reply);
    store.save();
    return ctx.reply(reply);
  }

  // ---------- điểm vào ----------
  // Mỗi lệnh có điều kiện tham số: câu tự nhiên trùng chữ đầu (vd "tôi muốn…", "cho anh hỏi…", "mới có…")
  // không khớp điều kiện thì chuyển cho AI thay vì chạy nhầm lệnh.
  const none = (a) => a.length === 0;
  const hasText = (a) => a.length > 0;
  const memberNo = (a) => a.length === 1 && /^#?\d+$/.test(a[0]);
  const tlArgs = (a) => a.length >= 2 && /^Q\d+$/i.test(a[0]);
  const COMMANDS = {
    admin: {
      MOI: [none, (c) => cmdMOI(c)],
      DSDOI: [none, (c) => cmdDSDOI(c)],
      TBALL: [hasText, (c, a, t) => cmdTBALL(c, t, false)],
      TBDT: [hasText, (c, a, t) => cmdTBALL(c, t, true)],
      CH: [none, (c) => cmdCH(c)],
      TL: [tlArgs, (c, a, t) => cmdTL(c, a, t)],
      CHUYEN: [(a) => a.length === 2 && /^#?\d+$/.test(a[0]), (c, a) => cmdCHUYEN(c, a)],
      LS: [(a) => a.length > 0 && a.length <= 5, (c, a) => cmdLS(c, a)],
      LSDOI: [(a) => a.length === 1, (c, a) => cmdLSDOI(c, a)],
      TKQR: [none, (c) => cmdTKQR(c)],
      DONGBO: [none, (c) => cmdDONGBO(c)],
      DUYET: [(a) => a.length > 0 && a.length <= 5, (c, a) => cmdAdminDuyet(c, a)],
      NHAN: [(a, c) => a.length >= 2 && (/^#?\d+$/.test(a[0]) || !!splitTarget(chatScope(c.member), a)), (c, a) => cmdNHAN(c, a)],
      VAO: [(a, c) => memberNo(a) || (a.length > 0 && a.length <= 5 && findPeople(chatScope(c.member), a).length > 0), (c, a) => cmdVAO(c, a)],
      RA: [none, (c) => cmdRA(c)],
    },
    leader: {
      DS: [none, (c) => cmdDS(c)],
      CHO: [none, (c) => cmdCHO(c)],
      DUYET: [memberNo, (c, a) => cmdDuyet(c, a, true)],
      TUCHOI: [memberNo, (c, a) => cmdDuyet(c, a, false)],
      ANH: [none, (c) => cmdANH(c)],
      DUYETANH: [(a) => a.length === 1 && /^A\d+$/i.test(a[0]), (c, a) => cmdReviewProof(c, a, true)],
      TUCHOIANH: [(a) => a.length >= 1 && /^A\d+$/i.test(a[0]), (c, a) => cmdReviewProof(c, a, false)],
      TB: [hasText, (c, a, t) => cmdTB(c, t)],
      CH: [none, (c) => cmdCH(c)],
      TL: [tlArgs, (c, a, t) => cmdTL(c, a, t)],
      MA: [none, (c) => cmdMA(c)],
      LS: [(a) => a.length > 0 && a.length <= 5, (c, a) => cmdLS(c, a)],
      LSDOI: [none, (c) => cmdLSDOI(c)],
      QR: [none, (c) => cmdQR(c)],
      TKQR: [none, (c) => cmdTKQR(c)],
      NHAN: [(a, c) => a.length >= 2 && (/^#?\d+$/.test(a[0]) || !!splitTarget(chatScope(c.member), a)), (c, a) => cmdNHAN(c, a)],
      VAO: [(a, c) => memberNo(a) || (a.length > 0 && a.length <= 5 && findPeople(chatScope(c.member), a).length > 0), (c, a) => cmdVAO(c, a)],
      RA: [none, (c) => cmdRA(c)],
    },
    ctv: {
      GAP: [hasText, (c, a, t) => cmdGAP(c, t)],
    },
  };
  const needLevelMsg = () =>
    `Dạ giữ chỗ và báo cọc dành cho CTV hạng Connector ạ. Anh/chị gõ BAI làm bài ${QUIZ_SIZE} câu ngắn, đúng từ ${PASS_SCORE} câu là lên hạng và giữ chỗ cho khách được ngay nhé.`;
  const PRIVATE_NOTE = "Lệnh này anh/chị nhắn riêng cho em nhé (trong nhóm em chỉ trả lời câu hỏi chung và GIO, CAN).";

  const GUEST_QUIET_MS = 6 * 3600 * 1000;
  const guestReplied = new Map(); // khoá người lạ -> lần cuối đã gửi lời chào
  function guestReply(ctx, text) {
    const last = guestReplied.get(ctx.key) || 0;
    if (now() - last < GUEST_QUIET_MS) return; // im lặng: có thể là bot tự động khác, trả lời là thành vòng lặp
    guestReplied.set(ctx.key, now());
    return ctx.reply(text);
  }

  async function cmdGAP(ctx, text) {
    const body = text.replace(/^\S+\s*/, "").trim();
    const q = await escalate(ctx, { text: body, reason: "CTV muốn hỏi trực tiếp đội trưởng" });
    return ctx.reply(`Dạ em đã chuyển lời anh/chị tới đội trưởng rồi ạ (mã ${q.id}). Có phản hồi em báo anh/chị ngay nhé.`);
  }

  // isGroup: tin đến từ nhóm Zalo — chỉ cho lệnh không có dữ liệu riêng (GIO, CAN) và câu hỏi cho AI
  // image: { data: Buffer, mime, width?, height? } khi người dùng gửi ảnh (text là chú thích kèm ảnh, có thể trống)
  async function handle({ channel, userId, displayName, text, reply: sendReply, isGroup = false, image = null }) {
    text = String(text || "").trim();
    if (!text && !image) return;
    const key = keyOf(channel, userId);
    // ghi cả tin đến lẫn mọi câu trả lời (lệnh, AI, xác nhận CÓ) vào nhật ký
    logChat(key, "in", image ? `[ảnh]${text ? " " + text : ""}` : text, isGroup);
    const reply = (t) => {
      // tin riêng: đổi "anh/chị" theo giới tính người nhận (đọc lại vì DK có thể vừa tạo người này); lệnh ghi có dấu
      t = isGroup ? forGroup(t) : personal(t, store.member(key));
      logChat(key, "out", t, isGroup);
      return sendReply(t);
    };
    const member = store.member(key);
    if (member && displayName && !member.name) member.name = displayName;
    if (member && !isGroup) await ensureGender(member);
    if (image) {
      if (isGroup) return; // ảnh trong nhóm: bỏ qua
      if (!member || member.status === "rejected") return guestReply({ key, reply }, HELP.guest);
      const rl = member.status === "active" ? relays.get(key) : null;
      if (rl) {
        // đang trò chuyện trực tiếp: chuyển ảnh cho người kia
        const other = store.member(rl.staffKey === key ? rl.targetKey : rl.staffKey);
        rl.lastAt = now();
        await sendImageTo(other, { ...image, filename: `anh.${/png/i.test(image.mime || "") ? "png" : "jpg"}` }, `💬 ${rl.staffKey === key ? who(member) : label(member)} gửi ảnh${text ? ": " + text : ""}`);
        return;
      }
      if (member.role !== "ctv" || member.status !== "active") return reply("Dạ em đã nhận ảnh, nhưng em chỉ dùng ảnh để xét hạng cho CTV ạ.");
      return cmdProof({ channel, userId: String(userId), displayName, key, member, reply, isGroup }, image, text);
    }
    const ctx = { channel, userId: String(userId), displayName, key, member, reply, isGroup };
    // đang trong phiên VAO (chỉ tin riêng, người đã vào đội): chuyển cho người kia; "/lệnh" thì chạy lệnh
    const relay = !isGroup && member?.status === "active" ? relays.get(key) : null;
    if (relay) {
      if (text.startsWith(RELAY_PREFIX)) text = text.slice(RELAY_PREFIX.length).trim();
      else if (!(relay.staffKey === key && normalize(text) === "RA") && (await relayTurn(ctx, relay, text))) return;
      if (!text) return;
    }
    const parts = text.split(/\s+/);
    let cmd = normalize(parts[0]);
    let args = parts.slice(1);
    const two = TWO_WORD[`${cmd} ${normalize(args[0] || "")}`];
    if (two) [cmd, args] = [two, args.slice(1)];
    // "TỪ CHỐI ẢNH A3 <lý do>" (3 chữ)
    if (cmd === "TUCHOI" && normalize(args[0] || "") === "ANH") [cmd, args] = ["TUCHOIANH", args.slice(1)];

    if (cmd === "HELP" || cmd === "?" || cmd === "HD") return ctx.reply(HELP[member?.status === "active" ? member.role : "guest"]);
    if (cmd === "ADMIN" && args.length === 1) return isGroup ? ctx.reply(PRIVATE_NOTE) : cmdAdmin(ctx, args);
    if (cmd === "XUNG" && member && !isGroup && args.length <= 2) {
      const v = normalize(args.join(""));
      const g = v === "ANH" ? "male" : v === "CHI" ? "female" : null;
      if (!g && !/^(ANHCHI|ANH\/CHI)$/.test(v)) return ctx.reply("Dạ anh/chị gõ XUNG ANH hoặc XUNG CHI để em xưng hô cho đúng nhé.");
      Object.assign(member, { gender: g, genderSource: "self", genderTried: true });
      store.save();
      return ctx.reply(`Dạ vâng, từ giờ em gọi là ${xung(member)} nhé.`);
    }

    if (!member || member.status === "rejected") {
      if (isGroup) return guestReply(ctx, "Anh/chị nhắn riêng cho em để đăng ký nhé.");
      if (cmd === "DK") return cmdDK(ctx, args, text);
      if (cmd === "DT") return cmdDT(ctx, args, text);
      return guestReply(ctx, HELP.guest); // gõ HD thì vẫn luôn trả lời
    }
    if (member.status === "pending") {
      if (!isGroup && member.role === "ctv" && quiz?.enabled()) return quizTurn(ctx, text);
      if (cmd === "DK" && !isGroup) return cmdDK(ctx, args, text);
      return ctx.reply("Dạ đăng ký của anh/chị đang chờ đội trưởng duyệt ạ, duyệt xong em báo ngay nhé.");
    }

    // CTV đã vào đội: BAI để làm bài lên Connector; đang làm dở thì A/B/C/D, DUNG là trả lời bài. Câu khác vẫn hỏi AI bình thường.
    if (!isGroup && member.role === "ctv" && member.status === "active") {
      const t = normalize(text).replace(/^(CAU|DAP AN|CHON)\s+/, "").replace(/[.!,?):\s]+$/g, "").trim();
      if (LEVEL_RE.test(t) || (LEVEL_ASK_RE.test(t) && t.split(/\s+/).length <= 12)) return ctx.reply(levels.progressText(member));
      if (QUIZ_GO_RE.test(t) && quiz) {
        const tier = levels.openAttempt(member)?.tier || levels.nextTier(member);
        if (!tier) return ctx.reply(`Dạ anh/chị đã qua hết các bài kiểm tra rồi ạ.\n${levels.progressText(member)}`);
        if (!quiz.enabled(tier)) return ctx.reply(`Dạ bộ câu hỏi bài ${TIER_NAME[tier]} chưa sẵn sàng ạ, em sẽ báo anh/chị khi có nhé.`);
        return quizTurn(ctx, "BAI", tier);
      }
      const open = quiz ? levels.openAttempt(member) : null;
      if (open && (/^[ABCD]$/.test(t) || QUIZ_PAUSE_RE.test(t))) return quizTurn(ctx, text, open.tier);
    }

    // trả lời cho thao tác AI vừa đề xuất (chỉ tin nhắn riêng). Tin khác thì bỏ đề xuất cũ, xử lý như thường.
    const p = isGroup ? null : pending.get(key);
    if (p) {
      pending.delete(key);
      const t = normalize(text).replace(/[.!,]+$/g, "").trim();
      if (p.expiresAt >= now()) {
        if (YES_RE.test(t)) {
          const bk = booking.route(member.role, p.action.cmd, p.action.args);
          if (!bk) return ctx.reply("Dạ thao tác này giờ không thực hiện được nữa ạ, anh/chị nhắn lại giúp em nhé.");
          store.pushHistory(key, "user", text);
          const replyAndLog = (r) => {
            store.pushHistory(key, "assistant", r);
            store.save();
            return reply(r);
          };
          return bk.fn({ ...ctx, reply: replyAndLog }, p.action.args, [p.action.cmd, ...p.action.args].join(" "));
        }
        if (NO_RE.test(t)) return ctx.reply("Dạ vâng, em chưa làm gì cả ạ. Anh/chị cần đổi gì cứ nhắn em nhé.");
      } else if (YES_RE.test(t) || NO_RE.test(t)) {
        return ctx.reply("Dạ đề xuất lúc nãy đã quá 10 phút nên em tạm huỷ để tránh nhầm ạ. Anh/chị nhắn lại giúp em nhé.");
      }
    }

    // tìm lệnh khớp: TOI -> giỏ hàng -> lệnh theo vai
    let run = null;
    let pub = false;
    if (cmd === "TOI" && none(args)) {
      run = () =>
        ctx.reply(
          `${member.name} (#${member.no}) – ${ROLE_LABEL[member.role]}${member.level ? " hạng " + LEVEL_LABEL[member.level] : member.role === "ctv" ? " chưa có hạng" : ""}${member.teamId ? " – " + teamLabel(member.teamId) : ""}` +
            (member.role === "ctv" && !member.level && quiz?.enabled() ? `\nGõ BAI để làm bài ${QUIZ_SIZE} câu lên hạng Connector nhé.` : "")
        );
    } else {
      const bk = booking.route(member.role, cmd, args);
      if (bk && member.role === "ctv" && !member.level && (cmd === "GIU" || cmd === "COC")) {
        run = () => ctx.reply(needLevelMsg());
      } else if (bk) {
        run = () => bk.fn(ctx, args, text);
        pub = !bk.priv;
      } else {
        const c = COMMANDS[member.role]?.[cmd];
        if (c && c[0](args, ctx)) run = () => c[1](ctx, args, text);
      }
    }
    if (run) {
      if (isGroup && !pub) return ctx.reply(PRIVATE_NOTE);
      return run();
    }

    if (member.role === "admin") return ctx.reply(HELP.admin);
    return askAI(ctx, text);
  }

  // Nhắc người phải trả lời khi câu hỏi treo quá lâu
  async function remindOpenQuestions(maxAgeMs = 2 * 3600 * 1000) {
    const now = Date.now();
    for (const q of db().questions) {
      if (q.status !== "open" || q.reminded || now - Date.parse(q.createdAt) < maxAgeMs) continue;
      q.reminded = true;
      const msg = `⏰ Câu hỏi [${q.id}] của ${label(store.member(q.fromKey))} đang chờ trả lời: ${q.summary}\nTrả lời: TL ${q.id} <nội dung>`;
      if (q.toRole === "leader") await sendTo(store.member(store.team(q.teamId)?.leaderKey), msg);
      else await sendMany(activeAdmins(), msg);
    }
    store.save();
  }

  // Dữ liệu thử (giả): 1 admin, 4 đội, 13 CTV (1 chờ duyệt), 36 căn, booking ở đủ trạng thái.
  // Giữ đúng yêu cầu ban đầu: CTV 1 thuộc đội 1; CTV 2, 3 thuộc đội 2.
  function seedDemo(channel = "sim") {
    store.reset();
    pending.clear();
    loadRelays();
    chatlog?.clear();
    invites?.clear();
    const iso =(h) => new Date(now() + h * 3600 * 1000).toISOString();
    const add = (userId, name, role, teamId = null, phone = "", status = "active") =>
      createMember({ channel, userId, name, role, teamId, phone, status });
    const admin = add("admin", "Phòng Kinh doanh", "admin");
    db().admins.push(admin.key);
    const TEAMS = [
      ["T1", "D1-111", "Đội Quận 7", "dt1", "Trần Thị Lan", [["ctv1", "Nguyễn Văn An"], ["ctv4", "Võ Thị Bích"], ["ctv5", "Đặng Quốc Cường"]]],
      ["T2", "D2-222", "Đội Thủ Đức", "dt2", "Lê Văn Hùng", [["ctv2", "Phạm Thu Dung"], ["ctv3", "Hoàng Minh Đức"], ["ctv6", "Bùi Thị Hoa"], ["ctv7", "Trương Văn Khoa", "pending"]]],
      ["T3", "D3-333", "Đội Bình Thạnh", "dt3", "Phạm Minh Tuấn", [["ctv8", "Lý Thị Mai"], ["ctv9", "Ngô Văn Nam"], ["ctv10", "Đinh Thị Oanh"]]],
      ["T4", "D4-444", "Đội Gò Vấp", "dt4", "Nguyễn Thu Hà", [["ctv11", "Phan Văn Phúc"], ["ctv12", "Tạ Thị Quyên"], ["ctv13", "Châu Văn Sơn"]]],
    ];
    for (const [id, code, name, lid, lname, ctvs] of TEAMS) {
      const leader = add(lid, lname, "leader", id, "090800000" + lid.slice(2));
      db().teams.push({ id, code, name, leaderKey: leader.key, createdAt: iso(-24 * 30) });
      for (const [uid, cname, st] of ctvs) {
        const m = add(uid, cname, "ctv", id, "09010000" + uid.slice(3).padStart(2, "0"), st || "active");
        if (m.status === "active") Object.assign(m, { level: "connector", basicPassedAt: iso(-24 * 30) });
      }
    }
    db().seq.team = TEAMS.length;

    let fromWeb = false;
    if (catalog) {
      try {
        booking.applyCatalog(catalog.read());
        fromWeb = db().units.some((u) => u.status === "available");
      } catch (e) {
        logger.error("[webapp] không đọc được, dùng giỏ hàng mẫu:", e.message);
      }
    }
    if (!fromWeb) seedCart(store);
    // giỏ hàng web app: booking mẫu đặt lên các căn còn trống theo thứ tự
    const freeCodes = db().units.filter((u) => u.status === "available").map((u) => u.code);
    // mỗi booking một căn khác nhau; giỏ hàng ít căn quá thì bớt booking mẫu
    const pick = (code, i) => (!fromWeb ? code : freeCodes[freeCodes.length >= 21 ? i * 3 : i]);
    let seq = 0;
    const mk = (sampleCode, uid, customerName, customerPhone, status, extra = {}) => {
      const unitCode = pick(sampleCode, seq++);
      if (!unitCode) return null;
      const m = store.member(`${channel}:${uid}`);
      const u = store.unit(unitCode);
      const p = db().projects.find((x) => x.id === u.projectId) || {};
      const b = {
        id: `BK${store.next("booking")}`, unitCode: u.code, ctvKey: m.key, teamId: m.teamId, customerName, customerPhone,
        price: u.price, rate: p.commissionRate ?? 1.5, deposit: p.deposit ?? 100_000_000, status, holdExpiresAt: iso(20), depositReported: false, warned: false,
        createdAt: iso(-4), updatedAt: iso(-4), ...extra,
      };
      db().bookings.push(b);
      booking.syncUnit(u.code);
      return b;
    };
    mk("A03", "ctv1", "Trần Văn Tâm", "0912000001", "holding");
    mk("B05", "ctv2", "Lê Thị Hạnh", "0912000002", "holding", { holdExpiresAt: iso(1.5) });
    mk("B08", "ctv3", "Ngô Quang Vinh", "0912000003", "deposited", { depositedAt: iso(-48) });
    mk("C07", "ctv6", "Đỗ Thị Thu", "0912000004", "holding", { depositReported: true });
    const sold1 = mk("C02", "ctv8", "Vũ Minh Khang", "0912000005", "sold", { soldAt: iso(-24 * 5) });
    const sold2 = mk("A10", "ctv11", "Mai Anh Tuấn", "0912000006", "sold", { soldAt: iso(-24 * 20) });
    mk("C11", "ctv12", "Hồ Văn Lực", "0912000007", "cancelled");
    for (const [b, st] of [[sold1, "pending"], [sold2, "paid"]].filter(([b]) => b)) {
      db().commissions.push({
        bookingId: b.id, ctvKey: b.ctvKey, amount: Math.round((b.price * b.rate) / 100), rate: b.rate, status: st,
        paidAt: st === "paid" ? iso(-24 * 3) : null, createdAt: b.soldAt,
      });
    }
    store.save();
  }

  // Tin từ điện thoại giữ tài khoản. senders: tên người gửi được chấp nhận (vd ["Vietcombank","TCB"]), rỗng = nhận hết.
  async function bankMessage({ text, from = "" }, { senders = [] } = {}) {
    if (senders.length && !senders.some((s) => normalize(from).includes(normalize(s)))) return { ok: false, reason: "người gửi không nằm trong danh sách ngân hàng" };
    if (isCardMessage(text)) return { ok: false, reason: "tin thẻ tín dụng, không phải tài khoản nhận cọc" };
    const parsed = parseBankMessage(text);
    if (!parsed) return { ok: false, reason: "không phải tin tiền vào" };
    const tx = await booking.onBankMessage(parsed, { from });
    return { ok: true, tx };
  }

  return { handle, remindOpenQuestions, expireHolds: booking.expireHolds, expireRelays, syncCatalog, monthlyEliteCheck, seedDemo, bankMessage, adapters };
}
