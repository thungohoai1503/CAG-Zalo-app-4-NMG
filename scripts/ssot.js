// So bàn Tablen "Villa Ny'ah SSOT" (đọc trên ổ Google Drive của máy này) với lần đọc trước. CHỈ ĐỌC, không sửa Tablen.
//   node scripts/ssot.js        xem có gì mới: tin thêm / sửa / xoá, file đính kèm mới
//   node scripts/ssot.js luu    lưu mốc sau khi đã cập nhật bot xong
// Mốc lưu ở data/ssot-moc.json (không đưa lên git). SSOT_DIR trong môi trường: đổi đường dẫn thư mục bàn.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.env.SSOT_DIR || "G:/.shortcut-targets-by-id/1FP7jl2ILjlXyOVCLpfuPfEgOhJn5OJLj/Villa Ny’ah SSOT";
const moc = path.join(root, "data", "ssot-moc.json");

// { thread_history.md: nội dung; file khác: "kích thước|giờ sửa" }
export function scan(base) {
  const out = { texts: {}, files: {} };
  for (const e of fs.readdirSync(base, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name === "_thread.md" || e.name === "desktop.ini") continue;
    const f = path.join(e.parentPath, e.name);
    const rel = path.relative(base, f).replaceAll("\\", "/");
    if (e.name === "thread_history.md") out.texts[rel] = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    else { const s = fs.statSync(f); out.files[rel] = `${s.size}|${new Date(s.mtimeMs).toISOString()}`; }
  }
  return out;
}

export function compare(old, cur) {
  const lines = [];
  for (const f of new Set([...Object.keys(old.texts), ...Object.keys(cur.texts)])) {
    const a = old.texts[f], b = cur.texts[f];
    if (a === b) continue;
    const A = (a || "").split("\n"), B = (b || "").split("\n");
    const inA = new Set(A), inB = new Set(B);
    lines.push(`== ${path.posix.dirname(f)}${a === undefined ? " (thread mới)" : b === undefined ? " (thread đã mất)" : ""}`);
    const changed = [...A.filter((l) => l.trim() && !inB.has(l)).map((l) => "- " + l), ...B.filter((l) => l.trim() && !inA.has(l)).map((l) => "+ " + l)];
    lines.push(...(changed.length ? changed : ["(chỉ đổi thứ tự hoặc lặp dòng, đọc lại cả thread)"]));
  }
  for (const f of new Set([...Object.keys(old.files), ...Object.keys(cur.files)])) {
    if (old.files[f] !== cur.files[f]) lines.push(`file ${!old.files[f] ? "mới" : !cur.files[f] ? "đã mất" : "đã đổi"}: ${f}`);
  }
  return lines;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(dir)) {
    console.error("Không thấy bàn SSOT trên ổ máy này. Mở Google Drive for Desktop rồi chạy lại.");
    process.exit(1);
  }
  const cur = scan(dir);
  if (process.argv[2] === "luu") {
    fs.writeFileSync(moc, JSON.stringify({ at: new Date().toISOString(), ...cur }, null, 1));
    console.log(`Đã lưu mốc: ${Object.keys(cur.texts).length} thread, ${Object.keys(cur.files).length} file.`);
  } else if (!fs.existsSync(moc)) console.log("Chưa có mốc. Đọc hết bàn, cập nhật bot rồi chạy: node scripts/ssot.js luu");
  else {
    const old = JSON.parse(fs.readFileSync(moc, "utf8"));
    const d = compare(old, cur);
    console.log(d.length ? d.join("\n") : `Không có gì mới từ ${new Date(old.at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`);
  }
}
