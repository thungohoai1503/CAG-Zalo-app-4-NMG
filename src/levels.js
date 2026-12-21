// HẠNG CTV theo lộ trình NMG của Villa Ny'ah (Tablen 19/12/2026; Connector = M1, Partner = M2, Elite = M3):
//  - Connector: trả lời đúng 5 câu quy trình, lên ngay
//  - Partner:   bài cao cấp + ảnh huấn luyện + có bài đăng trong tuần + 2 khách quan tâm trong 30 ngày, ĐỘI TRƯỞNG DUYỆT, tối đa 65 người
//  - Elite:     bài chuyên sâu + 4 bài đăng trong tháng + 2 lượt khách tham quan trong 30 ngày, ĐỘI TRƯỞNG DUYỆT, tối đa 24 người
//  - Đầu tháng: Elite nào tháng trước chưa đủ 4 bài được duyệt thì về Partner; đội trưởng duyệt muộn đủ bài tháng đó thì trả lại Elite
// Xuống hạng chỉ do xét Elite đầu tháng.
import fs from "node:fs";
import path from "node:path";

export const ELITE_POSTS_PER_MONTH = 4;
export const LEVEL_LIMIT = { connector: 200, partner: 65, elite: 24 }; // Connector 200 là mục tiêu, không chặn
export const PARTNER_LEADS = 2;
export const ELITE_VISITS = 2;
const DAY = 24 * 3600 * 1000;
export const RANK = { connector: 1, partner: 2, elite: 3 };
export const LEVEL_NAME = { connector: "Connector", partner: "Partner", elite: "Elite" };
export const TIER_NAME = { basic: "cơ bản", advanced: "cao cấp", expert: "chuyên sâu" };
export const KIND_NAME = { training: "ảnh tham gia training", post: "ảnh báo cáo bài viết", kickoff: "ảnh tin check-in kick-off", visit: "ảnh khách tham quan" };

// tháng theo giờ Việt Nam: "2026-11"
export const monthKey = (t) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
};
const prevMonth = (key) => {
  const [y, m] = key.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const monthLabel = (key) => key.split("-").reverse().join("/");
const rank = (m) => RANK[m?.level] || 0;

export function createLevels({ store, quiz, dir, now = () => Date.now() }) {
  const db = () => store.db;
  const proofs = () => (db().proofs ||= []);
  const stamp = () => new Date(now()).toISOString();

  const approvedPosts = (key, month = monthKey(now())) =>
    proofs().filter((p) => p.memberKey === key && p.kind === "post" && p.status === "approved" && monthKey(p.createdAt) === month).length;
  const pendingPosts = (key, month) => proofs().filter((p) => p.memberKey === key && p.kind === "post" && p.status === "pending" && monthKey(p.createdAt) === month).length;
  const hasTraining = (key, status = "approved") => proofs().some((p) => p.memberKey === key && p.kind === "training" && p.status === status);
  // về Partner đầu tháng này vì tháng trước chưa đủ bài -> duyệt muộn đủ bài tháng đó thì được trả lại
  const restorable = (m) => m.level === "partner" && m.eliteLostMonth && m.eliteLostMonth === prevMonth(monthKey(now()));

  // bài kiểm tra kế tiếp cần làm (null = không còn bài nào)
  function nextTier(m) {
    if (!m.level && !m.basicPassedAt) return "basic";
    if (rank(m) >= 1 && !m.advancedPassedAt) return "advanced";
    if (rank(m) >= 2 && !m.expertPassedAt) return "expert";
    return null;
  }
  // lượt đang làm dở (bất kỳ cấp nào)
  const openAttempt = (m) => ["basic", "advanced", "expert"].map((t) => quiz?.current(m.key, t)).find(Boolean) || null;

  function setLevel(m, level, reason) {
    const up = (RANK[level] || 0) > rank(m);
    Object.assign(m, { level, levelChangedAt: stamp(), readyFor: null });
    return { up, level, reason };
  }

  // xét lên hạng theo điều kiện hiện có; trả { up, level, reason } khi đổi hạng
  function recalc(m) {
    if (m.role !== "ctv" || m.status !== "active") return null;
    if (!m.basicPassedAt && !m.level) return null;
    if (!m.level) return setLevel(m, "connector", "Đã vượt bài kiểm tra cơ bản");
    if (restorable(m) && m.expertPassedAt && approvedPosts(m.key, m.eliteLostMonth) >= ELITE_POSTS_PER_MONTH) {
      const r = setLevel(m, "elite", `Bài viết tháng ${monthLabel(m.eliteLostMonth)} được duyệt muộn, đủ ${ELITE_POSTS_PER_MONTH} bài, trả lại hạng Elite`);
      m.eliteLostMonth = null;
      return r;
    }
    return null;
  }

  // ---------- điều kiện lên Partner / Elite (đội trưởng duyệt) ----------
  const within = (iso, days) => now() - Date.parse(iso) <= days * DAY;
  const approved = (key, kind, days) => proofs().filter((p) => p.memberKey === key && p.kind === kind && p.status === "approved" && within(p.createdAt, days)).length;
  // khách quan tâm 30 ngày gần nhất: khách CTV tự ghi (KH) và khách đã giữ chỗ, mỗi số điện thoại tính một lần
  const interested = (key) => new Set([
    ...(db().leads || []).filter((l) => l.memberKey === key && l.source === "self" && within(l.createdAt, 30)).map((l) => l.phone),
    ...db().bookings.filter((b) => b.ctvKey === key && within(b.createdAt, 30)).map((b) => b.customerPhone),
  ]).size;
  const nextLevel = (m) => (m.level === "connector" ? "partner" : m.level === "partner" ? "elite" : null);
  function quizNote(m, tier) {
    if (m[{ basic: "basicPassedAt", advanced: "advancedPassedAt", expert: "expertPassedAt" }[tier]]) return "đã qua";
    const s = quiz?.summary(m.key, tier) || {};
    return s.doing ? `đang làm (câu ${s.doing.answers.length + 1}/${s.doing.ids.length})` : "chưa làm";
  }
  // [{ id, ok, text }] của hạng kế tiếp
  function conditions(m) {
    const target = nextLevel(m);
    const n = (tier) => quiz?.size?.(tier) || 10;
    if (target === "partner") {
      const tr = hasTraining(m.key), wait = hasTraining(m.key, "pending");
      const posts = approved(m.key, "post", 7), kh = interested(m.key);
      return [
        { id: "quiz", ok: !!m.advancedPassedAt, text: `Bài kiểm tra cao cấp ${n("advanced")} câu (sai được chọn lại): ${quizNote(m, "advanced")}` },
        { id: "training", ok: tr, text: `Ảnh tham gia training được đội trưởng duyệt: ${tr ? "đã duyệt" : wait ? "đang chờ đội trưởng duyệt" : "chưa gửi"}` },
        { id: "post", ok: posts >= 1, text: `Đăng tin Villa Ny'ah mỗi tuần, có bài được duyệt trong 7 ngày gần đây: ${posts}/1` },
        { id: "leads", ok: kh >= PARTNER_LEADS, text: `Khách quan tâm trong 30 ngày gần đây: ${kh}/${PARTNER_LEADS}` },
      ];
    }
    if (target === "elite") {
      const month = monthKey(now()), posts = approvedPosts(m.key), wait = pendingPosts(m.key, month), v = approved(m.key, "visit", 30);
      return [
        { id: "quiz", ok: !!m.expertPassedAt, text: `Bài kiểm tra chuyên sâu ${n("expert")} câu (sai được chọn lại): ${quizNote(m, "expert")}` },
        { id: "post", ok: posts >= ELITE_POSTS_PER_MONTH, text: `Bài viết được đội trưởng duyệt trong tháng ${monthLabel(month)}: ${posts}/${ELITE_POSTS_PER_MONTH}${wait ? ` (còn ${wait} bài chờ duyệt)` : ""}` },
        { id: "visit", ok: v >= ELITE_VISITS, text: `Lượt khách tham quan được duyệt trong 30 ngày gần đây: ${v}/${ELITE_VISITS}` },
      ];
    }
    return [];
  }
  const missing = (m) => conditions(m).filter((c) => !c.ok);
  // hạng đã đủ điều kiện mà chưa được duyệt (null = chưa đủ). Đã báo đủ một lần thì giữ, không mất vì qua tuần mới.
  const readyFor = (m) => {
    const t = m.role === "ctv" && m.status === "active" ? nextLevel(m) : null;
    return t && (m.readyFor === t || !missing(m).length) ? t : null;
  };
  const countLevel = (level) => db().members.filter((m) => m.role === "ctv" && m.status === "active" && m.level === level).length;
  // đội trưởng duyệt lên hạng: trả { change } hoặc { error: 'top' | 'missing' | 'full', target }
  function promote(m) {
    const target = nextLevel(m);
    if (!target) return { error: "top" };
    if (!readyFor(m)) return { error: "missing", target };
    if (countLevel(target) >= LEVEL_LIMIT[target]) return { error: "full", target };
    return { target, change: setLevel(m, target, "Đội trưởng đã duyệt") };
  }

  // ghi điểm bài kiểm tra đạt
  function passQuiz(m, tier) {
    const col = { basic: "basicPassedAt", advanced: "advancedPassedAt", expert: "expertPassedAt" }[tier];
    if (!m[col]) m[col] = stamp();
    if (tier === "basic") m.status = "active";
    return recalc(m);
  }

  // cách làm từng việc còn thiếu
  const HOW = {
    quiz: "Gõ LAM BAI để làm bài.",
    training: "Ảnh training anh/chị gửi thẳng vào khung chat này.",
    post: 'Bài đăng: gửi ảnh chụp kèm chữ "bài viết".',
    leads: "Có khách quan tâm: gõ KH <tên khách> <SĐT>.",
    visit: 'Đưa khách xuống dự án: gửi ảnh kèm chữ "khách tham quan <tên khách> <SĐT>".',
  };
  // tiến độ lên hạng kế tiếp, để trả lời "NÂNG HẠNG"
  function progressText(m) {
    const head = `Hạng hiện tại của anh/chị: ${m.level ? LEVEL_NAME[m.level] : "chưa có hạng"}.`;
    if (!m.level) return `${head}\nĐể lên Connector (giữ chỗ cho khách, nhận hoa hồng):\n• Bài kiểm tra cơ bản ${quiz?.size?.("basic") || 5} câu (sai được chọn lại): ${quizNote(m, "basic")}\nGõ LAM BAI để bắt đầu nhé.`;
    const target = nextLevel(m);
    if (!target) {
      const month = monthKey(now());
      return `${head} Đây là hạng cao nhất rồi ạ 🎉\nĐể giữ Elite, mỗi tháng cần đủ ${ELITE_POSTS_PER_MONTH} bài viết được duyệt. Tháng ${monthLabel(month)}: ${approvedPosts(m.key)}/${ELITE_POSTS_PER_MONTH}. Anh/chị gửi ảnh chụp bài viết vào khung chat này nhé.`;
    }
    if (readyFor(m)) return `${head}\nAnh/chị đã đủ điều kiện lên ${LEVEL_NAME[target]}, đang chờ đội trưởng duyệt ạ.`;
    const list = conditions(m);
    return `${head}\nĐể lên ${LEVEL_NAME[target]} cần đủ ${list.length} điều kiện, rồi đội trưởng duyệt:\n${list.map((c) => `${c.ok ? "✅" : "•"} ${c.text}`).join("\n")}\n${list.filter((c) => !c.ok).map((c) => HOW[c.id]).join("\n")}`;
  }

  // ---------- ảnh CTV gửi (training / bài viết) ----------
  // kind theo chữ kèm ảnh; không có chữ thì Connector chưa duyệt training -> training, còn lại -> bài viết
  function proofKind(m, caption = "") {
    const c = String(caption).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase();
    if (/KICK ?-?OFF|500 ?K\b/.test(c)) return "kickoff";
    if (/TRAINING|DAO TAO|TAP HUAN|HUAN LUYEN/.test(c)) return "training";
    if (/BAI VIET|BAI DANG|DANG TIN|BAO CAO|\bPOST\b/.test(c)) return "post";
    if (/THAM QUAN|SA BAN|XEM (DU AN|NHA MAU)|\bKHACH\b/.test(c)) return "visit";
    if (/CHECK ?-?IN|SU KIEN/.test(c)) return "kickoff";
    if (!m.level) return null;
    return rank(m) === 1 && !hasTraining(m.key) ? "training" : "post";
  }

  // kiểm tra trước khi nhận ảnh; trả câu báo nếu không nhận
  function proofBlock(m, kind) {
    if (!m.level) return "need_connector";
    if (kind === "training" && hasTraining(m.key)) return "training_done";
    if (kind === "training" && hasTraining(m.key, "pending")) return "training_pending";
    if (kind === "kickoff" && proofs().some((p) => p.memberKey === m.key && p.kind === "kickoff" && p.status !== "rejected")) return "kickoff_done";
    return null;
  }

  function saveProof(m, kind, image, note = "", extra = {}) {
    const id = `A${store.next("proof")}`;
    const ext = /png/i.test(image.mime || image.filename || "") ? "png" : "jpg";
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.${ext}`);
    fs.writeFileSync(file, image.data);
    const p = { id, memberKey: m.key, teamId: m.teamId, kind, file: path.basename(file), note: note || "", ...extra, status: "pending", reviewerKey: null, reviewNote: "", createdAt: stamp(), reviewedAt: null };
    proofs().push(p);
    return p;
  }
  const proof = (id) => proofs().find((p) => p.id.toUpperCase() === String(id || "").toUpperCase());
  const proofFile = (p) => path.join(dir, p.file);
  const pendingProofs = (teamId) => proofs().filter((p) => p.status === "pending" && p.teamId === teamId);

  // đội trưởng duyệt / từ chối; trả { p, change } (change: đổi hạng nếu có)
  function review(p, reviewer, approve, note = "") {
    Object.assign(p, { status: approve ? "approved" : "rejected", reviewerKey: reviewer.key, reviewNote: note || "", reviewedAt: stamp() });
    const m = store.member(p.memberKey);
    return { p, m, change: approve && m ? recalc(m) : null };
  }

  // đầu mỗi tháng: Elite nào tháng trước chưa đủ bài được duyệt -> về Partner. Trả danh sách người bị hạ.
  function monthlyEliteCheck() {
    const cur = monthKey(now());
    if (db().eliteCheckedMonth === cur) return [];
    const prev = prevMonth(cur);
    const out = [];
    for (const m of db().members.filter((x) => x.role === "ctv" && x.level === "elite")) {
      if (m.levelChangedAt && monthKey(m.levelChangedAt) === cur) continue; // mới lên trong tháng này
      const n = approvedPosts(m.key, prev);
      if (n >= ELITE_POSTS_PER_MONTH) continue;
      const waiting = pendingPosts(m.key, prev);
      const reason =
        `Tháng ${monthLabel(prev)} chỉ có ${n}/${ELITE_POSTS_PER_MONTH} bài viết được duyệt` +
        (waiting ? `. Còn ${waiting} bài của tháng đó đang chờ duyệt, đội trưởng duyệt đủ ${ELITE_POSTS_PER_MONTH} bài thì tự trả lại Elite` : "");
      setLevel(m, "partner", reason);
      m.eliteLostMonth = prev;
      out.push({ m, reason });
    }
    db().eliteCheckedMonth = cur;
    return out;
  }

  return { conditions, missing, readyFor, promote, countLevel, nextTier, openAttempt, passQuiz, recalc, progressText, proofKind, proofBlock, saveProof, proof, proofFile, pendingProofs, review, monthlyEliteCheck, approvedPosts };
}
