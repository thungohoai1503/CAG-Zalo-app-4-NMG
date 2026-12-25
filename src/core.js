import fs from "node:fs";
// LÕI: AI -> {người hỗ trợ} -> {NMG}. Không phụ thuộc kênh (giả lập, Zalo cá nhân, Zalo OA sau này).
//
// Kênh gọi core.handle({ channel, userId, displayName, text, reply }) cho mỗi tin nhắn đến.
// Core gửi tin cho người khác qua adapters[channel].sendUser(userId, text).

import crypto from "node:crypto";
import path from "node:path";
import { createLevels, LEVEL_NAME, TIER_NAME, KIND_NAME, LEVEL_LIMIT } from "./levels.js";
import { createNmg, namePhone } from "./nmg.js";
import { stripRich } from "./rich.js";
import { createBooking, seedCart, UNIT_STATUS, BK_STATUS, xung, adaptPronoun, selfGender, selfIntro } from "./booking.js";
import { parseBankMessage, isCardMessage } from "./bank.js";
import { timeOf } from "./chatlog.js";
import { VISIT_RE, qrPng } from "./invite.js";
import { qrFunnel, pct } from "./qr-funnel.js";

export const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase();

// quyền lợi gửi NMG ngay sau khi lên hạng (theo lộ trình NMG trên Tablen; sửa thì sửa cả knowledge/hang-ctv.md).
// Kiểu trình bày: mỗi quyền lợi một biểu tượng, từ khoá đậm, con số tô màu ([[…]] là kiểu chữ, xem src/rich.js).
const BENEFITS = {
  connector: [
    "[[b,big,green]]🥉 Ny’ah Connector – Kết nối cơ hội[[/]]",
    "[[i]]Tham gia ngay, biến mỗi kết nối thành cơ hội thu nhập.[[/]]",
    "💰 Phí NMG khởi điểm [[b,green]]2,5%[[/]] khi giao dịch thành công.",
    "🎁 Thưởng [[b,green]]500.000đ[[/]] khi dự kick-off và đăng tin check-in Villa Ny’ah trên trang cá nhân.",
    "📂 Được cung cấp [[b]]thông tin, tài liệu và công cụ[[/]] giới thiệu dự án.",
    "🎓 Tham gia [[b]]huấn luyện[[/]] kiến thức sản phẩm và kỹ năng kết nối khách hàng.",
    "🚀 Kết nối cơ hội và [[b]]nâng hạng Partner[[/]].",
  ].join("\n"),
  partner: [
    "[[b,big,orange]]🥈 Ny’ah Partner – Bứt phá thu nhập[[/]]",
    "[[i]]Lực lượng nòng cốt của Villa Ny’ah, chỉ 65 người.[[/]]",
    "💰 Phí NMG [[b,orange]]2,5%[[/]] khi giao dịch thành công.",
    "🔑 Được giao [[b]]độc quyền 1 căn[[/]] Villa Ny’ah: nhận thêm [[b,orange]]0,5%[[/]] khi căn bán được, kể cả khi NMG khác bán.",
    "🏆 Tự bán căn độc quyền của mình: tổng phí [[b,orange]]3%[[/]].",
    "🎓 Được [[b]]đào tạo thực chiến[[/]] và hỗ trợ xuyên suốt quá trình chốt giao dịch.",
    "🚀 Mở ra cơ hội thăng hạng [[b]]Ny’ah Elite[[/]] - Đặc quyền vị thế",
  ].join("\n"),
  elite: [
    "[[b,big,red]]🥇 Ny’ah Elite – Khẳng định vị thế[[/]]",
    "[[i]]24 chiến tướng tinh nhuệ của Villa Ny’ah.[[/]]",
    "💰 Phí NMG nâng lên [[b,red]]3,5%[[/]] cho mọi căn.",
    "👑 Được giao thêm [[b]]1 căn độc quyền Villa Sông[[/]].",
    "🔑 Nhận thêm [[b,red]]0,5%[[/]] khi NMG khác bán được căn độc quyền của mình; tự bán căn đó thì tổng phí vẫn là [[b,red]]3,5%[[/]].",
    "📲 Được giao [[b]]data khách hàng quảng cáo[[/]] của Villa Ny’ah để chăm sóc.",
  ].join("\n"),
};
// Câu AI trả lời về quyền lợi: thay dấu [QUYEN_LOI connector] bằng đúng tin quyền lợi có màu, in đậm như lúc lên hạng,
// đứng thành tin riêng. AI lỡ chép khối chữ trơn trong tài liệu thì cũng thay.
export function fillBenefits(text) {
  const block = (lv) => `\n\n${BENEFITS[lv]}\n\n`;
  const t = String(text || "").replace(/\[\s*QUYEN_LOI[\s:_]+(connector|partner|elite)\s*\]/gi, (_, lv) => block(lv.toLowerCase()));
  const out = [];
  const lines = t.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^\W*Ny.ah (Connector|Partner|Elite) [–-] (?:Kết nối cơ hội|Bứt phá thu nhập|Khẳng định vị thế)\W*$/);
    let end = i + 1;
    let bullets = 0;
    if (h && !lines[i].includes("[[")) {
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j].trim();
        if (/^[-•] /.test(l)) { bullets++; end = j + 1; }
        else if (l && !/^Quyền lợi:$/.test(l) && bullets) break;
        else if (l && j > i + 3) break;
      }
    }
    if (bullets >= 3) { out.push(block(h[1].toLowerCase())); i = end - 1; }
    else out.push(lines[i]);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
// tin ngắn khơi gợi hạng tiếp theo, gửi sau tin quyền lợi (Elite là hạng cao nhất nên không có)
const NEXT_TIER = {
  connector: "[[b,orange]]⏭ Hạng tiếp theo: Ny’ah Partner[[/]]\nĐộc quyền 1 căn Villa Ny’ah, nhận thêm [[b,orange]]0,5%[[/]] khi căn bán được. Gõ NANG HANG để xem điều kiện.",
  partner: "[[b,red]]⏭ Hạng tiếp theo: Ny’ah Elite[[/]]\nPhí NMG [[b,red]]3,5%[[/]], thêm căn độc quyền Villa Sông và data khách quảng cáo. Gõ NANG HANG để xem điều kiện.",
};

// lệnh gõ hai chữ có dấu -> mã lệnh
const TWO_WORD = { "TU CHOI": "TUCHOI", "DONG BO": "DONGBO", "DUYET ANH": "DUYETANH", "LEN HANG": "LENHANG", "DOC QUYEN": "DOCQUYEN", "THU HOI": "THUHOI", "DA GOI": "DAGOI", "HO TRO": "HOTRO", "MO KHOA": "MOKHOA", "TRA THUONG": "TRATHUONG", "TRA PHI": "TRAPHI", "THU PHI": "THUPHI" };
const NEW_NAME = { BKNMG: "BKDOI", LSNMG: "LSDOI", DSHT: "DSDOI", TBHT: "TBDT" };
// lệnh nhiều chữ gõ tắt bằng chữ cái đầu: LB = LÀM BÀI. NMG: mã phải đứng một mình.
// Người hỗ trợ / admin không dùng lệnh tắt (duyệt ảnh, đồng bộ dễ nhầm), trừ TC <số NMG> = TỪ CHỐI (mời NMG rời đội).
const alone = (a) => a.length === 0;
const ABBR = {
  TC: { full: "TU CHOI", roles: ["leader"], ok: (a) => a.length === 1 && /^#?\d+$/.test(a[0]) },
  LB: { full: "LAM BAI", roles: ["ctv"], ok: alone },
  LT: { full: "LAM TIEP", roles: ["ctv"], ok: alone },
  LL: { full: "LAM LAI", roles: ["ctv"], ok: alone },
  NH: { full: "NANG HANG", roles: ["ctv"], ok: alone },
  XA: { full: "XUNG ANH", roles: ["ctv"], ok: alone },
  XC: { full: "XUNG CHI", roles: ["ctv"], ok: alone },
};
// đổi chữ đầu của tin thành lệnh đầy đủ nếu là lệnh tắt hợp lệ với người gửi
function expandAbbr(text, role) {
  const [first, ...rest] = String(text).trim().split(/\s+/);
  const a = ABBR[normalize(first || "")];
  return a && a.roles.includes(role) && a.ok(rest) ? [a.full, ...rest].join(" ") : text;
}
// tin bot gửi: viết lệnh có dấu cho dễ đọc. Chỉ đổi chữ in hoa đứng riêng (không đụng tên người, mã căn)
const ACCENT = [
  [/\bCTV\b/g, "NMG"], [/\bLAM BAI\b/g, "LÀM BÀI"], [/\bLAM TIEP\b/g, "LÀM TIẾP"], [/\bLAM LAI\b/g, "LÀM LẠI"], [/\bXUNG CHI\b/g, "XƯNG CHỊ"], [/\bXUNG\b/g, "XƯNG"],
  [/\bDUYETANH\b/g, "DUYỆT ẢNH"], [/\bTUCHOIANH\b/g, "TỪ CHỐI ẢNH"], [/\bNANG HANG\b/g, "NÂNG HẠNG"], [/\bTUCHOI\b/g, "TỪ CHỐI"], [/\bDONGBO\b/g, "ĐỒNG BỘ"], [/\bGIO\b/g, "GIỎ"], [/\bCAN\b/g, "CĂN"], [/\bGIU\b/g, "GIỮ"],
  [/\bCOC\b/g, "CỌC"], [/\bHUY\b/g, "HUỶ"], [/\bBAI\b/g, "BÀI"], [/\bDUNG\b/g, "DỪNG"], [/\bGAP\b/g, "GẶP"],
  [/\bTOI\b/g, "TÔI"], [/\bNHAN\b/g, "NHẮN"], [/\bVAO\b/g, "VÀO"], [/\bMA\b/g, "MÃ"], [/\bCHO\b/g, "CHỜ"],
  [/\bDUYET\b/g, "DUYỆT"], [/\bDK\b/g, "ĐK"], [/\bDT\b/g, "ĐT"], [/\bMOI\b/g, "MỜI"], [/\bCHUYEN\b/g, "CHUYỂN"],
];
export const accentCommands = (t) => (typeof t === "string" ? ACCENT.reduce((s, [re, v]) => s.replace(re, v), t) : t);

// Tách một câu trả lời dài thành nhiều tin ngắn như người nhắn Zalo: cắt ở dòng trống giữa các đoạn.
// Danh sách (các dòng liền nhau) giữ chung một tin; đoạn quá ngắn gộp với đoạn sau; tối đa maxParts tin.
export function splitMessage(text, maxParts = 4) {
  const parts = String(text || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return parts.length ? parts : [String(text || "")];
  const out = [];
  for (const p of parts) {
    const prev = out.at(-1);
    // đoạn rất ngắn (vd "Dạ vâng ạ.") hoặc dòng tiêu đề kết thúc bằng ":" thì gộp với đoạn kế
    if (prev !== undefined && (prev.length < 25 || /:$/.test(prev))) out[out.length - 1] = `${prev}\n${p}`;
    else out.push(p);
  }
  while (out.length > maxParts) out.splice(maxParts - 1, 2, `${out[maxParts - 1]}\n\n${out[maxParts]}`);
  return out;
}

// AI lỡ viết một đoạn dài hơn 50 chữ: tách làm 2 đoạn ở chỗ hết câu gần giữa nhất, không cắt giữa câu.
// Có danh sách thì chỉ tách lời dặn nằm sau danh sách. Đã có sẵn nhiều đoạn hay chỉ một câu thì giữ nguyên.
export const MAX_WORDS = 50;
const words = (t) => t.split(/\s+/).filter((w) => w && w !== "•").length;
export function splitLong(text) {
  const t = String(text || "").trim();
  if (/\n\s*\n/.test(t) || words(t) <= MAX_WORDS) return t;
  if (t.includes("\n")) {
    const lines = t.split("\n");
    const end = lines.findLastIndex((l) => /^\s*•/.test(l)) + 1;
    return end > 0 && end < lines.length ? `${lines.slice(0, end).join("\n")}\n\n${lines.slice(end).join("\n")}` : t;
  }
  let best = null;
  for (const m of t.matchAll(/(?<!\b(?:TP|Q|P|ThS|KTS|Mr|Ms))[.!?]\s+(?=\p{Lu})/gu)) {
    const cut = m.index + 1;
    const longer = Math.max(words(t.slice(0, cut)), words(t.slice(cut)));
    if (!best || longer < best.longer) best = { cut, longer };
  }
  return best ? `${t.slice(0, best.cut)}\n\n${t.slice(best.cut).trim()}` : t;
}

const ROLE_LABEL = { admin: "Admin", leader: "Người hỗ trợ", ctv: "NMG" };
const LEVEL_LABEL = { connector: "Connector", partner: "Partner", elite: "Elite" };
// tin trả lời bài kiểm tra (đã bỏ dấu, viết hoa)
const QUIZ_START_RE = /^(LB|LT|LL|BAI|LAM BAI|LAM LAI|BAT DAU|TIEP|LAM TIEP)$/; // LB/LT/LL = gõ tắt LÀM BÀI / LÀM TIẾP / LÀM LẠI
const QUIZ_PAUSE_RE = /^(DUNG|TAM DUNG|DUNG LAI)$/;
// NMG đã vào đội gõ để bắt đầu / làm tiếp bài kiểm tra kế tiếp (không có "TIEP" đứng một mình vì hay gặp trong câu chat)
const QUIZ_GO_RE = /^(LB|LT|LL|BAI|LAM BAI|LAM LAI|LAM TIEP|BAT DAU LAM BAI|BAI CO BAN|BAI CAO CAP|BAI CHUYEN SAU|LAM BAI CAO CAP|LAM BAI CHUYEN SAU)$/;
// hỏi về hạng: trả tiến độ lên hạng kế tiếp
const LEVEL_RE = /^(NANG HANG|NANG CAP|LEN HANG|HANG|HANG CUA TOI|XEM HANG|LEN CONNECTOR|LEN PARTNER|LEN ELITE)$/;
const LEVEL_ASK_RE = /\b(NANG HANG|LEN HANG|THANG HANG|LEN (CONNECTOR|PARTNER|ELITE))\b/;
const PHONE_RE = /(?:\+?84|0)\d{8,10}/;
const PENDING_MS = 10 * 60 * 1000;
// trả lời xác nhận / từ chối (đã bỏ dấu, viết hoa). Không dùng "đúng" vì bỏ dấu trùng "dừng".
const YES_RE = /^(CO|CO A|CO EM|OK|OKE|OKAY|DONG Y|XAC NHAN|U|UH|YES|Y|CHOT|LAM DI)$/;
const NO_RE = /^(KHONG|KHONG A|KO|K|NO|THOI|BO|BO QUA|HUY|DUNG LAI)$/;
// đang hỏi xác nhận huỷ booking thì "huỷ" nghĩa là đồng ý huỷ (không phải bỏ qua đề xuất như NO_RE)
const YES_CANCEL_RE = /^(CO )?HUY( DI| LUON| NHE| A| EM| GIUP ANH| GIUP CHI| BOOKING)*$/;
// câu hỏi xác nhận nói rõ CÓ / KHÔNG dẫn tới việc gì
const CONFIRM_ASK = {
  HUY: "Trả lời CÓ để huỷ booking, KHÔNG để giữ lại ạ.",
  DUYETANH: "Trả lời CÓ để duyệt ảnh, KHÔNG để bỏ qua ạ.",
  TUCHOIANH: "Trả lời CÓ để từ chối ảnh, KHÔNG để bỏ qua ạ.",
};

const HELP = {
  guest: [
    // dòng trống = tách thành tin riêng (splitMessage)
    "Dạ em chào anh/chị 😊 Em là trợ lý hỗ trợ NMG bất động sản ạ.",
    "",
    "Anh/chị đăng ký giúp em theo mẫu này nhé:",
    "DK <mã người hỗ trợ> <họ tên> <số điện thoại>",
    "Ví dụ: DK D2-482 Nguyễn Văn An 0901234567",
    "",
    "Chưa có mã thì anh/chị xin người hỗ trợ của mình ạ.",
    "",
    "Còn anh/chị là người hỗ trợ thì nhắn: HT <mã mời>",
  ].join("\n"),
  ctv: [
    "Anh/chị cứ nhắn em như nói chuyện bình thường ạ, ví dụ \"căn A05 giá bao nhiêu\". Hoặc gõ nhanh các lệnh dưới đây.",
    "",
    "🏠 Giỏ hàng, giữ chỗ",
    "• GIO: xem giỏ hàng · CAN <mã căn>: xem một căn",
    "• GIU <mã căn> <tên khách> <SĐT khách>: giữ chỗ",
    "• COC <mã booking>: báo đã cọc · HUY <mã booking>: huỷ",
    "• BK: booking của mình · HH: hoa hồng",
    "",
    "⭐ Lên hạng",
    "• LAM BAI: làm bài kiểm tra · NANG HANG: xem còn thiếu gì",
    "• KH <tên khách> <SĐT>: ghi khách quan tâm · KH: xem khách đã ghi",
    "• Gửi ảnh kèm chữ: training, bài viết, kick-off, khách tham quan <tên> <SĐT>",
    "• ĐỘC QUYỀN: căn độc quyền của mình · ĐÃ GỌI <mã data>: đã gọi khách công ty giao",
    "",
    "💬 Khác",
    "• GAP <nội dung>: nhắn người hỗ trợ · TOI: thông tin của mình",
    "• XUNG ANH / XUNG CHI: chọn cách em gọi anh / chị",
  ].join("\n"),
  leader: [
    "Lệnh người hỗ trợ",
    "👥 NMG mình hỗ trợ",
    "• DS: danh sách NMG · CHO: ai chưa lên Connector",
    "• MA: mã của mình · QR: mã QR mời NMG · TKQR: thống kê quét QR",
    "• LÊN HẠNG: ai đủ điều kiện · LÊN HẠNG <số>: duyệt lên hạng",
    "• TUCHOI <số>: ngừng hỗ trợ NMG",
    "",
    "💬 Trò chuyện",
    "• NHAN <số hoặc tên NMG> <nội dung>: nhắn riêng · TB <nội dung>: báo tất cả NMG mình hỗ trợ",
    "• VAO <số hoặc tên NMG>: trò chuyện trực tiếp · RA: kết thúc",
    "• CH: câu hỏi đang chờ · TL <mã câu hỏi> <nội dung>: trả lời",
    "• LS <số hoặc tên NMG>: xem NMG đã nhắn gì · LSNMG: tóm tắt hôm nay",
    "",
    "📷 Ảnh và căn độc quyền",
    "• ẢNH: ảnh đang chờ duyệt · DUYỆT TẤT CẢ: duyệt hết",
    "• DUYETANH <mã> · TUCHOIANH <mã> <lý do>",
    "• ĐỘC QUYỀN: căn đang giao · ĐỘC QUYỀN <mã căn> <số NMG>: giao",
    "• THU HỒI <mã căn> <lý do>: thu lại căn",
    "",
    "🏠 Giỏ hàng",
    "• GIO, CAN, GIU, COC, HUY, BK, HH: dùng như NMG · BKNMG: booking của các NMG mình hỗ trợ",
    "Không nhớ lệnh thì anh/chị cứ nhắn tự do, em trả lời ạ.",
  ].join("\n"),
  admin: [
    "Lệnh admin:",
    "👥 Người hỗ trợ",
    "• MOI: tạo mã mời người hỗ trợ · DSHT: danh sách người hỗ trợ · TKQR: thống kê QR",
    "• CHUYEN <số NMG> <mã người hỗ trợ>: đổi người hỗ trợ",
    "• DUYET <số, tên hoặc SĐT>: cho lên Connector luôn, không cần làm bài",
    "",
    "💬 Trò chuyện",
    "• TBALL <nội dung>: báo tất cả · TBHT <nội dung>: báo những người hỗ trợ",
    "• NHAN <số> <nội dung>: nhắn riêng · VAO <số>: trò chuyện trực tiếp · RA: kết thúc",
    "• CH: câu hỏi đang chờ · TL <mã câu hỏi> <nội dung>: trả lời",
    "• LS <số>: lịch sử chat · LSNMG <mã người hỗ trợ>: tóm tắt hôm nay",
    "",
    "🏠 Giỏ hàng, booking",
    "• GIO · CAN <mã căn> · BKALL: booking đang giữ và đã cọc",
    "• XNCOC <mã booking>: đã nhận cọc · HUY <mã booking>: huỷ",
    "• BAN <mã booking>: chốt bán · TRAHH <mã booking>: đã chi hoa hồng",
    "• DONGBO: lấy lại giỏ hàng từ web app",
    "",
    "⭐ Độc quyền, thưởng, data",
    "• ĐỘC QUYỀN <mã căn> <số NMG>: giao · THU HỒI <mã căn> <lý do>",
    "• TRẢ PHÍ / THU PHÍ <mã booking>: phí độc quyền chờ kiểm tra",
    "• TRẢ THƯỞNG <số NMG>: đã chi thưởng 500k",
    "• DATA <số NMG> <tên khách> <SĐT>: giao khách cho Elite · MỞ KHOÁ <số NMG>: mở lại data",
  ].join("\n"),
};

// câu khen khi chọn đúng: chọn ngẫu nhiên, câu đã hiện trong bài thì không dùng lại (bài dài nhất 10 câu)
export const PRAISE = [
  "Tuyệt vời quá! Mình trả lời đúng rồi 🎉",
  "Chính xác luôn! Mình nắm bài chắc ghê 👏",
  "Đúng rồi ạ! Cứ đà này là ổn lắm 💪",
  "Chuẩn không cần chỉnh ạ! 👍",
  "Quá hay! Lại thêm một câu đúng nữa ✨",
  "Giỏi quá! Câu này mình cũng đúng luôn 🌟",
  "Đúng y đáp án! Mình làm tốt lắm 😄",
  "Xuất sắc! Mình chọn đúng rồi ạ 🏆",
  "Câu này không làm khó được mình rồi! Đúng ạ 🔥",
  "Hoàn hảo! Đúng luôn câu này ạ 🥳",
];
// lấy một câu khen chưa hiện trong bài a, ghi lại vào a.praised để tạm dừng rồi làm tiếp cũng không lặp
export function nextPraise(a, rand = Math.random) {
  let left = PRAISE.map((_, i) => i).filter((i) => !(a.praised || []).includes(i));
  if (!left.length) {
    const last = a.praised.at(-1);
    a.praised = [];
    left = PRAISE.map((_, i) => i).filter((i) => i !== last);
  }
  const i = left[Math.floor(rand() * left.length)];
  a.praised = [...(a.praised || []), i];
  return PRAISE[i];
}

export function createCore({ store, ai, adapters = {}, adminCode, chatlog = null, invites = null, quiz = null, publicUrl = "", catalog = null, proofDir = null, splitReplies = false, nextTierTeaser = true, mergeMs = 0, relayIdleMs = 30 * 60000, logger = console, now = () => Date.now() }) {
  const db = () => store.db;
  // nhật ký trò chuyện cho người hỗ trợ / admin xem (LS, LSDOI). Không có chatlog thì bỏ qua.
  const logChat = (key, dir, text, group, relay = false) => chatlog?.add({ key, dir, text, group, relay });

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

  // số điện thoại trong hồ sơ Zalo của người đang nhắn ("" nếu kênh không hỗ trợ, Zalo giấu số hoặc đọc lỗi)
  async function phoneFromProfile(ctx) {
    const ad = adapters[ctx.channel];
    if (typeof ad?.phone !== "function") return "";
    try {
      const p = String((await ad.phone(ctx.userId)) || "");
      return PHONE_ONLY_RE.test(p) ? p : "";
    } catch (e) {
      logger.warn?.("[core] đọc số điện thoại Zalo lỗi:", e.message);
      return "";
    }
  }

  async function sendTo(member, text) {
    if (!member) return;
    text = personal(text, member);
    const ad = adapters[member.channel];
    if (!ad) return logger.warn(`[core] không có kênh ${member.channel} để gửi cho ${member.name}`);
    try {
      for (const part of pieces(text)) {
        await ad.sendUser(member.userId, ad.rich ? part : stripRich(part));
        logChat(member.key, "note", stripRich(part));
      }
    } catch (e) {
      logger.error(`[core] gửi cho ${member.name} lỗi:`, e.message);
    }
  }
  // tin người viết (💬 nhắn, 📢 thông báo), bản ghi lịch sử và tin trong nhóm giữ nguyên một tin
  const pieces = (t, group = false) => (splitReplies && !group && !keepWording(t) ? splitMessage(t) : [t]);

  async function sendMany(members, text) {
    for (const m of members) await sendTo(m, text);
  }
  // Ghi lời người hỗ trợ / admin vào trí nhớ AI của người đó. Lịch sử gửi Claude phải bắt đầu bằng lượt "user"
  // (store.pushHistory tự bỏ lượt "assistant" đứng đầu), nên khi lịch sử còn trống thì ghi thành ghi chú.
  function staffNote(key, text) {
    if ((store.db.history[key] || []).length) store.pushHistory(key, "assistant", text);
    else store.pushHistory(key, "user", `[Ghi chú cho trợ lý, không phải câu hỏi] ${text}`);
  }
  const activeAdmins = () => db().admins.map((k) => store.member(k)).filter(Boolean);
  // thao tác AI đề xuất, chờ người dùng xác nhận: memberKey -> { action: { cmd, args }, expiresAt }
  const pending = new Map();
  const levels = createLevels({ store, quiz, dir: proofDir || path.join(path.dirname(store.file), "proofs"), now });
  // ảnh QR chuyển cọc: chỉ gửi qua kênh gửi được ảnh (Zalo, giả lập), kênh khác thì thôi (đã có số tài khoản trong tin)
  const sendImageIfAble = (m, img, cap) => (typeof adapters[m?.channel]?.sendImage === "function" ? sendImageTo(m, img, cap) : false);
  const nmg = createNmg({ store, sendTo, sendMany, label: (m) => label(m), activeAdmins, now });
  const booking = createBooking({ store, sendTo, sendMany, sendImageTo: sendImageIfAble, remember: staffNote, label: (m) => label(m), activeAdmins, nmg, now });
  const quizSize = (tier = "basic") => quiz?.size(tier) || 0;

  // ---------- đồng bộ giỏ hàng từ web app (chỉ đọc) ----------
  // catalog.read() trả { projects, units } (src/webapp-sync.js). Căn trùng giữa 2 hệ thống thì báo admin + người hỗ trợ.
  async function syncCatalog() {
    if (!catalog || db().catalogOwned) return null; // giỏ hàng đã tự nhập trên trang quản trị
    const r = booking.applyCatalog(catalog.read());
    for (const c of r.conflicts) {
      const ctv = store.member(c.booking.ctvKey);
      const msg =
        `⚠️ Căn ${c.unit.code}: web app đang ghi "${UNIT_STATUS[c.webStatus]}", trong khi trên Zalo có ${c.booking.id} (${BK_STATUS[c.booking.status]}) của NMG ${ctv ? label(ctv) : "?"}, khách ${c.booking.customerName}. ` +
        "Phòng kinh doanh kiểm tra ngay để tránh bán trùng.";
      await sendMany(activeAdmins(), msg);
      const leader = store.member(store.team(c.booking.teamId)?.leaderKey);
      if (leader) await sendTo(leader, msg);
    }
    return r;
  }
  async function cmdDONGBO(ctx) {
    if (db().catalogOwned) return ctx.reply("Giỏ hàng đang nhập trên trang quản trị, không đồng bộ từ web app.");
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
    const leaderName = ctx.displayName || "Người hỗ trợ";
    const teamName = raw.split(/\s+/).slice(2).join(" ").trim() || `Người hỗ trợ ${leaderName}`;
    const teamNo = store.next("team");
    const team = { id: `T${teamNo}`, code: newTeamCode(teamNo), name: teamName, leaderKey: ctx.key, createdAt: new Date().toISOString() };
    db().teams.push(team);
    let m = ctx.member;
    if (m) Object.assign(m, { role: "leader", teamId: team.id, status: "active" });
    else m = createMember({ channel: ctx.channel, userId: ctx.userId, name: leaderName, role: "leader", teamId: team.id });
    inv.usedBy = m.key;
    await ensureGender(m);
    store.save();
    await sendMany(activeAdmins(), `✅ ${leaderName} đã nhận vai trò người hỗ trợ (mã ${team.code}).`);
    const l = inviteLinks(team);
    await ctx.reply(
      `🎉 Chào người hỗ trợ ${leaderName}!\nMã của anh/chị: ${team.code}\n\n` +
        (l
          ? `Mời NMG: gửi link ${l.page} hoặc mã QR em gửi ngay sau đây.\n`
          : `NMG đăng ký: DK ${team.code} <họ tên> <số điện thoại>\n`) +
        `Gõ HD để xem các lệnh của người hỗ trợ ạ.`
    );
    if (l) await sendTeamQr(m, team);
    return;
  }

  async function cmdDK(ctx, args, raw, byName = false) {
    if (ctx.member?.status === "active") return ctx.reply(`Dạ ${xung(ctx.member)} đã ${ctx.member.role === "leader" ? "là người hỗ trợ NMG" : "đăng ký NMG Villa Ny'ah"} rồi ạ.`);
    if (ctx.member?.status === "pending") return ctx.reply("Dạ đăng ký của anh/chị em đã nhận rồi ạ. Anh/chị gõ LAM BAI để làm bài kiểm tra nhé.");
    const team = invites ? invites.findTeam(args[0]) : store.teamByCode(args[0] || "");
    if (!team) return ctx.reply("Dạ em chưa tìm thấy mã này, anh/chị kiểm tra lại với người hỗ trợ nhé.\nCú pháp: DK <mã người hỗ trợ> <họ tên> <số điện thoại>");
    let rest = raw.split(/\s+/).slice(2).join(" ");
    const visitId = (rest.match(VISIT_RE) || [])[0];
    if (visitId) rest = rest.replace(VISIT_RE, " ");
    const typed = (rest.match(PHONE_RE) || [""])[0];
    const name = rest.replace(PHONE_RE, "").replace(/\s+/g, " ").trim() || ctx.displayName;
    if (!name) return ctx.reply("Dạ anh/chị cho em xin họ tên nhé.\nCú pháp: DK <mã người hỗ trợ> <họ tên> <số điện thoại>");
    // không gõ số (quét QR): thử lấy số trong hồ sơ Zalo; Zalo giấu số thì hỏi NMG như cũ
    const zaloPhone = typed ? "" : await phoneFromProfile(ctx);
    const phone = typed || zaloPhone;
    // vào đội ngay. Có bài kiểm tra thì chưa có hạng (làm bài để lên Connector); chưa có bài thì là Connector luôn
    const withQuiz = quiz?.enabled();
    const level = withQuiz ? null : "connector";
    let m = ctx.member;
    if (m) Object.assign(m, { name, phone, role: "ctv", teamId: team.id, status: "active", level });
    else m = createMember({ channel: ctx.channel, userId: ctx.userId, name, phone, role: "ctv", teamId: team.id, status: "active" });
    m.level = level;
    if (zaloPhone) m.phoneSource = "zalo";
    store.save();
    await ensureGender(m);
    const viaQr = visitId && invites ? invites.claim(visitId, m.key, team.id) : false;
    // nguồn gia nhập: quét QR / link mời, gõ mã đội, hay gõ SĐT người hỗ trợ (trang admin xem)
    const via = viaQr ? "qr" : byName ? "leader_name" : store.teamByCode(args[0] || "") ? "code" : "leader_phone";
    Object.assign(m, { joinedAt: new Date(now()).toISOString(), joinedVia: via, joinedLeaderKey: team.leaderKey });
    (m.teamHistory ||= []).push({ teamId: team.id, leaderKey: team.leaderKey, at: m.joinedAt, via });
    const leader = store.member(team.leaderKey);
    await sendTo(
      leader,
      `[[b,big,green]]🆕 NMG mới: ${m.gender === "male" ? "anh " : m.gender === "female" ? "chị " : ""}${name}[[/]] (#${m.no})${phone ? "\n📞 " + phone + (zaloPhone ? " (lấy từ hồ sơ Zalo)" : "") : ""}\n` +
        `📍 Vào qua: ${viaQr ? "mã QR / link mời" : byName ? "nhắn tên người hỗ trợ" : "gõ mã người hỗ trợ"}\n` +
        `🎯 Hạng: [[b]]${withQuiz ? `chưa có[[/]] (đang chờ làm bài ${quizSize()} câu)` : "Connector[[/]]"}\n` +
        `↩️ Không nhận thì gõ: [[b]]TUCHOI ${m.no}[[/]]`
    );
    // không nói tên đội / người hỗ trợ với NMG: chỉ lưu để người hỗ trợ và trang admin xem
    const head = `Dạ em chào ${xung(m)}, chào mừng anh/chị đến với Villa Ny'ah.`;
    // chưa có SĐT: xin SĐT trước, nhận được rồi mới gửi lời giới thiệu và gợi ý làm bài (xem phoneTurn)
    if (!phone) {
      m.needPhone = true;
      store.save();
      return ctx.reply(`${head}\nAnh/chị vui lòng ghi số điện thoại để hoàn tất quá trình đăng ký NMG.`);
    }
    return ctx.reply(`${head}\n${congrats(m)}\n\n${afterSignup()}`);
  }
  const congrats = (m) => `Chúc mừng ${xung(m)} đã trở thành NMG chính thức của Villa Ny'ah!`;

  // lời tiếp theo khi đăng ký đã hoàn tất (có SĐT)
  const afterSignup = () =>
    quiz?.enabled()
      ? `Cần gì anh/chị cứ hỏi em, bất cứ lúc nào cũng được ạ!\n\n` +
        `🎯 Trả lời đúng ${quizSize()} câu ngắn (sai được chọn lại) là lên hạng Connector: giữ chỗ cho khách, nhận hoa hồng.\nGõ LAM BAI để bắt đầu nhé!`
      : `Anh/chị đang ở hạng Connector, cần thông tin dự án, giỏ hàng hay giữ chỗ cho khách cứ nhắn em nhé.\n\n${HELP.ctv}`;

  // NMG vừa đăng ký mà chưa có SĐT: tin nhắn có số điện thoại thì lưu lại, hoàn tất đăng ký, báo người hỗ trợ.
  // Tin không có số thì vẫn xử lý bình thường (không chặn hỏi đáp).
  const PHONE_ONLY_RE = /^(?:\+?84|0)\d{8,10}$/;
  async function phoneTurn(ctx, text) {
    const m = ctx.member;
    const compact = String(text).replace(/[\s.\-()]/g, "");
    const phone = (compact.match(/(?:\+?84|0)\d{8,10}/) || [])[0];
    // chỉ nhận khi tin chủ yếu là số điện thoại ("0909123456", "sđt anh là 0909 123 456"), tránh nhầm số trong câu hỏi khác
    const words = String(text).replace(/[\d\s.\-+()]+/g, " ").trim().split(/\s+/).filter(Boolean);
    if (!phone || (!PHONE_ONLY_RE.test(compact) && words.length > 5)) return null;
    Object.assign(m, { phone: phone.replace(/^\+?84/, "0"), needPhone: false });
    store.save();
    const team = store.team(m.teamId);
    await sendTo(store.member(team?.leaderKey), `📞 ${label(m)} đã bổ sung SĐT: ${m.phone}`);
    return ctx.reply(`${congrats(m)}\n\n${afterSignup()}`);
  }

  // ---------- bài kiểm tra cơ bản (NMG chờ vào đội) ----------
  // NMG chưa vào đội thì không dùng được AI, nên trong lúc làm bài AI không thể "nhắc bài".
  async function quizTurn(ctx, text, tier = "basic") {
    const m = ctx.member;
    const t = normalize(text).replace(/^(CAU|DAP AN|CHON)\s+/, "").replace(/[.!,):\s]+$/g, "").trim();
    let a = quiz.current(m.key, tier);
    if (QUIZ_START_RE.test(t) || QUIZ_GO_RE.test(t)) {
      const resume = a && a.answers.length > 0;
      a = quiz.start(m.key, tier);
      store.save();
      const intro = resume
        ? `Dạ làm tiếp bài ${TIER_NAME[tier]} từ câu ${a.answers.length + 1} ạ.`
        : `Dạ bắt đầu bài ${TIER_NAME[tier]} ${a.ids.length} câu. Trả lời A, B, C hoặc D; gõ DUNG để tạm dừng ạ.`;
      return ctx.reply(`${intro}\n\n${quiz.questionText(a)}`);
    }
    if (QUIZ_PAUSE_RE.test(t)) {
      return ctx.reply(a ? `Dạ đã tạm dừng ở câu ${a.answers.length + 1}/${a.ids.length}. Gõ LAM BAI để làm tiếp ạ.` : "Dạ anh/chị gõ LAM BAI để bắt đầu bài kiểm tra nhé.");
    }
    if (/^[ABCD]$/.test(t) && a) {
      const r = quiz.answer(a, t);
      const praise = r.correct ? nextPraise(a) : "";
      store.save();
      // chấm ngay từng câu, 2 tin riêng: kết quả câu vừa chọn, rồi câu tiếp theo (đúng) hoặc hỏi lại câu cũ (sai)
      if (!r.correct) {
        await ctx.reply("Rất tiếc! Đáp án không chính xác, mình chọn lại nhé.");
        return ctx.reply(quiz.questionText(a));
      }
      await ctx.reply(praise);
      if (!r.done) return ctx.reply(quiz.questionText(a));
      return finishQuiz(ctx, r, tier);
    }
    if (a) return ctx.reply(`Dạ anh/chị đang làm dở bài kiểm tra, chọn A, B, C hoặc D giúp em (gõ DUNG để tạm dừng).\n\n${quiz.questionText(a)}`);
    return ctx.reply(`Dạ gõ LAM BAI để làm bài ${quizSize()} câu, trả lời đúng hết là lên Connector ạ.`);
  }

  // người hỗ trợ xem NMG chọn sai bao nhiêu lần trước khi đúng hết
  const wrongNote = (r) => (r.wrong ? ` (chọn sai ${r.wrong} lần)` : " (không sai lần nào)");

  async function finishQuiz(ctx, r, tier = "basic") {
    const m = ctx.member;
    const team = store.team(m.teamId);
    const leader = team && store.member(team.leaderKey);
    if (tier !== "basic") return finishUpperQuiz(ctx, r, tier, leader);
    levels.passQuiz(m, "basic");
    if (!m.level) m.level = "connector";
    store.save();
    await sendTo(leader, `⬆️ ${label(m)} lên Connector\nBài cơ bản: đúng ${r.size} câu${wrongNote(r)}`);
    // 2 tin: chúc mừng, rồi quyền lợi hạng Connector
    await ctx.reply(`🎉 Dạ chúc mừng anh/chị! Đúng ${r.score}/${r.size} câu, [[b]]${m.name}[[/]] đã lên hạng Connector.`);
    return sendBenefits(ctx.reply, "connector");
  }

  // bài cao cấp / chuyên sâu: qua bài mới là một điều kiện, lên hạng do người hỗ trợ duyệt
  async function finishUpperQuiz(ctx, r, tier, leader) {
    const m = ctx.member;
    levels.passQuiz(m, tier);
    store.save();
    await sendTo(leader, `✅ ${label(m)} qua bài ${TIER_NAME[tier]}: đúng ${r.size} câu${wrongNote(r)}`);
    await ctx.reply(`🎉 Dạ tuyệt quá, đúng ${r.score}/${r.size} câu, anh/chị đã qua bài ${TIER_NAME[tier]} ạ!`);
    if (await checkReady(m)) return;
    const left = levels.missing(m);
    if (left.length === 1 && left[0].id === "training" && !/đang chờ/.test(left[0].text)) return ctx.reply("Còn một bước để lên Partner: gửi ảnh tham gia training vào đây để được nâng cấp ạ!");
    return ctx.reply(levels.progressText(m));
  }

  // vừa đủ điều kiện mà chưa báo (checkReady sẽ gửi tin chúc mừng, khỏi gửi thêm tin tiến độ)
  const justReady = (m) => !!levels.readyFor(m) && !m.readyFor;
  // vừa đủ điều kiện lên Partner / Elite: báo NMG và người hỗ trợ một lần, người hỗ trợ duyệt mới lên. true = vừa báo
  async function checkReady(m) {
    const target = levels.readyFor(m);
    if (!target || m.readyFor === target) return false;
    m.readyFor = target;
    store.save();
    const name = LEVEL_NAME[target];
    await sendTo(m, `🎉 Dạ chúc mừng anh/chị đã đủ điều kiện lên ${name}! Em đã báo người hỗ trợ duyệt, có kết quả em báo ngay ạ.`);
    const n = levels.countLevel(target);
    await sendTo(
      store.member(store.team(m.teamId)?.leaderKey),
      `⭐ ${label(m)} đủ điều kiện lên ${name}\n${levels.conditions(m).map((c) => "✅ " + c.text).join("\n")}\n${name} hiện có ${n}/${LEVEL_LIMIT[target]} người.\nDuyệt: LÊN HẠNG ${m.no}`
    );
    return true;
  }

  // người hỗ trợ: LÊN HẠNG xem ai đủ điều kiện; LÊN HẠNG <số> duyệt
  async function cmdLENHANG(ctx, args) {
    const team = myTeam(ctx);
    if (!args.length) {
      const list = store.teamMembers(team.id).filter((m) => levels.readyFor(m));
      const quota = `Toàn dự án: Partner ${levels.countLevel("partner")}/${LEVEL_LIMIT.partner} · Elite ${levels.countLevel("elite")}/${LEVEL_LIMIT.elite}`;
      return ctx.reply(list.length ? `NMG đủ điều kiện lên hạng:\n${list.map((m) => `#${m.no} ${m.name} · lên ${LEVEL_NAME[levels.readyFor(m)]}`).join("\n")}\nDuyệt: LÊN HẠNG <số>\n${quota}` : `Chưa có NMG nào đủ điều kiện lên Partner hoặc Elite.\n${quota}`);
    }
    const m = store.memberByNo(args[0].replace("#", ""));
    if (!m || m.teamId !== team.id || m.role !== "ctv" || m.status !== "active") return ctx.reply("Không tìm thấy NMG này trong số NMG anh/chị hỗ trợ.");
    if (!m.level) return ctx.reply(`${label(m)} chưa lên Connector. NMG trả lời đúng bài cơ bản là tự lên Connector.`);
    const r = levels.promote(m);
    if (r.error === "top") return ctx.reply(`${label(m)} đã ở hạng cao nhất (Elite).`);
    if (r.error === "missing") return ctx.reply(`${label(m)} chưa đủ điều kiện lên ${LEVEL_NAME[r.target]}. Còn thiếu:\n${levels.missing(m).map((c) => "• " + c.text).join("\n")}`);
    if (r.error === "full") return ctx.reply(`${LEVEL_NAME[r.target]} đã đủ ${LEVEL_LIMIT[r.target]} người nên chưa duyệt thêm được. ${label(m)} vẫn nằm trong danh sách chờ.`);
    store.save();
    await announceLevel(m, r.change, { skipLeader: true });
    return ctx.reply(`⬆️ Đã duyệt ${label(m)} lên ${LEVEL_NAME[r.target]}.${r.target === "partner" ? `\nGiao căn độc quyền: ĐỘC QUYỀN <mã căn> ${m.no}` : `\nGiao thêm căn Villa Sông: ĐỘC QUYỀN <mã căn> ${m.no}`}`);
  }

  // việc theo sau khi một ảnh được duyệt: thưởng kick-off, ghi khách tham quan
  async function afterApprove(m, p) {
    if (p.kind === "kickoff") await nmg.grantBonus(m, p.id);
    if (p.kind === "visit" && p.customerPhone) nmg.addLead(m, { name: p.customerName || "Khách", phone: p.customerPhone });
  }

  // tin quyền lợi của hạng vừa lên; kiểu C gửi thêm tin "hạng tiếp theo" (tắt: nextTierTeaser = false -> kiểu A)
  async function sendBenefits(send, level) {
    if (BENEFITS[level]) await send(BENEFITS[level]);
    if (nextTierTeaser && NEXT_TIER[level]) await send(NEXT_TIER[level]);
  }

  // báo đổi hạng cho NMG và người hỗ trợ
  async function announceLevel(m, change, { skipCtv = false, skipLeader = false } = {}) {
    if (!change) return;
    const leader = store.member(store.team(m.teamId)?.leaderKey);
    const name = LEVEL_NAME[change.level];
    if (change.up) {
      if (!skipCtv) {
        // 2 tin: chúc mừng, rồi quyền lợi hạng mới
        await sendTo(m, `🎉 Dạ chúc mừng anh/chị! [[b]]${m.name}[[/]] đã lên hạng ${name}. ${change.reason}.`);
        await sendBenefits((t) => sendTo(m, t), change.level);
      }
      if (!skipLeader) await sendTo(leader, `⬆️ ${label(m)} lên ${name}\n${change.reason}`);
    } else {
      if (!skipCtv) await sendTo(m, `Dạ em báo anh/chị: tài khoản về hạng ${name} ạ. ${change.reason}.\nGõ NANG HANG để xem cách lấy lại hạng nhé.`);
      if (!skipLeader) await sendTo(leader, `⬇️ ${label(m)} về ${name}\n${change.reason}`);
    }
  }

  // ---------- ảnh NMG gửi để xét hạng ----------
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
      need_connector: `Dạ tiếc quá, ảnh gửi vào đây dùng để xét hạng và thưởng ạ. Anh/chị cần lên Connector trước: gõ LAM BAI để làm bài ${quizSize()} câu nhé.`,
      training_done: "Dạ ảnh tham gia training của anh/chị đã được duyệt rồi ạ, không cần gửi thêm. Gõ NANG HANG để xem còn thiếu gì nhé.",
      training_pending: "Dạ ảnh training trước của anh/chị đang chờ người hỗ trợ duyệt ạ, có kết quả em báo ngay nhé.",
      kickoff_done: "Dạ ảnh check-in kick-off của anh/chị em đã nhận rồi ạ, thưởng chỉ tính một lần.",
    };
    if (block) return ctx.reply(MSG[block]);
    // ảnh khách tham quan: cần tên và SĐT khách để tính lượt
    let extra = {};
    if (kind === "visit") {
      const g = namePhone(caption);
      if (!g.phone) return ctx.reply('Dạ anh/chị gửi lại ảnh kèm tên và SĐT khách giúp em nhé, ví dụ: "khách tham quan Trần Văn Bình 0901234567".');
      const words = g.name.split(/\s+/).filter((w) => !/^(KHACH|THAM|QUAN|SA|BAN|XEM|DU|DUA|DAN|XUONG|CHECK-?IN|CHECKIN)$/.test(normalize(w)));
      extra = { customerName: words.join(" ") || "Khách", customerPhone: g.phone };
    }
    const p = levels.saveProof(m, kind, image, caption, extra);
    store.save();
    const leader = store.member(store.team(m.teamId)?.leaderKey);
    await sendImageTo(
      leader,
      { data: image.data, filename: `${p.id}.${/png/i.test(image.mime || "") ? "png" : "jpg"}`, width: image.width, height: image.height },
      `📷 ${label(m)} gửi ${KIND_NAME[kind]} · mã ${p.id}${caption ? `\n“${caption}”` : ""}\nDuyệt: DUYET ${p.id}\nTừ chối: TUCHOI ${p.id} <lý do>`
    );
    return ctx.reply(`Dạ vâng! Cảm ơn anh/chị đã gửi ảnh.${kind === "training" ? "" : ` Em ghi nhận là ${KIND_NAME[kind]}.`}`);
  }

  // người hỗ trợ: xem / duyệt / từ chối ảnh của NMG đội mình
  async function cmdANH(ctx) {
    const list = levels.pendingProofs(ctx.member.teamId);
    if (!list.length) return ctx.reply("Không có ảnh nào đang chờ duyệt.");
    return ctx.reply(
      "Ảnh NMG gửi đang chờ duyệt:\n" +
        list.map((p) => `${p.id} · ${label(store.member(p.memberKey))} · ${KIND_NAME[p.kind]} · ${timeOf(Date.parse(p.createdAt))}`).join("\n") +
        "\nDuyệt: DUYETANH <mã> · Duyệt hết: DUYỆT TẤT CẢ · Từ chối: TUCHOIANH <mã> <lý do>"
    );
  }
  async function cmdReviewProof(ctx, args, approve) {
    const p = levels.proof(args[0]);
    if (!p || p.teamId !== ctx.member.teamId) return ctx.reply("Không tìm thấy ảnh này trong số NMG anh/chị hỗ trợ. Gõ ẢNH để xem ảnh đang chờ.");
    if (p.status !== "pending") return ctx.reply(`Ảnh ${p.id} đã ${p.status === "approved" ? "được duyệt" : "bị từ chối"} rồi.`);
    const note = args.slice(1).join(" ").trim();
    if (!approve && !note) return ctx.reply(`Anh/chị ghi lý do từ chối giúp em, ví dụ: TUCHOIANH ${p.id} ảnh mờ, không thấy tên sự kiện`);
    const { m, change } = levels.review(p, ctx.member, approve, note);
    store.save();
    if (m) {
      if (!approve) {
        await sendTo(m, `Dạ tiếc quá, ${KIND_NAME[p.kind]} (mã ${p.id}) chưa được duyệt ạ. Lý do: ${note}\nAnh/chị gửi lại ảnh khác vào đây nhé.`);
      } else {
        await afterApprove(m, p);
        // được trả lại Elite: chỉ gửi chúc mừng, không báo "đã duyệt" trước
        if (change) await announceLevel(m, change, { skipLeader: true });
        else if (!justReady(m)) await sendTo(m, `✅ Dạ tin vui ạ! Người hỗ trợ đã duyệt ${KIND_NAME[p.kind]} của anh/chị (mã ${p.id}).${p.kind === "kickoff" ? "" : "\n" + levels.progressText(m)}`);
      }
    }
    await ctx.reply(`${approve ? "✅ Đã duyệt" : "❌ Đã từ chối"} ảnh ${p.id} · ${label(m)}${change ? `\n⬆️ Lên ${LEVEL_NAME[change.level]}` : ""}`);
    if (approve && m && !change) await checkReady(m); // vừa đủ điều kiện: báo NMG và người hỗ trợ
  }

  // duyệt một lần mọi ảnh đang chờ của đội; mỗi NMG nhận một tin tổng, đổi hạng thì báo như thường
  async function cmdApproveAll(ctx) {
    const list = levels.pendingProofs(ctx.member.teamId);
    if (!list.length) return ctx.reply("Không có ảnh nào đang chờ duyệt.");
    const byCtv = new Map(); // memberKey -> { m, ids, change }
    for (const p of list) {
      const { m, change } = levels.review(p, ctx.member, true, "");
      if (!m) continue;
      await afterApprove(m, p);
      const e = byCtv.get(m.key) || { m, ids: [], change: null };
      e.ids.push(p.id);
      if (change) e.change = change;
      byCtv.set(m.key, e);
    }
    store.save();
    const lines = [];
    for (const { m, ids, change } of byCtv.values()) {
      // lên hạng: chỉ gửi chúc mừng; chưa lên hạng: báo đã duyệt kèm tiến độ
      if (change) await announceLevel(m, change, { skipLeader: true });
      else if (!justReady(m)) await sendTo(m, `✅ Dạ tin vui ạ! Người hỗ trợ đã duyệt ${ids.length} ảnh của anh/chị (${ids.join(", ")}).\n${levels.progressText(m)}`);
      lines.push(`• ${label(m)}: ${ids.join(", ")}${change ? ` · ⬆️ lên ${LEVEL_NAME[change.level]}` : ""}`);
    }
    await ctx.reply(`✅ Đã duyệt ${list.length} ảnh\n${lines.join("\n")}`);
    for (const { m, change } of byCtv.values()) if (!change) await checkReady(m);
  }

  // đầu tháng: hạ Elite chưa đủ bài viết (gọi định kỳ)
  async function monthlyEliteCheck() {
    const downs = levels.monthlyEliteCheck();
    store.save();
    for (const { m, reason } of downs) {
      await announceLevel(m, { up: false, level: "partner", reason });
      await nmg.releaseAll(m, "về hạng Partner nên không giữ căn Villa Sông", { onlyRiver: true });
    }
    return downs.length;
  }


  // ---------- người hỗ trợ ----------
  function myTeam(ctx) {
    return ctx.member?.role === "leader" ? store.team(ctx.member.teamId) : null;
  }

  async function cmdDS(ctx) {
    const team = myTeam(ctx);
    const list = store.teamMembers(team.id);
    if (!list.length) return ctx.reply(`Anh/chị chưa hỗ trợ NMG nào. Mã của anh/chị: ${team.code}`);
    return ctx.reply(
      `NMG anh/chị hỗ trợ (${list.length}):\n` + list.map((m) => `#${m.no} ${m.name}${m.phone ? " – " + m.phone : ""} · ${m.level ? LEVEL_LABEL[m.level] : "chưa có hạng"}`).join("\n")
    );
  }

  async function cmdCHO(ctx) {
    const team = myTeam(ctx);
    const list = store.teamMembers(team.id, null).filter((m) => m.status === "pending" || (m.status === "active" && !m.level));
    if (!list.length) return ctx.reply("Tất cả NMG anh/chị hỗ trợ đều đã lên hạng Connector.");
    const quizNote = (m) => {
      if (!quiz?.enabled()) return "";
      const q = quiz.summary(m.key);
      if (q.doing && !q.tries) return ` – đang làm bài (câu ${q.doing.answers.length + 1}/${q.doing.ids.length})`;
      if (q.tries) return ` – đã làm ${q.tries} lần, cao nhất ${q.best}/${quizSize()}`;
      return " – chưa làm bài";
    };
    return ctx.reply(
      "NMG chưa lên hạng Connector:\n" + list.map((m) => `#${m.no} ${m.name} ${m.phone}${quizNote(m)}`).join("\n") +
        (quiz?.enabled() ? `\nNMG trả lời đúng hết ${quizSize()} câu là tự lên Connector. Ngừng hỗ trợ: TUCHOI <số>` : "\nTrả lời: DUYET <số> hoặc TUCHOI <số>")
    );
  }

  async function cmdDuyet(ctx, args, approve) {
    const team = myTeam(ctx);
    const m = store.memberByNo((args[0] || "").replace("#", ""));
    if (!m || m.teamId !== team.id || m.role !== "ctv") return ctx.reply("Không tìm thấy NMG này trong số NMG anh/chị hỗ trợ.");
    if (m.status === "rejected") return ctx.reply(`${label(m)} đã ngừng hỗ trợ từ trước.`);
    if (!approve) {
      // mời rời đội: người đang chờ hoặc đang trong đội
      Object.assign(m, { status: "rejected" });
      store.save();
      await nmg.releaseAll(m, "đã ngừng hỗ trợ");
      await sendTo(m, `Dạ em rất tiếc, tài khoản NMG của anh/chị đã ngừng hoạt động ạ. Anh/chị liên hệ người hỗ trợ để biết thêm nhé.`);
      return ctx.reply(`Đã ngừng hỗ trợ ${label(m)}.`);
    }
    if (m.status === "active" && m.level) return ctx.reply(`${label(m)} đã ở hạng ${LEVEL_LABEL[m.level]} rồi.`);
    if (quiz?.enabled() && !m.basicPassedAt) {
      return ctx.reply(`${label(m)} chưa vượt bài kiểm tra cơ bản (${quizSize()} câu). Qua bài là NMG tự lên Connector. Ngừng hỗ trợ: TUCHOI ${m.no}`);
    }
    Object.assign(m, { status: "active", level: m.level || "connector" });
    store.save();
    await sendTo(m, `🎉 ${congrats(m)} Hạng hiện tại: Connector. Từ giờ em đồng hành cùng anh/chị nhé.\n\n${HELP.ctv}`);
    return ctx.reply(`Đã duyệt ${label(m)}.`);
  }

  // admin: duyệt thẳng NMG đang chờ, kể cả chưa qua bài kiểm tra (người hỗ trợ thì vẫn phải chờ NMG qua bài)
  async function cmdAdminDuyet(ctx, args) {
    const pending = db().members.filter((x) => x.role === "ctv" && (x.status === "pending" || (x.status === "active" && !x.level)));
    const { m, msg } = pickOne(ctx, findPeople(pending, args), args.join(" "), "DUYET");
    if (!m) return ctx.reply(msg === notFoundMsg(ctx) ? "Không có NMG chưa lên Connector nào khớp (theo số, tên hoặc SĐT)." : msg);
    const team = store.team(m.teamId);
    Object.assign(m, { status: "active", level: m.level || "connector", approvedBy: ctx.member.key, approvedAt: new Date(now()).toISOString() });
    store.save();
    await sendTo(m, `🎉 ${congrats(m)} Hạng hiện tại: Connector. Từ giờ em đồng hành cùng anh/chị nhé.\n\n${HELP.ctv}`);
    const leader = team && store.member(team.leaderKey);
    if (leader) await sendTo(leader, `⬆️ ${label(m)} lên Connector\nAdmin duyệt (không qua bài)`);
    return ctx.reply(`Đã duyệt ${label(m)} lên hạng Connector (${store.teamTitle(team, true)}).`);
  }

  async function cmdTB(ctx, raw) {
    const team = myTeam(ctx);
    const text = raw.replace(/^\S+\s*/, "").trim();
    if (!text) return ctx.reply("Cú pháp: TB <nội dung thông báo>");
    const list = store.teamMembers(team.id);
    await sendMany(list, `📢 Người hỗ trợ ${ctx.member.name}:\n${text}`);
    return ctx.reply(`Đã gửi thông báo cho ${list.length} NMG.`);
  }

  async function cmdMA(ctx) {
    const team = myTeam(ctx);
    const l = inviteLinks(team);
    return ctx.reply(`Mã của anh/chị: ${team.code}\nNMG đăng ký: DK ${team.code} <họ tên> <số điện thoại>${l ? `\nHoặc gửi link mời: ${l.page}` : ""}`);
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
    store.save(); // ghi trước khi chờ AI, để không ai trả lời trùng câu này
    if (!asker) return ctx.reply(`Đã lưu câu trả lời ${q.id}. Người hỏi không còn trong hệ thống.`);
    // gửi bằng lời của trợ lý, không nêu ai trả lời; AI không viết được thì gửi nguyên ý người trả lời
    const said = (await ai.rephrase?.({ member: asker, question: q.summary && q.summary !== q.text ? `${q.text}\n(${q.summary})` : q.text, answer: text })) || `Dạ câu “${short(q.text, 80)}” em có thông tin rồi ạ: ${text}`;
    staffNote(asker.key, said);
    store.save();
    await sendTo(asker, said);
    return ctx.reply(`Đã trả lời ${label(asker)}. Em nhắn là:\n“${said}”`);
  }

  // ---------- admin ----------
  async function cmdMOI(ctx) {
    const code = "M" + crypto.randomInt(100000, 1000000);
    db().invites.push({ code, createdBy: ctx.key, usedBy: null, createdAt: new Date().toISOString() });
    store.save();
    return ctx.reply(`Mã mời người hỗ trợ: ${code}\nGửi người đó cú pháp: HT ${code}`);
  }

  async function cmdDSDOI(ctx) {
    if (!db().teams.length) return ctx.reply("Chưa có người hỗ trợ nào. Gõ MOI để tạo mã mời người hỗ trợ.");
    return ctx.reply(
      db()
        .teams.map((t) => {
          const ctvs = store.teamMembers(t.id);
          return `${store.teamTitle(t)} (${t.code}) – ${ctvs.length} NMG${ctvs.length ? ": " + ctvs.map((m) => m.name).join(", ") : ""}`;
        })
        .join("\n")
    );
  }

  async function cmdTBALL(ctx, raw, onlyLeaders) {
    const text = raw.replace(/^\S+\s*/, "").trim();
    if (!text) return ctx.reply(`Cú pháp: ${onlyLeaders ? "TBHT" : "TBALL"} <nội dung>`);
    const list = db().members.filter((m) => m.status === "active" && (m.role === "leader" || (!onlyLeaders && m.role === "ctv")));
    await sendMany(list, `📢 Thông báo từ admin:\n${text}`);
    return ctx.reply(`Đã gửi cho ${list.length} người.`);
  }

  async function cmdCHUYEN(ctx, args) {
    const m = store.memberByNo((args[0] || "").replace("#", ""));
    const team = store.teamByCode(args[1] || "");
    if (!m || m.role !== "ctv" || !team) return ctx.reply("Cú pháp: CHUYEN <số NMG> <mã người hỗ trợ>");
    const old = store.team(m.teamId);
    m.teamId = team.id;
    (m.teamHistory ||= []).push({ teamId: team.id, leaderKey: team.leaderKey, at: new Date(now()).toISOString(), via: "admin_move", by: ctx.member.key });
    store.save();
    await sendTo(m, "Dạ từ giờ anh/chị có người hỗ trợ mới, mọi thông tin và hạng vẫn giữ nguyên ạ.");
    await sendTo(store.member(team.leaderKey), `➡️ ${label(m)} được chuyển sang anh/chị hỗ trợ`);
    if (old) await sendTo(store.member(old.leaderKey), `NMG ${label(m)} đã được chuyển sang ${store.teamTitle(team, true)}.`);
    return ctx.reply(`Đã chuyển ${label(m)} sang ${store.teamTitle(team, true)}.`);
  }

  // ---------- link mời / mã QR của đội (giống web app) ----------
  const inviteLinks = (team) => {
    const b = (publicUrl || "").replace(/\/+$/, "");
    return b ? { page: `${b}/moi/${team.code}`, qr: `${b}/qr/${team.code}`, img: `${b}/moi/${team.code}/qr.png` } : null;
  };
  // gửi ảnh mã QR mời NMG của đội vào Zalo người hỗ trợ (kênh không gửi được ảnh thì chỉ gửi link)
  async function sendTeamQr(member, team) {
    const l = inviteLinks(team);
    if (!l) return false;
    const ad = adapters[member.channel];
    if (typeof ad?.sendImage !== "function") return false;
    try {
      const img = qrPng(l.page);
      await ad.sendImage(member.userId, { ...img, filename: `qr-${team.code}.png` }, `Mã QR mời NMG – ${store.teamTitle(team)}`);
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
    if (!l) return ctx.reply(`Chưa cài địa chỉ công khai (PUBLIC_URL) nên chưa có link mời. Tạm thời NMG nhắn: DK ${team.code} <họ tên> <SĐT>`);
    const sent = !ctx.isGroup && (await sendTeamQr(ctx.member, team));
    return ctx.reply(
      `${sent ? "📷 Ảnh mã QR của anh/chị em vừa gửi ở trên, anh/chị lưu lại để gửi NMG hoặc in ra nhé.\n\n" : ""}Link mời của anh/chị (gửi cho NMG hoặc đăng lên nhóm):\n${l.page}\n\nTrang mã QR để mở trên điện thoại hoặc in ra:\n${l.qr}${invites?.external ? "" : `\nẢnh QR: ${l.img}`}\n\nNMG quét xong, máy sẽ sao chép sẵn câu đăng ký và mở Zalo trợ lý. Xem ${invites?.external ? "số NMG đăng ký qua QR" : "lượt quét"}: TKQR`
    );
  }

  function qrStatsText(team) {
    const s = invites.stats(team.id);
    const ctvs = db().members.filter((m) => m.teamId === team.id && m.role === "ctv");
    const viaQr = ctvs.filter((m) => s.claimed.has(m.key));
    const by = (st) => viaQr.filter((m) => m.status === st).length;
    const f = qrFunnel({ store, invites, team });
    const lines = [
      invites.external ? `${store.teamTitle(team)} (${team.code}):` : `${store.teamTitle(team)} (${team.code}): ${s.opens} lượt mở link / quét QR từ ${s.devices} máy, hôm nay ${s.today}.`,
      `Đăng ký qua QR: ${viaQr.length} (đang hoạt động ${by("active")}, đang chờ ${by("pending")}, từ chối ${by("rejected")}). Gõ mã trực tiếp: ${ctvs.length - viaQr.length}.`,
      `Người vào qua QR đã lên hạng: Connector trở lên ${f.connectorUp} (${pct(f.connectorUp, f.registered)}%), Partner trở lên ${f.partnerUp}, Elite ${f.elite}. Chưa có hạng ${f.qrLevels.none}.`,
      `Tất cả ${f.teamTotal} NMG: chưa có hạng ${f.teamLevels.none} · Connector ${f.teamLevels.connector} · Partner ${f.teamLevels.partner} · Elite ${f.teamLevels.elite}.`,
    ];
    const recent = viaQr.sort((a, b) => s.claimed.get(b.key) - s.claimed.get(a.key)).slice(0, 5);
    if (recent.length) lines.push("Gần nhất qua QR: " + recent.map((m) => `#${m.no} ${m.name}${m.status === "pending" ? " (chờ duyệt)" : ""}`).join(", "));
    return lines.join("\n");
  }

  // người hỗ trợ: đội mình · admin: mọi đội
  async function cmdTKQR(ctx) {
    if (!invites) return ctx.reply("Chưa bật link mời / mã QR.");
    const teams = ctx.member.role === "admin" ? db().teams : [myTeam(ctx)];
    if (!teams.length) return ctx.reply("Chưa có người hỗ trợ nào.");
    return ctx.reply("📈 Thống kê link mời / QR\n" + teams.map(qrStatsText).join("\n\n"));
  }

  // ---------- người hỗ trợ / admin nói chuyện trực tiếp với NMG qua bot ----------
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
  // LS: người hỗ trợ xem NMG đội mình (mọi trạng thái), admin xem mọi người
  const lsScope = (me) => db().members.filter((m) => m.key !== me.key && (me.role === "admin" || (m.role === "ctv" && m.teamId === me.teamId)));
  // NHAN / VAO: người đang hoạt động; người hỗ trợ: NMG đội mình · admin: NMG hoặc người hỗ trợ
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
    ctx.member.role === "admin" ? "Không tìm thấy người này (theo số, tên hoặc SĐT)." : "Không tìm thấy NMG này trong số NMG anh/chị hỗ trợ. Gõ DS để xem số và tên NMG.";

  async function cmdNHAN(ctx, args) {
    const t = splitTarget(chatScope(ctx.member), args);
    if (!t || !t.rest) return ctx.reply("Cú pháp: NHAN <số, tên hoặc SĐT NMG> <nội dung>");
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
    await sendTo(m, `👋 ${who(ctx.member)} đang trò chuyện trực tiếp với anh/chị. Tin anh/chị nhắn lúc này sẽ gửi thẳng cho ${ctx.member.role === "admin" ? "admin" : "người hỗ trợ"}, trợ lý AI tạm dừng.`);
    return ctx.reply(
      `Đã vào cuộc trò chuyện với ${label(m)}. Tin anh/chị nhắn từ giờ gửi thẳng cho ${m.name}, trợ lý AI tạm dừng với người này.\n` +
        `Gõ RA để kết thúc (im lặng ${Math.round(relayIdleMs / 60000)} phút thì tự kết thúc). Cần dùng lệnh thì thêm dấu / phía trước, ví dụ /BKNMG`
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

  // người hỗ trợ: NMG trong đội mình. Admin: bất kỳ ai (NMG, người hỗ trợ).
  async function cmdLS(ctx, args) {
    if (!chatlog) return ctx.reply("Chưa bật lưu lịch sử trò chuyện.");
    const { m, msg } = pickOne(ctx, findPeople(lsScope(ctx.member), args), args.join(" "), "LS");
    if (!m) return ctx.reply(msg);
    const list = chatlog.recent(m.key, LS_LIMIT);
    if (!list.length) return ctx.reply(`${label(m)} chưa nhắn gì cho trợ lý trong ${chatlog.retentionDays} ngày qua.`);
    const lines = list.map((e) => `${timeOf(e.t)} ${ICON[e.d] || ""}${e.g ? " (nhóm)" : ""} ${short(e.x, 200)}`);
    // quá dài thì bỏ bớt tin cũ
    while (lines.length > 1 && lines.join("\n").length > LS_MAX_CHARS) lines.shift();
    return ctx.reply(`Lịch sử ${label(m)} – ${lines.length} tin gần nhất (👤 NMG nhắn, 🤖 trợ lý trả lời, 🔔 thông báo):\n${lines.join("\n")}`);
  }

  // tóm tắt hôm nay cả đội nhắn gì với trợ lý. Người hỗ trợ: đội mình. Admin: LSDOI <mã đội>.
  async function cmdLSDOI(ctx, args) {
    if (!chatlog) return ctx.reply("Chưa bật lưu lịch sử trò chuyện.");
    const team = ctx.member.role === "admin" ? store.teamByCode(args[0] || "") : myTeam(ctx);
    if (!team) return ctx.reply("Cú pháp: LSNMG <mã người hỗ trợ>. Gõ DSHT để xem mã.");
    const ctvs = db().members.filter((m) => m.teamId === team.id && m.role === "ctv");
    const byKey = new Map(ctvs.map((m) => [m.key, m]));
    const entries = chatlog.ofDay([...byKey.keys()]);
    const asked = entries.filter((e) => e.d === "in");
    if (!asked.length) return ctx.reply(`Hôm nay chưa NMG nào của ${store.teamTitle(team, true)} nhắn cho trợ lý.`);
    const count = new Map();
    for (const e of asked) count.set(e.k, (count.get(e.k) || 0) + 1);
    // bản ghi gửi AI tóm tắt: tên NMG + tin nhắn + trả lời (cắt ngắn), mới nhất giữ lại nếu quá dài
    let transcript = entries.map((e) => `[${timeOf(e.t)}] ${e.d === "in" ? byKey.get(e.k).name : (e.d === "out" ? "→ trợ lý trả lời " : "→ thông báo cho ") + byKey.get(e.k).name}: ${short(e.x, 300)}`).join("\n");
    if (transcript.length > 30000) transcript = transcript.slice(-30000);
    let summary = "";
    try {
      summary = (await ai.summarize?.({ teamName: store.teamTitle(team), transcript })) || "";
    } catch (e) {
      logger.error("[core] tóm tắt lỗi:", e.message);
    }
    if (!summary) {
      // không có AI: liệt kê vài câu hỏi gần nhất
      summary = "Câu hỏi gần nhất:\n" + asked.slice(-8).map((e) => `- ${byKey.get(e.k).name}: ${short(e.x, 120)}`).join("\n");
    }
    const who = [...count].map(([k, n]) => `#${byKey.get(k).no} ${byKey.get(k).name} (${n})`).join(", ");
    return ctx.reply(
      `📋 Hôm nay, ${store.teamTitle(team, true)}: ${count.size} NMG nhắn ${asked.length} tin cho trợ lý.\n${summary.trim()}\n\nNgười nhắn: ${who}\nXem chi tiết: LS <số NMG>`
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
    const who = m.role === "ctv" ? `NMG ${label(m)}` : `Người hỗ trợ ${label(m)}`;
    const msg = `❓ ${q.id} · ${who} hỏi:\n“${text}”\nTrả lời: TL ${q.id} <nội dung>\nNói chuyện: VAO ${m.no}`;
    if (toRole === "leader") {
      const team = store.team(m.teamId);
      await sendTo(store.member(team?.leaderKey), msg);
    } else {
      await sendMany(activeAdmins(), msg);
    }
    return q;
  }

  // đề xuất duyệt / từ chối ảnh của AI: kiểm tra trước khi hỏi CÓ
  const PROOF_CMDS = new Set(["DUYETANH", "TUCHOIANH"]);
  function previewProof(m, { cmd, args }) {
    const p = levels.proof(args[0]);
    if (m.role !== "leader") return { ok: false, text: "Dạ việc duyệt ảnh dành cho người hỗ trợ ạ." };
    if (!p || p.teamId !== m.teamId) return { ok: false, text: `Dạ em không thấy ảnh ${args[0] || ""} trong số NMG anh/chị hỗ trợ ạ. Anh/chị gõ ẢNH để xem các ảnh đang chờ nhé.` };
    if (p.status !== "pending") return { ok: false, text: `Dạ ảnh ${p.id} đã ${p.status === "approved" ? "được duyệt" : "bị từ chối"} rồi ạ.` };
    const who = label(store.member(p.memberKey));
    if (cmd === "DUYETANH") return { ok: true, text: `Duyệt ${KIND_NAME[p.kind]} ${p.id} của NMG ${who}.` };
    const reason = args.slice(1).join(" ").trim();
    if (!reason) return { ok: false, text: `Dạ anh/chị cho em xin lý do từ chối ảnh ${p.id} để em báo NMG nhé.` };
    return { ok: true, text: `Từ chối ${KIND_NAME[p.kind]} ${p.id} của NMG ${who}, lý do: ${reason}.` };
  }

  // Gộp tin nhắn liền nhau: NMG hay tách một ý thành nhiều câu ("căn nào còn trống giới thiệu a đi." / "để anh giới thiệu cho khách.").
  // Câu thường (đi tới AI) chờ mergeMs; trong lúc đó có câu mới thì gộp lại, tính lại thời gian, rồi hỏi AI một lần.
  // Lệnh rõ ràng (GIỮ, CỌC, CÓ, đáp án bài kiểm tra…) không qua đây nên vẫn chạy ngay.
  const aiBuf = new Map(); // key -> { texts, ctx, waiters, timer }
  function askAIMerged(ctx, text) {
    if (!mergeMs || ctx.isGroup) return askAI(ctx, text);
    return new Promise((resolve) => {
      let b = aiBuf.get(ctx.key);
      if (!b) aiBuf.set(ctx.key, (b = { texts: [], waiters: [] }));
      b.texts.push(text);
      b.ctx = ctx; // trả lời qua tin mới nhất
      b.waiters.push(resolve);
      clearTimeout(b.timer);
      b.timer = setTimeout(() => flushAI(ctx.key), mergeMs);
    });
  }
  async function flushAI(key) {
    const b = aiBuf.get(key);
    if (!b) return;
    aiBuf.delete(key);
    clearTimeout(b.timer);
    let r;
    try {
      r = await askAI(b.ctx, b.texts.join("\n"));
    } catch (e) {
      logger.error("[core] gộp tin lỗi:", e.message);
    }
    for (const w of b.waiters) w(r);
  }

  async function askAI(ctx, text) {
    const m = ctx.member;
    const team = store.team(m.teamId);
    const leader = team ? store.member(team.leaderKey) : null;
    const faq = db().faq.filter((f) => f.teamId === m.teamId).slice(-30);
    const history = store.db.history[m.key] || [];
    // tự giới thiệu ("anh tên là Thu"): nhớ ngay tên và cách gọi trước khi hỏi AI. Đã chọn bằng lệnh XUNG thì không đổi anh / chị.
    const intro = ctx.isGroup ? null : selfIntro(text, history.filter((h) => h.role === "assistant").at(-1)?.content);
    if (intro) {
      m.callName = intro.name;
      if (m.genderSource !== "self") Object.assign(m, { gender: intro.gender, genderSource: "chat" });
      store.save();
    }
    let result;
    // trong nhóm không cho AI đặt chỗ (lộ SĐT khách, dễ nhầm người)
    const allowActions = !ctx.isGroup && ((m.role === "ctv" && !!m.level) || m.role === "leader");
    try {
      const cart = booking.cartContext(m, { inGroup: ctx.isGroup });
      // người hỗ trợ (tin riêng): danh sách ảnh NMG đang chờ duyệt để AI hiểu "duyệt ảnh của Thử", "ảnh vừa gửi được rồi"…
      const waiting = m.role === "leader" && !ctx.isGroup ? levels.pendingProofs(m.teamId) : [];
      const proofs = waiting.length
        ? waiting
            .map((p) => `- ${p.id} · NMG ${label(store.member(p.memberKey))} · ${KIND_NAME[p.kind]} · gửi lúc ${timeOf(Date.parse(p.createdAt))}${p.note ? ` · chú thích: ${p.note}` : ""}`)
            .join("\n") + "\n(dòng cuối là ảnh mới nhất)"
        : "";
      const asking = db().questions.filter((q) => q.status === "open" && q.fromKey === m.key).slice(-5).map((q) => q.summary || q.text);
      result = await ai.answer({ member: m, team, leader, isGroup: !!ctx.isGroup, text, history, faq, waiting: asking, cart, allowActions, allowView: !ctx.isGroup, proofs, proofIds: waiting.map((p) => p.id), roleLabel: ROLE_LABEL[m.role] });
    } catch (e) {
      logger.error("[core] AI lỗi:", e.message);
      result = { text: "", escalate: { reason: "AI đang gặp lỗi kỹ thuật", summary: text } };
    }
    // chưa biết gọi anh hay chị: nhớ theo cách người đó tự xưng, để tin tự động cũng gọi đúng (đổi lại: XUNG ANH / XUNG CHI)
    if (!m.gender && m.genderSource !== "self" && !ctx.isGroup) {
      const g = selfGender(m, [...history.filter((h) => h.role === "user").slice(-3).map((h) => h.content), text], result.text);
      if (g) Object.assign(m, { gender: g, genderSource: "chat" });
    }
    store.pushHistory(m.key, "user", text);
    // muốn xem (giỏ hàng, căn, booking, hoa hồng): chạy luôn lệnh như người dùng tự gõ, không hỏi xác nhận
    if (result.view && !result.escalate && !result.action) {
      const v = booking.route(m.role, result.view.cmd, result.view.args);
      if (v) {
        const replyAndLog = (r) => {
          store.pushHistory(m.key, "assistant", r);
          store.save();
          return ctx.reply(r);
        };
        return v.fn({ ...ctx, reply: replyAndLog }, result.view.args, [result.view.cmd, ...result.view.args].join(" "));
      }
    }
    let reply = fillBenefits(splitLong(result.text));
    const proofAction = result.action && PROOF_CMDS.has(result.action.cmd);
    if (result.action && (allowActions || proofAction) && !result.escalate) {
      // giữ chỗ / báo cọc: kiểm tra rồi chạy luôn như người dùng tự gõ lệnh (kết quả đã nhắc lại căn, khách, SĐT).
      // huỷ booking và duyệt / từ chối ảnh: hỏi xác nhận, trả lời CÓ mới chạy.
      // câu trả lời của lệnh cũng ghi vào lịch sử, để AI biết việc đã làm xong và không làm lại ở câu sau
      const replyAndLog = (r) => {
        store.pushHistory(m.key, "assistant", r);
        store.save();
        return ctx.reply(r);
      };
      if (result.action.cmd === "KH") {
        pending.delete(m.key);
        if (m.role !== "ctv" || !nmg.commands.ctv.KH[0](result.action.args)) return replyAndLog("Dạ anh/chị cho em xin tên và số điện thoại khách để em ghi lại nhé.");
        return cmdKH({ ...ctx, reply: replyAndLog }, result.action.args);
      }
      const pv = proofAction ? previewProof(m, result.action) : booking.preview(m, result.action);
      const direct = !proofAction && ["GIU", "COC"].includes(result.action.cmd);
      const bk = direct && pv.ok ? booking.route(m.role, result.action.cmd, result.action.args) : null;
      if (bk) {
        pending.delete(m.key);
        await bk.fn({ ...ctx, reply: replyAndLog }, result.action.args, [result.action.cmd, ...result.action.args].join(" "));
        return checkReady(m);
      }
      if (pv.ok) {
        pending.set(m.key, { action: result.action, expiresAt: now() + PENDING_MS });
        reply = `Dạ được ạ! Anh/chị xác nhận giúp em:\n${pv.text}\n${CONFIRM_ASK[result.action.cmd] || "Trả lời CÓ để làm, KHÔNG để bỏ qua ạ."}`;
      } else {
        reply = pv.text;
      }
    }
    if (result.escalate) {
      // chuyển âm thầm: người hỏi chỉ thấy phần trả lời, không thấy tin "đã chuyển" hay mã câu hỏi
      await escalate(ctx, { text, summary: result.escalate.summary, reason: result.escalate.reason });
      if (!reply) reply = "Dạ câu này để em xin thông tin chính xác rồi gửi anh/chị ngay nhé.";
    }
    if (!reply) reply = "Dạ em chưa có thông tin này ạ. Anh/chị nhắn GAP <câu hỏi> để em chuyển người hỗ trợ nhé.";
    store.pushHistory(m.key, "assistant", stripRich(reply));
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
  const cmdKH = async (c, a) => {
    await nmg.commands.ctv.KH[1](c, a);
    await checkReady(c.member);
  };
  const COMMANDS = {
    admin: {
      ...nmg.commands.admin,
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
      ...nmg.commands.leader,
      LENHANG: [(a) => none(a) || memberNo(a), (c, a) => cmdLENHANG(c, a)],
      DS: [none, (c) => cmdDS(c)],
      CHO: [none, (c) => cmdCHO(c)],
      DUYET: [memberNo, (c, a) => cmdDuyet(c, a, true)],
      TUCHOI: [memberNo, (c, a) => cmdDuyet(c, a, false)],
      ANH: [none, (c) => cmdANH(c)],
      DUYETANH: [(a) => a.length === 1 && /^A\d+$/i.test(a[0]), (c, a) => cmdReviewProof(c, a, true)],
      DUYETHET: [none, (c) => cmdApproveAll(c)],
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
      ...nmg.commands.ctv,
      // ghi khách xong có thể vừa đủ điều kiện lên Partner
      KH: [nmg.commands.ctv.KH[0], cmdKH],
      GAP: [hasText, (c, a, t) => cmdGAP(c, t)],
    },
  };
  const needLevelMsg = () =>
    `Dạ tiếc quá, giữ chỗ và báo cọc cần hạng Connector ạ. Gõ LAM BAI để làm bài ${quizSize()} câu, trả lời đúng hết là lên hạng.`;
  const PRIVATE_NOTE = "Lệnh này anh/chị nhắn riêng cho em nhé (trong nhóm em chỉ trả lời câu hỏi chung và GIO, CAN).";

  const GUEST_QUIET_MS = 6 * 3600 * 1000;
  const guestReplied = new Map(); // khoá người lạ -> lần cuối đã gửi lời chào
  function guestReply(ctx, text) {
    const last = guestReplied.get(ctx.key) || 0;
    if (now() - last < GUEST_QUIET_MS) return; // im lặng: có thể là bot tự động khác, trả lời là thành vòng lặp
    guestReplied.set(ctx.key, now());
    return ctx.reply(text);
  }

  // ---------- người mới chưa gửi câu đăng ký: hỏi người hỗ trợ nào giới thiệu, nhắn tên là vào đúng đội ----------
  const guestMissed = new Map(); // khoá người lạ -> lần cuối đã báo chưa tìm thấy người hỗ trợ
  const NAME_TITLE = /^(MR|MS|MRS|ANH|CHI)\s+/;
  const leaderList = () =>
    db().teams.map((team) => ({ team, leader: store.member(team.leaderKey) })).filter((x) => x.leader?.status === "active");
  function guestHello() {
    if (!leaderList().length) return HELP.guest;
    return `Dạ em chào anh/chị 😊 Em là trợ lý hỗ trợ NMG Villa Ny'ah ạ.\n\nKhông biết ai là người giới thiệu mình biết đến Villa Ny'ah ạ.`;
  }
  // chữ đi kèm được phép quanh tên: "dạ chị Ngân giới thiệu em ạ". Còn chữ khác (hỏi, phủ định, chuyện riêng) thì không nhận
  const NAME_FILLER = new Set("HO TRO DA A Ạ VANG U ANH CHI EM CO CHU BAN MINH TOI DOI TRUONG NHOM TEAM CUA LA BEN DUOC DO GIOI THIEU MOI VAO THAM GIA QUA TU THEO NGUOI DANG KY CHO MUON XIN CHAO NHA NHE NMG CTV MR MS BIET DEN VE NOI KE VILLA NYAH NY AH NY'AH NY’AH".split(" "));
  // [đội] khớp tên người hỗ trợ hoặc mã đội trong tin. Gõ mỗi tên gọi thì phải đúng dấu ("đúng" không phải "Dung"), không dấu cũng nhận
  function teamsByLeaderName(text) {
    const raw = String(text).normalize("NFC").replace(/[.,!:;()"“”]+/g, " ").trim().split(/\s+/).filter(Boolean);
    if (!raw.length || raw.length > 15 || /\?/.test(text)) return [];
    const toks = raw.map((w) => normalize(w));
    const onlyFiller = (from, len) => toks.every((w, i) => (i >= from && i < from + len) || NAME_FILLER.has(w));
    const hit = (words, ok = () => true) =>
      toks.some((_, i) => words.every((w, j) => toks[i + j] === w && ok(raw[i + j], j)) && onlyFiller(i, words.length));
    const list = leaderList();
    const byCode = list.filter((x) => hit([normalize(x.team.code)]));
    if (byCode.length) return byCode;
    const byFull = list.filter((x) => hit(normalize(x.leader.name).replace(NAME_TITLE, "").split(/\s+/)));
    if (byFull.length) return byFull;
    return list.filter((x) => {
      const given = x.leader.name.normalize("NFC").trim().split(/\s+/).at(-1);
      return hit([normalize(given)], (w) => w.toLowerCase() === given.toLowerCase() || !/[^\x00-\x7f]/.test(w));
    });
  }
  async function guestTurn(ctx, text) {
    const asked = guestReplied.has(ctx.key);
    // chưa hỏi mà đã nhắc tên: chỉ nhận khi có ý vào đội, tránh nhầm với chuyện riêng
    const found = asked || /\b(GIOI THIEU|HO TRO|DOI|DANG KY|NMG|CTV)\b/.test(normalize(text)) ? teamsByLeaderName(text) : [];
    if (found.length === 1) return cmdDK(ctx, [found[0].team.code], `DK ${found[0].team.code}`, true);
    if (found.length > 1) return ctx.reply(`Dạ có ${found.length} người hỗ trợ trùng tên, anh/chị nhắn mã giúp em nhé:\n${found.map((x) => `• ${x.team.code}: ${x.leader.name}`).join("\n")}`);
    if (!asked) return guestReply(ctx, guestHello());
    // đã hỏi mà chưa nhận ra tên: nhắc một lần, sau đó im lặng như cũ (tránh hai bot trả lời nhau)
    if (now() - (guestReplied.get(ctx.key) || 0) < GUEST_QUIET_MS) {
      if (!leaderList().length || now() - (guestMissed.get(ctx.key) || 0) < GUEST_QUIET_MS) return;
      guestMissed.set(ctx.key, now());
      return ctx.reply("Dạ em chưa tìm thấy tên người giới thiệu ạ. Anh/chị nhắn giúp em họ tên người đó, hoặc quét lại mã QR rồi dán câu đăng ký vào đây nhé.");
    }
    return guestReply(ctx, guestHello());
  }

  async function cmdGAP(ctx, text) {
    const body = text.replace(/^\S+\s*/, "").trim();
    await escalate(ctx, { text: body, reason: "NMG muốn hỏi trực tiếp người hỗ trợ" });
    return ctx.reply("Dạ vâng, em nhắn người hỗ trợ giúp anh/chị rồi ạ, có trả lời em gửi ngay nhé.");
  }

  // isGroup: tin đến từ nhóm Zalo — chỉ cho lệnh không có dữ liệu riêng (GIO, CAN) và câu hỏi cho AI
  // image: { data: Buffer, mime, width?, height? } khi người dùng gửi ảnh (text là chú thích kèm ảnh, có thể trống)
  async function handle({ channel, userId, displayName, text, reply: sendReply, isGroup = false, image = null, contact = null }) {
    text = String(text || "").trim();
    const key = keyOf(channel, userId);
    // danh thiếp { name, phone }: đổi thành câu chữ rồi xử lý như người dùng tự gõ tên và số
    if (contact && !text) {
      const waiting = store.member(key);
      if (contact.phone && waiting?.status === "active" && waiting.needPhone) text = contact.phone; // đang chờ SĐT để hoàn tất đăng ký
      else text = `[Danh thiếp] ${contact.name || "chưa rõ tên"} – ${contact.phone || "không có số"}`;
    }
    if (!text && !image) return;
    // ghi cả tin đến lẫn mọi câu trả lời (lệnh, AI, xác nhận CÓ) vào nhật ký
    // tin gõ trong phiên VÀO (không có dấu / đứng đầu) là tin gửi thẳng cho người kia
    const early = store.member(key);
    const inRelay = !isGroup && early?.status === "active" && relays.has(key) && !text.startsWith(RELAY_PREFIX) && !(relays.get(key).staffKey === key && normalize(text) === "RA");
    logChat(key, "in", image ? `[ảnh]${text ? " " + text : ""}` : text, isGroup, inRelay);
    const reply = (t) => {
      // tin riêng: đổi "anh/chị" theo giới tính người nhận (đọc lại vì DK có thể vừa tạo người này); lệnh ghi có dấu
      t = isGroup ? forGroup(t) : personal(t, store.member(key));
      // gửi từng tin ngắn theo thứ tự (Zalo xếp hàng gửi, các phần của cùng một câu trả lời đi sát nhau)
      return (async () => {
        const rich = !!adapters[channel]?.rich;
        for (const part of pieces(t, isGroup)) {
          logChat(key, "out", stripRich(part), isGroup);
          await sendReply(rich ? part : stripRich(part));
        }
      })();
    };
    const member = store.member(key);
    if (member && displayName && !member.name) member.name = displayName;
    if (member && !isGroup) await ensureGender(member);
    if (image) {
      if (isGroup) return; // ảnh trong nhóm: bỏ qua
      if (!member || member.status === "rejected") return guestReply({ key, reply }, guestHello());
      const rl = member.status === "active" ? relays.get(key) : null;
      if (rl) {
        // đang trò chuyện trực tiếp: chuyển ảnh cho người kia
        const other = store.member(rl.staffKey === key ? rl.targetKey : rl.staffKey);
        rl.lastAt = now();
        await sendImageTo(other, { ...image, filename: `anh.${/png/i.test(image.mime || "") ? "png" : "jpg"}` }, `💬 ${rl.staffKey === key ? who(member) : label(member)} gửi ảnh${text ? ": " + text : ""}`);
        return;
      }
      if (member.role !== "ctv" || member.status !== "active") return reply("Dạ em đã nhận ảnh, nhưng em chỉ dùng ảnh để xét hạng cho NMG ạ.");
      return cmdProof({ channel, userId: String(userId), displayName, key, member, reply, isGroup }, image, text);
    }
    const ctx = { channel, userId: String(userId), displayName, key, member, reply, isGroup };
    // danh thiếp mà Zalo giấu số: nói ngay để người gửi gõ số (trừ khi đang trò chuyện trực tiếp thì cứ chuyển cho người kia)
    if (contact && !contact.phone && member?.status === "active" && !relays.has(key))
      return reply(`Dạ em nhận được danh thiếp${contact.name ? " của " + contact.name : ""} rồi ạ, nhưng Zalo không hiện số. Anh/chị gõ số điện thoại giúp em nhé.`);
    // đang trong phiên VAO (chỉ tin riêng, người đã vào đội): chuyển cho người kia; "/lệnh" thì chạy lệnh
    const relay = !isGroup && member?.status === "active" ? relays.get(key) : null;
    if (relay) {
      if (text.startsWith(RELAY_PREFIX)) text = text.slice(RELAY_PREFIX.length).trim();
      else if (!(relay.staffKey === key && normalize(text) === "RA") && (await relayTurn(ctx, relay, text))) return;
      if (!text) return;
    }
    // lệnh tắt 2 chữ cái (NMG: LB, NH…; người hỗ trợ: TC <số>) -> lệnh đầy đủ, rồi xử lý như người dùng gõ đủ
    if (member?.status === "active") text = expandAbbr(text, member.role);
    const parts = text.split(/\s+/);
    let cmd = normalize(parts[0]);
    let args = parts.slice(1);
    const two = TWO_WORD[`${cmd} ${normalize(args[0] || "")}`];
    if (two) [cmd, args] = [two, args.slice(1)];
    // tên lệnh mới (không gọi là đội); tên cũ BKDOI, LSDOI, DSDOI, TBDT, DT vẫn dùng được
    if (NEW_NAME[cmd]) cmd = NEW_NAME[cmd];
    if (cmd === "HT" && /^M\d+$/i.test(args[0] || "")) cmd = "DT";
    // "TỪ CHỐI ẢNH A3 <lý do>" (3 chữ)
    if (cmd === "TUCHOI" && normalize(args[0] || "") === "ANH") [cmd, args] = ["TUCHOIANH", args.slice(1)];
    // "DUYỆT TẤT CẢ", "DUYỆT HẾT", "DUYỆT ẢNH TẤT CẢ": duyệt mọi ảnh đang chờ của đội
    if (member?.role === "leader" && cmd === "DUYET" && /^(ANH )?(TAT CA|HET)( ANH)?$/.test(normalize(args.join(" ")))) [cmd, args] = ["DUYETHET", []];
    // gõ tắt không có chữ "ảnh": "DUYỆT A2", "TỪ CHỐI A2 <lý do>" (mã ảnh luôn là A + số, mã NMG là số nên không lẫn)
    if (member?.role === "leader" && /^A\d+$/i.test(args[0] || "")) {
      if (cmd === "DUYET") cmd = "DUYETANH";
      else if (cmd === "TUCHOI") cmd = "TUCHOIANH";
    }

    if (cmd === "HELP" || cmd === "?" || cmd === "HD" || normalize(text) === "HUONG DAN") return ctx.reply(HELP[member?.status === "active" ? member.role : "guest"]);
    if (cmd === "ADMIN" && args.length === 1) return isGroup ? ctx.reply(PRIVATE_NOTE) : cmdAdmin(ctx, args);
    if (cmd === "XUNG" && member && !isGroup && args.length <= 2) {
      const v = normalize(args.join(""));
      const g = v === "ANH" ? "male" : v === "CHI" ? "female" : null;
      if (!g && !/^(ANHCHI|ANH\/CHI)$/.test(v)) return ctx.reply(member.role === "ctv" ? "Dạ gõ XUNG ANH để em gọi là anh, XUNG CHI để em gọi là chị ạ." : "Dạ gõ XUNG ANH hoặc XUNG CHI giúp em ạ.");
      Object.assign(member, { gender: g, genderSource: "self", genderTried: true });
      store.save();
      return ctx.reply(`Dạ vâng ạ, từ giờ em gọi là ${xung(member)} nhé!`);
    }

    if (!member || member.status === "rejected") {
      if (isGroup) return guestReply(ctx, "Anh/chị nhắn riêng cho em để đăng ký nhé.");
      if (cmd === "DK") return cmdDK(ctx, args, text);
      if (cmd === "DT") return cmdDT(ctx, args, text);
      return guestTurn(ctx, text); // gõ HD thì vẫn luôn trả lời
    }
    if (member.status === "pending") {
      if (!isGroup && member.role === "ctv" && quiz?.enabled()) return quizTurn(ctx, text);
      if (cmd === "DK" && !isGroup) return cmdDK(ctx, args, text);
      return ctx.reply("Dạ đăng ký của anh/chị đang chờ người hỗ trợ duyệt ạ, duyệt xong em báo ngay nhé.");
    }

    // NMG đã vào đội: BAI để làm bài lên Connector; đang làm dở thì A/B/C/D, DUNG là trả lời bài. Câu khác vẫn hỏi AI bình thường.
    if (!isGroup && member.role === "ctv" && member.status === "active" && member.needPhone) {
      const done = await phoneTurn(ctx, text);
      if (done !== null) return done;
    }
    if (!isGroup && member.role === "ctv" && member.status === "active") {
      const t = normalize(text).replace(/^(CAU|DAP AN|CHON)\s+/, "").replace(/[.!,?):\s]+$/g, "").trim();
      // hỏi "lên Elite cần gì" -> tiến độ; hỏi "lên Elite được gì / quyền lợi" -> để AI trả lời quyền lợi
      const asksBenefit = /QUYEN LOI|LOI ICH|DUOC (GI|THEM|HUONG)|THEM GI|HUONG GI|CO GI HON|UU DAI/.test(t);
      if (LEVEL_RE.test(t) || (LEVEL_ASK_RE.test(t) && !asksBenefit && t.split(/\s+/).length <= 12)) return ctx.reply(levels.progressText(member));
      if (QUIZ_GO_RE.test(t) && quiz) {
        const tier = levels.openAttempt(member)?.tier || levels.nextTier(member);
        if (!tier) return ctx.reply(`Dạ anh/chị đã qua hết các bài kiểm tra rồi ạ.\n${levels.progressText(member)}`);
        if (!quiz.enabled(tier)) return ctx.reply(`Dạ bộ câu hỏi bài ${TIER_NAME[tier]} chưa sẵn sàng ạ.`);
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
        if (YES_RE.test(t) && PROOF_CMDS.has(p.action.cmd)) {
          store.pushHistory(key, "user", text);
          return cmdReviewProof(ctx, p.action.args, p.action.cmd === "DUYETANH");
        }
        if (YES_RE.test(t) || (p.action.cmd === "HUY" && YES_CANCEL_RE.test(t))) {
          const bk = booking.route(member.role, p.action.cmd, p.action.args);
          if (!bk) return ctx.reply("Dạ thao tác này không làm được nữa, anh/chị nhắn lại giúp em ạ.");
          store.pushHistory(key, "user", text);
          const replyAndLog = (r) => {
            store.pushHistory(key, "assistant", r);
            store.save();
            return reply(r);
          };
          return bk.fn({ ...ctx, reply: replyAndLog }, p.action.args, [p.action.cmd, ...p.action.args].join(" "));
        }
        if (NO_RE.test(t)) return ctx.reply("Dạ vâng, em chưa làm gì cả ạ.");
      } else if (YES_RE.test(t) || NO_RE.test(t)) {
        return ctx.reply("Dạ đề xuất lúc nãy đã quá 10 phút nên em huỷ, anh/chị nhắn lại giúp em ạ.");
      }
    }

    // tìm lệnh khớp: TOI -> giỏ hàng -> lệnh theo vai
    let run = null;
    let pub = false;
    if (cmd === "TOI" && none(args)) {
      run = () =>
        ctx.reply(
          `${member.name} (#${member.no}) – ${ROLE_LABEL[member.role]}${member.level ? " hạng " + LEVEL_LABEL[member.level] : member.role === "ctv" ? " chưa có hạng" : ""}` +
            (member.role === "ctv" && !member.level && quiz?.enabled() ? `\nGõ LAM BAI để làm bài ${quizSize()} câu lên hạng Connector nhé.` : "")
        );
    } else {
      const bk = booking.route(member.role, cmd, args);
      if (bk && member.role === "ctv" && !member.level && (cmd === "GIU" || cmd === "COC")) {
        run = () => ctx.reply(needLevelMsg());
      } else if (bk) {
        run = async () => {
          await bk.fn(ctx, args, text);
          if (cmd === "GIU") await checkReady(member);
        };
        pub = !bk.priv;
      } else {
        const c = COMMANDS[member.role]?.[cmd];
        if (c && c[0](args, ctx)) run = () => c[1](ctx, args, text);
      }
    }
    if (run) {
      if (isGroup && !pub) return ctx.reply(PRIVATE_NOTE);
      await flushAI(key); // câu thường đang chờ gộp: trả lời trước, giữ đúng thứ tự
      return run();
    }

    if (member.role === "admin") return ctx.reply(HELP.admin);
    // hạng và bài kiểm tra chỉ có ở NMG: người hỗ trợ gõ NH / NÂNG HẠNG / LB… thì nói rõ, chỉ lệnh đúng việc của người hỗ trợ
    if (member.role === "leader" && !isGroup) {
      const t = normalize(text).replace(/[.!,?):\s]+$/g, "").trim();
      if (t === "NH" || LEVEL_RE.test(t) || QUIZ_GO_RE.test(t))
        return ctx.reply("Dạ hạng và bài kiểm tra chỉ dành cho NMG, người hỗ trợ không cần lên hạng ạ.\nAnh/chị gõ CHO để xem NMG nào chưa lên hạng Connector, ẢNH để xem ảnh NMG đang chờ duyệt nhé.");
    }
    return askAIMerged(ctx, text);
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

  // Ảnh NMG gửi (training / bài viết) chờ quá afterMs mà người hỗ trợ chưa duyệt: nhắc người hỗ trợ một lần.
  // Mỗi đội gom thành một tin; ảnh đã nhắc thì không nhắc lại.
  async function remindPendingProofs(afterMs = 30 * 60000) {
    const due = db().proofs.filter((p) => p.status === "pending" && !p.remindedAt && now() - Date.parse(p.createdAt) >= afterMs);
    if (!due.length) return 0;
    const byTeam = new Map();
    for (const p of due) byTeam.set(p.teamId, [...(byTeam.get(p.teamId) || []), p]);
    for (const [teamId, list] of byTeam) {
      const leader = store.member(store.team(teamId)?.leaderKey);
      for (const p of list) p.remindedAt = new Date(now()).toISOString();
      if (!leader) continue;
      const lines = list.map((p) => `• ${p.id} · ${label(store.member(p.memberKey))} · ${KIND_NAME[p.kind]} · gửi lúc ${timeOf(Date.parse(p.createdAt))}`);
      const one = list.length === 1 ? list[0].id : "<mã>";
      await sendTo(
        leader,
        `⏰ Nhắc duyệt ảnh: ${list.length} ảnh NMG gửi đã hơn ${Math.round(afterMs / 60000)} phút đang chờ anh/chị duyệt ạ.\n${lines.join("\n")}\n` +
          `Duyệt: DUYETANH ${one}${list.length > 1 ? " · Duyệt hết: DUYỆT TẤT CẢ" : ""} · Từ chối: TUCHOIANH ${one} <lý do>`
      );
    }
    store.save();
    return due.length;
  }

  // ---------- dọn dữ liệu thử (trang admin) ----------
  // Lưu bản sao những gì sắp xoá vào data/deleted/ để còn khôi phục tay nếu xoá nhầm.
  function snapshot(kind, key, data) {
    try {
      const dir = path.join(path.dirname(store.file), "deleted");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${new Date(now()).toISOString().replace(/[:.]/g, "-")}-${kind}-${String(key).replace(/[^\w-]/g, "_")}.json`);
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
      return path.basename(file);
    } catch (e) {
      logger.error("[core] lưu bản sao trước khi xoá lỗi:", e.message);
      return null;
    }
  }

  // xoá hội thoại của một người (nhật ký + trí nhớ AI), giữ tài khoản
  function clearConversation(key) {
    const m = store.member(key);
    if (!m) return { ok: false, error: "Không có người này" };
    const lines = chatlog ? chatlog.range([key], "0000-00-00") : [];
    const backup = snapshot("hoi-thoai", key, { member: m, chat: lines, history: db().history[key] || [] });
    const removed = chatlog ? chatlog.removeKey(key) : 0;
    delete db().history[key];
    pending.delete(key);
    store.save();
    return { ok: true, removed, backup };
  }

  // xoá hẳn một tài khoản và mọi dữ liệu của người đó (booking, bài kiểm tra, ảnh, câu hỏi, hội thoại)
  function removeMember(key) {
    const m = store.member(key);
    if (!m) return { ok: false, error: "Không có người này" };
    const team = m.role === "leader" ? store.teamOfLeader(key) : null;
    if (team) {
      const left = db().members.filter((x) => x.role === "ctv" && x.teamId === team.id && x.status !== "rejected");
      if (left.length) return { ok: false, error: `${store.teamTitle(team)} còn ${left.length} NMG. Xoá hoặc chuyển các NMG đó trước rồi mới xoá người hỗ trợ.` };
    }
    const mine = (list, field = "memberKey") => (list || []).filter((x) => x[field] === key);
    const bookings = mine(db().bookings, "ctvKey");
    const bkIds = new Set(bookings.map((b) => b.id));
    const proofs = mine(db().proofs);
    const data = {
      member: m,
      team,
      bookings,
      commissions: (db().commissions || []).filter((c) => c.ctvKey === key || bkIds.has(c.bookingId)),
      quizAttempts: mine(db().quizAttempts),
      proofs,
      questions: mine(db().questions, "fromKey"),
      nmg: nmg.removeOf(key),
      history: db().history[key] || [],
      chat: chatlog ? chatlog.range([key], "0000-00-00") : [],
    };
    const backup = snapshot("tai-khoan", key, data);
    // phiên VÀO đang mở với người này: đóng lặng lẽ
    const r = relays.get(key);
    if (r) {
      relays.delete(r.staffKey);
      relays.delete(r.targetKey);
      db().relays = (db().relays || []).filter((x) => x !== r);
    }
    pending.delete(key);
    guestReplied.delete(key);
    guestMissed.delete(key);
    db().bookings = db().bookings.filter((b) => !bkIds.has(b.id));
    for (const b of bookings) booking.syncUnit(b.unitCode); // căn đang giữ trở lại giỏ hàng
    db().commissions = (db().commissions || []).filter((c) => !data.commissions.includes(c));
    db().quizAttempts = (db().quizAttempts || []).filter((a) => a.memberKey !== key);
    for (const p of proofs) fs.rmSync(levels.proofFile(p), { force: true });
    db().proofs = (db().proofs || []).filter((p) => p.memberKey !== key);
    db().questions = db().questions.filter((q) => q.fromKey !== key);
    db().admins = db().admins.filter((k) => k !== key);
    delete db().history[key];
    if (team) db().teams = db().teams.filter((t) => t.id !== team.id);
    db().members = db().members.filter((x) => x.key !== key);
    const removedChat = chatlog ? chatlog.removeKey(key) : 0;
    store.save();
    return { ok: true, name: m.name, team: team?.name || null, bookings: bookings.length, chat: removedChat, backup };
  }

  // ---------- admin tạo người hỗ trợ bằng số Zalo (không cần mã mời, không tự nhắn cho người đó) ----------
  async function findZalo(phone) {
    const p = String(phone || "").replace(/[\s.\-()]/g, "").replace(/^\+?84(?=\d{9}$)/, "0");
    if (!/^0\d{9}$/.test(p)) return { ok: false, error: "Số điện thoại chưa đúng (10 số, bắt đầu bằng 0)" };
    const ad = adapters.zalo;
    if (typeof ad?.findByPhone !== "function") return { ok: false, error: "Zalo chưa kết nối" };
    let u;
    try {
      u = await ad.findByPhone(p);
    } catch (e) {
      return { ok: false, error: `Zalo báo lỗi: ${e.message}` };
    }
    if (!u) return { ok: false, error: "Không tìm thấy tài khoản Zalo (chưa đăng ký, hoặc đã tắt cho tìm bằng số điện thoại)" };
    const m = store.member(keyOf("zalo", u.userId));
    return { ok: true, phone: p, ...u, member: m ? { no: m.no, name: m.name, role: m.role, status: m.status, team: store.team(m.teamId)?.name || null } : null };
  }

  async function createLeader({ phone, userId, name = "", teamName = "" }) {
    const u = await findZalo(phone);
    if (!u.ok) return u;
    if (String(userId || "") !== u.userId) return { ok: false, error: "Chưa xác nhận đúng tài khoản Zalo của số này" };
    let m = store.member(keyOf("zalo", u.userId));
    if (m) return { ok: false, error: `Người này đã có trong hệ thống: #${m.no} ${m.name}` };
    const leaderName = String(name).trim() || u.name || "Người hỗ trợ";
    const teamNo = store.next("team");
    const team = { id: `T${teamNo}`, code: newTeamCode(teamNo), name: String(teamName).trim() || `Người hỗ trợ ${leaderName}`, leaderKey: keyOf("zalo", u.userId), createdAt: new Date(now()).toISOString() };
    db().teams.push(team);
    m = createMember({ channel: "zalo", userId: u.userId, name: leaderName, phone: u.phone, role: "leader", teamId: team.id });
    if (u.gender) Object.assign(m, { gender: u.gender, genderSource: "zalo", genderTried: true });
    store.save();
    return { ok: true, no: m.no, name: m.name, team: { id: team.id, code: team.code, name: store.teamTitle(team) }, links: inviteLinks(team) };
  }

  // lời chào kèm ảnh QR cho người hỗ trợ tạo bằng số Zalo: admin bấm mới gửi, mỗi người một lần, báo lại kết quả thật
  async function welcomeLeader(key) {
    const m = store.member(key);
    const team = m?.role === "leader" ? store.teamOfLeader(key) : null;
    if (!team) return { ok: false, error: "Không có người hỗ trợ này" };
    if (m.welcomedAt) return { ok: false, error: "Đã gửi lời chào cho người này rồi" };
    const l = inviteLinks(team);
    const ad = adapters[m.channel];
    if (!l || typeof ad?.sendImageNow !== "function") return { ok: false, error: "Chưa có link mời hoặc Zalo chưa kết nối" };
    const text = `Chào người hỗ trợ ${m.name}! Mã của anh/chị là ${team.code}.\nAnh/chị gửi mã QR này cho NMG để đăng ký. Gõ HƯỚNG DẪN để xem các lệnh của người hỗ trợ ạ.`;
    m.welcomedAt = new Date(now()).toISOString(); // ghi trước khi gửi: bấm hai lần liền cũng chỉ gửi một tin
    try {
      await ad.sendImageNow(m.userId, { ...qrPng(l.page), filename: `qr-${team.code}.png` }, text);
    } catch (e) {
      delete m.welcomedAt;
      return { ok: false, error: `Zalo không nhận tin: ${e.message}` };
    }
    store.save();
    logChat(m.key, "note", `[ảnh mã QR ${team.code}] ${text}`);
    return { ok: true, name: m.name, text };
  }

  // Dữ liệu thử (giả): 1 admin, 4 đội, 13 NMG (1 chờ duyệt), 36 căn, booking ở đủ trạng thái.
  // Giữ đúng yêu cầu ban đầu: NMG 1 thuộc đội 1; NMG 2, 3 thuộc đội 2.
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

  // giỏ hàng cho trang quản trị
  const catalogAdmin = {
    owned: () => !!db().catalogOwned,
    hasWebapp: () => !!catalog,
    own: async () => {
      if (catalog && !db().catalogOwned) await syncCatalog(); // lấy bản mới nhất lần cuối
      booking.ownCatalog();
    },
    upsertProject: booking.upsertProject,
    upsertUnit: booking.upsertUnit,
    deleteUnit: booking.deleteUnit,
    importUnits: booking.importUnits,
    usedSlots: booking.usedSlots,
    depositOf: booking.depositOf,
  };

  return { handle, catalogAdmin, levels, nmg, nmgTick: nmg.tick, clearConversation, removeMember, findZalo, createLeader, welcomeLeader, remindOpenQuestions, remindPendingProofs, expireHolds: booking.expireHolds, expireRelays, syncCatalog, monthlyEliteCheck, seedDemo, bankMessage, adapters };
}
