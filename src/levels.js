// HẠNG CTV qua chat, cùng luật web app booking (server/levels.js):
//  - Connector: vượt bài cơ bản (10 câu, đúng >= 9)
//  - Partner:   là Connector + vượt bài cao cấp + ảnh tham gia training được đội trưởng duyệt
//  - Elite:     là Partner + vượt bài chuyên sâu + đủ 4 bài viết được duyệt trong tháng
//  - Đầu tháng: Elite nào tháng trước chưa đủ 4 bài được duyệt thì về Partner; đội trưởng duyệt muộn đủ bài tháng đó thì trả lại Elite
// Chỉ tự LÊN hạng; xuống hạng chỉ do xét Elite đầu tháng.
import fs from "node:fs";
import path from "node:path";

export const ELITE_POSTS_PER_MONTH = 4;
export const RANK = { connector: 1, partner: 2, elite: 3 };
export const LEVEL_NAME = { connector: "Connector", partner: "Partner", elite: "Elite" };
export const TIER_NAME = { basic: "cơ bản", advanced: "cao cấp", expert: "chuyên sâu" };
export const KIND_NAME = { training: "ảnh tham gia training", post: "ảnh báo cáo bài viết" };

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
    Object.assign(m, { level, levelChangedAt: stamp() });
    return { up, level, reason };
  }

  // xét lên hạng theo điều kiện hiện có; trả { up, level, reason } khi đổi hạng
  function recalc(m) {
    if (m.role !== "ctv" || m.status !== "active") return null;
    if (!m.basicPassedAt && !m.level) return null;
    let target = m.level && rank(m) > 1 ? m.level : "connector";
    if (m.advancedPassedAt && hasTraining(m.key) && (RANK[target] || 0) < 2) target = "partner";
    let restored = false;
    if (target === "partner" && m.expertPassedAt) {
      if (approvedPosts(m.key) >= ELITE_POSTS_PER_MONTH) target = "elite";
      else if (restorable(m) && approvedPosts(m.key, m.eliteLostMonth) >= ELITE_POSTS_PER_MONTH) {
        target = "elite";
        restored = true;
      }
    }
    if ((RANK[target] || 0) <= rank(m)) return null;
    const reason = restored
      ? `Bài viết tháng ${monthLabel(m.eliteLostMonth)} được duyệt muộn, đủ ${ELITE_POSTS_PER_MONTH} bài, trả lại hạng Elite`
      : { connector: "Đã vượt bài kiểm tra cơ bản", partner: "Đã vượt bài cao cấp và được duyệt ảnh tham gia training", elite: `Đã vượt bài chuyên sâu và có ${ELITE_POSTS_PER_MONTH} bài viết được duyệt trong tháng` }[target];
    const r = setLevel(m, target, reason);
    if (target === "elite") m.eliteLostMonth = null;
    return r;
  }

  // ghi điểm bài kiểm tra đạt
  function passQuiz(m, tier) {
    const col = { basic: "basicPassedAt", advanced: "advancedPassedAt", expert: "expertPassedAt" }[tier];
    if (!m[col]) m[col] = stamp();
    if (tier === "basic") m.status = "active";
    return recalc(m);
  }

  // tiến độ lên hạng kế tiếp, để trả lời "NÂNG HẠNG"
  function progressText(m) {
    const q = (tier) => {
      const s = quiz?.summary(m.key, tier) || {};
      if (m[{ basic: "basicPassedAt", advanced: "advancedPassedAt", expert: "expertPassedAt" }[tier]]) return "✅ đã qua";
      if (s.doing) return `đang làm (câu ${s.doing.answers.length + 1}/${s.doing.ids.length})`;
      if (s.tries) return `đã làm ${s.tries} lần, cao nhất ${s.best}/10`;
      return "chưa làm";
    };
    const now_ = monthKey(now());
    const head = `Hạng hiện tại của anh/chị: ${m.level ? LEVEL_NAME[m.level] : "chưa có hạng"}.`;
    if (!m.level) {
      return `${head}\nĐể lên Connector (giữ chỗ cho khách, nhận hoa hồng):\n• Bài kiểm tra cơ bản 10 câu (sai được chọn lại): ${q("basic")}\nGõ LAM BAI để bắt đầu nhé.`;
    }
    if (m.level === "connector") {
      const tr = hasTraining(m.key) ? "✅ đã duyệt" : hasTraining(m.key, "pending") ? "đang chờ đội trưởng duyệt" : "chưa gửi";
      return (
        `${head}\nĐể lên Partner cần đủ 2 điều kiện:\n• Bài kiểm tra cao cấp 10 câu (sai được chọn lại): ${q("advanced")}\n• Ảnh tham gia training được đội trưởng duyệt: ${tr}\n` +
        `${m.advancedPassedAt ? "" : "Gõ LAM BAI để làm bài cao cấp. "}${hasTraining(m.key) || hasTraining(m.key, "pending") ? "" : "Ảnh training anh/chị gửi thẳng vào khung chat này là em chuyển đội trưởng duyệt."}`
      ).trim();
    }
    if (m.level === "partner") {
      const n = approvedPosts(m.key);
      const wait = pendingPosts(m.key, now_);
      return (
        `${head}\nĐể lên Elite cần đủ 2 điều kiện:\n• Bài kiểm tra chuyên sâu 10 câu (sai được chọn lại): ${q("expert")}\n• Bài viết được đội trưởng duyệt trong tháng ${monthLabel(now_)}: ${n}/${ELITE_POSTS_PER_MONTH}${wait ? ` (còn ${wait} bài chờ duyệt)` : ""}\n` +
        `${m.expertPassedAt ? "" : "Gõ LAM BAI để làm bài chuyên sâu. "}Mỗi tuần anh/chị gửi ảnh chụp bài viết vào khung chat này, em chuyển đội trưởng duyệt.`
      ).trim();
    }
    const n = approvedPosts(m.key);
    return `${head} Đây là hạng cao nhất rồi ạ 🎉\nĐể giữ Elite, mỗi tháng cần đủ ${ELITE_POSTS_PER_MONTH} bài viết được duyệt. Tháng ${monthLabel(now_)}: ${n}/${ELITE_POSTS_PER_MONTH}. Anh/chị gửi ảnh chụp bài viết vào khung chat này nhé.`;
  }

  // ---------- ảnh CTV gửi (training / bài viết) ----------
  // kind theo chữ kèm ảnh, không có thì theo hạng: Connector -> training, Partner trở lên -> bài viết
  function proofKind(m, caption = "") {
    const c = String(caption).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase();
    if (/TRAINING|DAO TAO|TAP HUAN/.test(c)) return "training";
    if (/BAI VIET|BAI DANG|BAO CAO|POST/.test(c)) return "post";
    if (rank(m) === 1) return "training";
    if (rank(m) >= 2) return "post";
    return null;
  }

  // kiểm tra trước khi nhận ảnh; trả câu báo nếu không nhận
  function proofBlock(m, kind) {
    if (!m.level) return "need_connector";
    if (kind === "training" && hasTraining(m.key)) return "training_done";
    if (kind === "training" && hasTraining(m.key, "pending")) return "training_pending";
    if (kind === "post" && rank(m) < 2) return "need_partner";
    return null;
  }

  function saveProof(m, kind, image, note = "") {
    const id = `A${store.next("proof")}`;
    const ext = /png/i.test(image.mime || image.filename || "") ? "png" : "jpg";
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.${ext}`);
    fs.writeFileSync(file, image.data);
    const p = { id, memberKey: m.key, teamId: m.teamId, kind, file: path.basename(file), note: note || "", status: "pending", reviewerKey: null, reviewNote: "", createdAt: stamp(), reviewedAt: null };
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

  return { nextTier, openAttempt, passQuiz, recalc, progressText, proofKind, proofBlock, saveProof, proof, proofFile, pendingProofs, review, monthlyEliteCheck, approvedPosts };
}
