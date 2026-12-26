// Nạp bộ câu hỏi soạn riêng (quiz/*.json) vào data/quiz.json, bot nhận ngay không cần chạy lại.
//   node scripts/load-questions.js [quiz/villa-nyah.json]
// Trong mỗi hạng có câu mới, câu cũ được TẮT chứ không xoá (bài đang làm dở vẫn chấm được, muốn dùng lại thì bật).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { QUIZ_SIZES } from "../src/quiz.js";

export const CUSTOM_ID = 1000; // câu soạn riêng có id từ 1001, không trùng id câu chép từ web app
const TIERS = ["basic", "advanced", "expert"];

// đổi file soạn (đáp án đúng đứng đầu) thành danh sách câu; sai định dạng thì báo rõ câu nào
export function parseBank(src) {
  const out = [];
  const seen = new Set();
  for (const [t, tier] of TIERS.entries()) {
    for (const [i, item] of (src[tier] || []).entries()) {
      const where = `${tier} câu ${i + 1}`;
      // { cau, dap_an, dung: "A" }: giữ đúng thứ tự như ghi, bot không xáo (fixed)
      const fixed = !!item && !Array.isArray(item) && Array.isArray(item.dap_an);
      const row = fixed ? [item.cau, ...item.dap_an] : item;
      const correct = fixed ? "ABCD".indexOf(item.dung || "?") : 0;
      if (correct < 0) throw new Error(`${where}: "dung" phải là A, B, C hoặc D`);
      if (!Array.isArray(row) || row.length !== 5 || row.some((x) => typeof x !== "string" || !x.trim())) throw new Error(`${where}: cần 1 câu hỏi và 4 đáp án`);
      const [question, ...options] = row.map((x) => x.trim());
      if (new Set(options.map((o) => o.toLowerCase())).size !== 4) throw new Error(`${where}: có đáp án trùng nhau`);
      if (seen.has(question.toLowerCase())) throw new Error(`${where}: câu hỏi bị lặp`);
      seen.add(question.toLowerCase());
      out.push({ id: CUSTOM_ID * (t + 1) + i + 1, tier, question, options, correct, active: true, ...(fixed ? { fixed: true } : {}) });
    }
  }
  for (const tier of TIERS) {
    const n = out.filter((q) => q.tier === tier).length;
    if (n && n < QUIZ_SIZES[tier]) throw new Error(`${tier}: cần ít nhất ${QUIZ_SIZES[tier]} câu, mới có ${n}`);
  }
  return out;
}

// ghép câu mới vào ngân hàng hiện có: thay câu soạn riêng cũ, tắt câu khác cùng hạng
export function mergeBank(current, added) {
  const tiers = new Set(added.map((q) => q.tier));
  const rest = current.filter((q) => !(q.id > CUSTOM_ID && tiers.has(q.tier))).map((q) => (tiers.has(q.tier) ? { ...q, active: false } : q));
  return [...rest, ...added];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const src = path.resolve(root, process.argv[2] || "quiz/villa-nyah.json");
  const out = path.join(root, process.env.DATA_DIR || "data", "quiz.json");
  const added = parseBank(JSON.parse(fs.readFileSync(src, "utf8")));
  const current = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
  const list = mergeBank(current, added);
  fs.writeFileSync(out + ".tmp", JSON.stringify(list, null, 2));
  fs.renameSync(out + ".tmp", out);
  for (const t of TIERS) {
    const all = list.filter((q) => q.tier === t);
    console.log(`${t}: đang bật ${all.filter((q) => q.active !== false && q.active !== 0).length}, đang tắt ${all.filter((q) => q.active === false || q.active === 0).length}`);
  }
}
