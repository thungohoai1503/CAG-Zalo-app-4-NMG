// Bài kiểm tra qua chat (cơ bản / cao cấp / chuyên sâu):
//  - bốc ngẫu nhiên các câu đang bật (cơ bản 5 câu, cao cấp và chuyên sâu 10 câu), đáp án xáo thứ tự theo từng lượt (không đoán theo vị trí A/B/C/D)
//  - chấm từng câu ngay: đúng thì qua câu tiếp, sai thì báo không chính xác và hỏi lại câu đó (không lộ đáp án đúng)
//  - trả lời đúng đủ mọi câu là qua (khác web app: web app chấm cả bài, cần 9/10). Số lần chọn sai ghi lại để người hỗ trợ xem.
//
// Ngân hàng câu hỏi: data/quiz.json, chép từ CSDL web app bằng `npm run import-quiz` (chỉ đọc web app).
// Câu có fixed: true thì giữ đúng thứ tự câu và đáp án như trong ngân hàng, không xáo.
// Dạng: [{ id, tier: 'basic'|'advanced'|'expert', question, options: [4 đáp án], correct: 0-3, active }]
import fs from "node:fs";
import crypto from "node:crypto";

// số câu mỗi bài: Connector 5 câu quy trình (theo Tablen), hai bài sau 10 câu. Sai được chọn lại nên phải đúng đủ mọi câu.
export const QUIZ_SIZES = { basic: 5, advanced: 10, expert: 10 };
export const LETTERS = ["A", "B", "C", "D"];

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function createQuiz({ file, store, sizes = QUIZ_SIZES, now = () => Date.now(), logger = console }) {
  let cache = { mtime: -1, list: [] };
  // đọc lại khi file đổi (chạy import-quiz lúc đang chạy cũng nhận)
  function bank() {
    try {
      const mtime = fs.statSync(file).mtimeMs;
      if (mtime !== cache.mtime) {
        const list = JSON.parse(fs.readFileSync(file, "utf8"));
        cache = { mtime, list: Array.isArray(list) ? list.filter((q) => Array.isArray(q.options) && q.options.length === 4) : [] };
      }
    } catch (e) {
      if (e.code !== "ENOENT") logger.error("[quiz] đọc ngân hàng câu hỏi lỗi:", e.message);
      cache = { mtime: -1, list: [] };
    }
    return cache.list;
  }
  const activeIds = (tier) => bank().filter((q) => q.tier === tier && q.active !== false && q.active !== 0).map((q) => q.id);
  const byId = (id) => bank().find((q) => q.id === id);
  const attempts = () => (store.db.quizAttempts ||= []);

  const size = (tier = "basic") => sizes[tier] || 10;
  // chưa đủ câu thì tắt bài kiểm tra, quay về người hỗ trợ duyệt như cũ
  const enabled = (tier = "basic") => activeIds(tier).length >= size(tier);
  // lượt làm dở theo bộ câu cũ (khác số câu, hoặc có câu đã gỡ khỏi ngân hàng): bỏ, làm lượt mới
  const stale = (a) => a.ids.length !== size(a.tier) || !a.ids.every((id) => byId(id));
  const latest = (memberKey, tier = "basic") => attempts().filter((a) => a.memberKey === memberKey && a.tier === tier).at(-1) || null;
  const current = (memberKey, tier = "basic") => {
    const a = latest(memberKey, tier);
    return a && !a.submittedAt && !stale(a) ? a : null;
  };

  // lượt mới: trượt lần trước thì làm lại đúng các câu đó (nếu câu vẫn còn bật), không thì bốc ngẫu nhiên
  function start(memberKey, tier = "basic") {
    const open = current(memberKey, tier);
    if (open) return open;
    const prev = latest(memberKey, tier);
    const active = new Set(activeIds(tier));
    let ids = prev && !prev.passed ? prev.ids : null;
    if (ids && (ids.length !== size(tier) || !ids.every((id) => active.has(id)))) ids = null;
    if (!ids) ids = shuffle([...active]).slice(0, size(tier));
    if (ids.every((id) => byId(id).fixed)) ids = [...ids].sort((x, y) => x - y);
    const a = {
      id: `BT${store.next("quiz")}`,
      memberKey,
      tier,
      ids,
      orders: Object.fromEntries(ids.map((id) => [id, byId(id).fixed ? [0, 1, 2, 3] : shuffle([0, 1, 2, 3])])),
      answers: [], // vị trí đáp án NMG chọn (theo thứ tự hiển thị)
      createdAt: new Date(now()).toISOString(),
      submittedAt: null,
      score: null,
      passed: false,
    };
    attempts().push(a);
    return a;
  }

  function questionText(a) {
    const i = a.answers.length;
    const q = byId(a.ids[i]);
    if (!q) return "";
    const opts = a.orders[q.id].map((k, pos) => `${LETTERS[pos]}. ${q.options[k]}`);
    return `Câu ${i + 1}/${a.ids.length}: ${q.question}\n${opts.join("\n")}\nTrả lời A, B, C hoặc D.`;
  }

  // chấm câu đang hỏi: sai thì giữ nguyên câu (hỏi lại), đúng thì ghi nhận và sang câu tiếp; đúng đủ câu thì xong bài
  function answer(a, letter) {
    const pos = LETTERS.indexOf(letter);
    if (pos < 0 || a.submittedAt) return null;
    const id = a.ids[a.answers.length];
    const q = byId(id);
    // câu bị gỡ khỏi ngân hàng giữa chừng: coi như đúng để không kẹt bài
    const correct = !q || a.orders[id][pos] === q.correct;
    if (!correct) {
      a.wrong = (a.wrong || 0) + 1;
      return { correct: false, done: false };
    }
    a.answers.push(pos);
    if (a.answers.length < a.ids.length) return { correct: true, done: false };
    const score = a.ids.length;
    Object.assign(a, { score, passed: true, submittedAt: new Date(now()).toISOString() });
    return { correct: true, done: true, score, passed: a.passed, size: a.ids.length, wrong: a.wrong || 0 };
  }

  function summary(memberKey, tier = "basic") {
    const done = attempts().filter((a) => a.memberKey === memberKey && a.tier === tier && a.submittedAt);
    return { tries: done.length, best: done.length ? Math.max(...done.map((a) => a.score)) : null, doing: current(memberKey, tier) };
  }

  return { size, enabled, current, start, questionText, answer, summary };
}
