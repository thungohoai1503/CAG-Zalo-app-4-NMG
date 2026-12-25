// Sao lưu dữ liệu mỗi ngày một bản vào data/sao-luu/<ngày>/, giữ `keep` bản gần nhất.
// Chỉ chép dữ liệu chính (NMG, booking, giỏ hàng, lượt quét QR, câu hỏi kiểm tra).
// Không chép phiên đăng nhập Zalo; ảnh NMG gửi nằm ở data/proofs, không nhân bản.
import fs from "node:fs";
import path from "node:path";
import { dayOf } from "./chatlog.js";

const FILES = ["db.json", "invites.jsonl", "quiz.json"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// trả về thư mục vừa tạo, hoặc null nếu hôm nay đã sao lưu / chưa có dữ liệu
export function dailyBackup({ dataDir, keep = 14, now = Date.now() }) {
  const src = path.join(dataDir, "db.json");
  if (!fs.existsSync(src)) return null;
  const base = path.join(dataDir, "sao-luu");
  const dir = path.join(base, dayOf(now));
  if (fs.existsSync(dir)) return null;
  JSON.parse(fs.readFileSync(src, "utf8")); // file hỏng thì báo lỗi, không lưu bản hỏng và không xoá bản cũ

  const tmp = path.join(base, ".dang-chep");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of FILES) if (fs.existsSync(path.join(dataDir, f))) fs.copyFileSync(path.join(dataDir, f), path.join(tmp, f));
  fs.renameSync(tmp, dir);

  // chỉ dọn thư mục tên đúng dạng ngày do chính hàm này tạo
  const days = fs.readdirSync(base).filter((d) => DAY_RE.test(d)).sort();
  for (const d of days.slice(0, Math.max(0, days.length - keep))) fs.rmSync(path.join(base, d), { recursive: true, force: true });
  return dir;
}
