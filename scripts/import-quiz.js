// Chép ngân hàng câu hỏi từ CSDL web app booking sang data/quiz.json để bot ra cùng đề.
// CHỈ ĐỌC CSDL web app (mở readOnly), không sửa gì bên đó.
//
//   npm run import-quiz                       (mặc định ../Web app booking/data/app.db)
//   npm run import-quiz -- "<đường dẫn app.db>"
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { CUSTOM_ID, mergeBank } from "./load-questions.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.resolve(process.argv[2] || process.env.WEBAPP_DB || path.join(root, "..", "Web app booking", "data", "app.db"));
const out = path.join(root, process.env.DATA_DIR || "data", "quiz.json");

if (!fs.existsSync(src)) {
  console.error(`Không thấy CSDL web app: ${src}`);
  process.exit(1);
}
const db = new DatabaseSync(src, { readOnly: true });
const rows = db.prepare("SELECT id, tier, question, options, correct, active FROM quiz_questions ORDER BY tier, id").all();
db.close();

const imported = rows.map((r) => ({ id: r.id, tier: r.tier, question: r.question, options: JSON.parse(r.options), correct: r.correct, active: r.active === 1 }));
// giữ câu soạn riêng (scripts/load-questions.js); hạng nào đã có câu riêng thì câu chép từ web app để tắt
const custom = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")).filter((q) => q.id > CUSTOM_ID) : [];
const list = mergeBank(imported, custom);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(list, null, 2));
const count = {};
for (const q of list) if (q.active) count[q.tier] = (count[q.tier] || 0) + 1;
console.log(`Đã chép ${list.length} câu sang ${path.relative(root, out)}. Đang bật: ${Object.entries(count).map(([t, n]) => `${t} ${n}`).join(", ")}`);
