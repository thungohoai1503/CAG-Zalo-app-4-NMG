// HẠNG NMG theo SSOT "Lộ trình NMG và cơ chế độc quyền Villa Ny'ah" (18/12/2026): M1, M2, M3.
// Trong mã và dữ liệu, M1 / M2 / M3 lưu bằng khoá cũ connector / partner / elite; chữ gửi ra luôn lấy từ LEVEL_NAME.
//  - M1: hiểu cơ bản (bài cơ bản) + tham gia huấn luyện + đăng 1 tin; ảnh được duyệt đủ thì tự lên. Mục tiêu 200 người
//  - M2: bài cao cấp + có bài đăng trong tuần + 2 khách quan tâm trong 30 ngày, NGƯỜI HỖ TRỢ DUYỆT, tối đa 65 người
//  - M3: bài chuyên sâu + 4 bài đăng trong tháng + 2 lượt khách tham quan trong 30 ngày, NGƯỜI HỖ TRỢ DUYỆT, tối đa 24 người
//  - Đầu tháng: M3 nào tháng trước chưa đủ 4 bài được duyệt thì về M2; duyệt muộn đủ bài tháng đó thì trả lại M3
// Xuống hạng chỉ do xét M3 đầu tháng.
import fs from "node:fs";
import path from "node:path";

export const ELITE_POSTS_PER_MONTH = 4;
export const LEVEL_LIMIT = { connector: 200, partner: 65, elite: 24 }; // M1 200 là mục tiêu, không chặn
export const PARTNER_LEADS = 2;
export const ELITE_VISITS = 2;
const DAY = 24 * 3600 * 1000;
export const RANK = { connector: 1, partner: 2, elite: 3 };
export const LEVEL_NAME = { connector: "M1", partner: "M2", elite: "M3" };
export const TIER_NAME = { basic: "cơ bản", advanced: "cao cấp", expert: "chuyên sâu" };
export const KIND_NAME = { training: "ảnh tham gia training", post: "ảnh báo cáo bài viết", visit: "ảnh khách tham quan" };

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
  const hasPost = (key) => proofs().some((p) => p.memberKey === key && p.kind === "post" && p.status === "approved");
  // về M2 đầu tháng này vì tháng trước chưa đủ bài -> duyệt muộn đủ bài tháng đó thì được trả lại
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
    // điểm của trợ lý: mỗi NMG lên một mức lần đầu là 1 điểm (xuống rồi lên lại không tính thêm)
    if (up) (m.reached ||= {})[level] ||= stamp();
    return { up, level, reason };
  }

  // xét lên hạng theo điều kiện hiện có; trả { up, level, reason } khi đổi hạng
  function recalc(m) {
    if (m.role !== "ctv" || m.status !== "active") return null;
    if (!m.level) return missing(m).length ? null : setLevel(m, "connector", "Đã hiểu cơ bản, tham gia huấn luyện và đăng tin Villa Ny'ah");
    if (restorable(m) && m.expertPassedAt && approvedPosts(m.key, m.eliteLostMonth) >= ELITE_POSTS_PER_MONTH) {
      const r = setLevel(m, "elite", `Bài viết tháng ${monthLabel(m.eliteLostMonth)} được duyệt muộn, đủ ${ELITE_POSTS_PER_MONTH} bài, trả lại hạng M3`);
      m.eliteLostMonth = null;
      return r;
    }
    return null;
  }

  // ---------- điều kiện lên từng hạng (M1 tự lên; M2, M3 người hỗ trợ duyệt) ----------
  const within = (iso, days) => now() - Date.parse(iso) <= days * DAY;
  const approved = (key, kind, days) => proofs().filter((p) => p.memberKey === key && p.kind === kind && p.status === "approved" && within(p.createdAt, days)).length;
  // khách quan tâm 30 ngày gần nhất: khách NMG tự ghi (KH) và khách đã giữ chỗ, mỗi số điện thoại tính một lần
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
    if (!m.level) {
      const tr = hasTraining(m.key), wait = hasTraining(m.key, "pending"), post = hasPost(m.key);
      const postWait = proofs().some((p) => p.memberKey === m.key && p.kind === "post" && p.status === "pending");
      return [
        { id: "quiz", ok: !!m.basicPassedAt, text: `Bài cơ bản ${quiz?.size?.("basic") || 5} câu (sai được chọn lại): ${quizNote(m, "basic")}` },
        { id: "training", ok: tr, text: `Ảnh tham gia training: ${tr ? "đã duyệt" : wait ? "đang chờ người hỗ trợ duyệt" : "chưa gửi"}` },
        { id: "post", ok: post, text: `Ảnh 1 tin đăng về Villa Ny'ah: ${post ? "đã duyệt" : postWait ? "đang chờ người hỗ trợ duyệt" : "chưa gửi"}` },
      ];
    }
    if (target === "partner") {
      const posts = approved(m.key, "post", 7), kh = interested(m.key);
      return [
        { id: "quiz", ok: !!m.advancedPassedAt, text: `Bài cao cấp ${n("advanced")} câu (sai được chọn lại): ${quizNote(m, "advanced")}` },
        { id: "post", ok: posts >= 1, text: `Bài đăng Villa Ny'ah được duyệt trong 7 ngày qua: ${posts}/1` },
        { id: "leads", ok: kh >= PARTNER_LEADS, text: `Khách quan tâm trong 30 ngày qua: ${kh}/${PARTNER_LEADS}` },
      ];
    }
    if (target === "elite") {
      const month = monthKey(now()), posts = approvedPosts(m.key), wait = pendingPosts(m.key, month), v = approved(m.key, "visit", 30);
      return [
        { id: "quiz", ok: !!m.expertPassedAt, text: `Bài chuyên sâu ${n("expert")} câu (sai được chọn lại): ${quizNote(m, "expert")}` },
        { id: "post", ok: posts >= ELITE_POSTS_PER_MONTH, text: `Bài viết được duyệt tháng ${monthLabel(month)}: ${posts}/${ELITE_POSTS_PER_MONTH}${wait ? ` (còn ${wait} bài chờ duyệt)` : ""}` },
        { id: "visit", ok: v >= ELITE_VISITS, text: `Lượt khách tham quan trong 30 ngày qua: ${v}/${ELITE_VISITS}` },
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
  // người hỗ trợ duyệt lên hạng: trả { change } hoặc { error: 'top' | 'missing' | 'full', target }
  function promote(m) {
    const target = nextLevel(m);
    if (!target) return { error: "top" };
    if (!readyFor(m)) return { error: "missing", target };
    if (countLevel(target) >= LEVEL_LIMIT[target]) return { error: "full", target };
    return { target, change: setLevel(m, target, "Người hỗ trợ đã duyệt") };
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
    quiz: "Bài kiểm tra: nhắn em làm bài là có câu hỏi ngay.",
    training: "Training: gửi ảnh vào đây.",
    post: 'Bài đăng: gửi ảnh chụp kèm chữ "bài viết".',
    leads: "Khách quan tâm: nhắn em tên và SĐT khách.",
    visit: 'Khách tham quan: gửi ảnh kèm chữ "khách tham quan", tên và SĐT khách.',
  };
  // tiến độ lên hạng kế tiếp, để trả lời "NÂNG HẠNG"
  function progressText(m) {
    const head = `Hạng hiện tại của anh/chị: ${m.level ? LEVEL_NAME[m.level] : "chưa có hạng"}.`;
    if (!m.level) {
      const list = conditions(m), left = list.filter((c) => !c.ok);
      return `${head}\nĐể lên M1 (giữ chỗ cho khách, nhận phí NMG) cần đủ ${list.length} việc:\n${list.map((c) => `${c.ok ? "✅" : "•"} ${c.text}`).join("\n")}\n${left[0]?.id === "quiz" ? "Mình làm bài luôn nha anh/chị?" : left.map((c) => HOW[c.id]).join("\n")}`;
    }
    const target = nextLevel(m);
    if (!target) {
      const month = monthKey(now());
      return `${head} Đây là hạng cao nhất rồi ạ 🎉\nĐể giữ M3, mỗi tháng cần đủ ${ELITE_POSTS_PER_MONTH} bài viết được duyệt. Tháng ${monthLabel(month)}: ${approvedPosts(m.key)}/${ELITE_POSTS_PER_MONTH}. Anh/chị gửi ảnh chụp bài viết vào khung chat này nhé.`;
    }
    if (readyFor(m)) return `${head}\nAnh/chị đã đủ điều kiện lên ${LEVEL_NAME[target]}, đang chờ người hỗ trợ duyệt ạ.`;
    const list = conditions(m);
    return `${head}\nĐể lên ${LEVEL_NAME[target]} cần đủ ${list.length} việc, rồi người hỗ trợ duyệt:\n${list.map((c) => `${c.ok ? "✅" : "•"} ${c.text}`).join("\n")}\n\nCách làm:\n${list.filter((c) => !c.ok).map((c) => `• ${HOW[c.id]}`).join("\n")}`;
  }

  // ---------- ảnh NMG gửi (training / bài viết) ----------
  // kind theo chữ kèm ảnh; không có chữ thì người chưa có hạng, chưa gửi ảnh training -> training, còn lại -> bài viết
  function proofKind(m, caption = "") {
    const c = String(caption).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase();
    if (/TRAINING|DAO TAO|TAP HUAN|HUAN LUYEN/.test(c)) return "training";
    if (/BAI VIET|BAI DANG|DANG TIN|BAO CAO|\bPOST\b/.test(c)) return "post";
    if (/THAM QUAN|SA BAN|XEM (DU AN|NHA MAU)|\bKHACH\b/.test(c)) return "visit";
    if (!m.level && !hasTraining(m.key) && !hasTraining(m.key, "pending")) return "training";
    return "post";
  }

  // kiểm tra trước khi nhận ảnh; trả câu báo nếu không nhận
  function proofBlock(m, kind) {
    if (!m.level && kind === "visit") return "need_m1";
    if (kind === "training" && hasTraining(m.key)) return "training_done";
    if (kind === "training" && hasTraining(m.key, "pending")) return "training_pending";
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

  // người hỗ trợ duyệt / từ chối; trả { p, change } (change: đổi hạng nếu có)
  function review(p, reviewer, approve, note = "") {
    Object.assign(p, { status: approve ? "approved" : "rejected", reviewerKey: reviewer.key, reviewNote: note || "", reviewedAt: stamp() });
    const m = store.member(p.memberKey);
    return { p, m, change: approve && m ? recalc(m) : null };
  }

  // đầu mỗi tháng: M3 nào tháng trước chưa đủ bài được duyệt -> về M2. Trả danh sách người bị hạ.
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
        (waiting ? `. Còn ${waiting} bài của tháng đó đang chờ duyệt, người hỗ trợ duyệt đủ ${ELITE_POSTS_PER_MONTH} bài thì tự trả lại M3` : "");
      setLevel(m, "partner", reason);
      m.eliteLostMonth = prev;
      out.push({ m, reason });
    }
    db().eliteCheckedMonth = cur;
    return out;
  }

  // { total, month, connector, partner, elite }: số lần NMG bước lên một mức nhờ tự đủ điều kiện
  function points() {
    const out = { total: 0, month: 0, connector: 0, partner: 0, elite: 0 };
    for (const m of db().members.filter((x) => x.role === "ctv"))
      for (const [level, at] of Object.entries(m.reached || {})) {
        out.total++;
        out[level]++;
        if (monthKey(at) === monthKey(now())) out.month++;
      }
    return out;
  }

  return { points, conditions, missing, readyFor, promote, countLevel, nextTier, openAttempt, passQuiz, recalc, progressText, proofKind, proofBlock, saveProof, proof, proofFile, pendingProofs, review, monthlyEliteCheck, approvedPosts };
}
