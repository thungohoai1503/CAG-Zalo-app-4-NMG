// Nhật ký trò chuyện với trợ lý, để người hỗ trợ / admin xem lại NMG đã hỏi gì.
// Tách riêng với store.history (chỉ 12 tin gần nhất cho AI nhớ ngữ cảnh) và với db.json
// (ghi lại cả file mỗi lần lưu): mỗi ngày một file JSONL, chỉ ghi nối thêm, quá hạn thì xoá cả file.
import fs from "node:fs";
import path from "node:path";

const TZ = "Asia/Ho_Chi_Minh";
const MAX_TEXT = 1000;
const FILE_RE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

// ngày theo giờ Việt Nam, dạng 2026-11-23 (máy chủ đặt ở đâu cũng tính đúng "hôm nay")
// không ghi mã admin vào nhật ký (nhật ký hiện trên trang admin)
export const maskSecrets = (x) => String(x).replace(/^(\s*ADMIN\s+)\S+/i, "$1••••");

export const dayOf = (t) => new Date(t).toLocaleDateString("sv-SE", { timeZone: TZ });
// dạng 23/11 15:58
export const timeOf = (t) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value])
  );
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
};

export function createChatLog({ dir, now = () => Date.now(), retentionDays = 90, logger = console }) {
  fs.mkdirSync(dir, { recursive: true });
  const fileOf = (day) => path.join(dir, `${day}.jsonl`);
  const days = () =>
    fs
      .readdirSync(dir)
      .map((f) => f.match(FILE_RE)?.[1])
      .filter(Boolean)
      .sort();

  function read(day) {
    const f = fileOf(day);
    if (!fs.existsSync(f)) return [];
    const out = [];
    for (const line of fs.readFileSync(f, "utf8").split("\n")) {
      if (!line) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        // dòng hỏng (máy tắt giữa chừng) thì bỏ qua
      }
    }
    return out;
  }

  // dir: "in" = người đó nhắn cho trợ lý, "out" = trợ lý trả lời, "note" = hệ thống báo cho người đó
  // relay: tin người đó gõ trong phiên VÀO (gửi thẳng cho người kia, không qua AI)
  function add({ key, dir: d, text, group = false, relay = false }) {
    const t = now();
    const x = maskSecrets(String(text || ""));
    const e = { t, k: key, d, x: x.length > MAX_TEXT ? x.slice(0, MAX_TEXT) + "…" : x };
    if (group) e.g = 1;
    if (relay) e.r = 1;
    try {
      fs.appendFileSync(fileOf(dayOf(t)), JSON.stringify(e) + "\n");
    } catch (err) {
      // ghi nhật ký lỗi không được làm hỏng việc trả lời
      logger.error("[chatlog] ghi lỗi:", err.message);
    }
  }

  // limit tin gần nhất của một người, cũ trước mới sau
  function recent(key, limit = 20) {
    const out = [];
    for (const day of days().reverse()) {
      const list = read(day).filter((e) => e.k === key);
      out.unshift(...list.slice(-(limit - out.length)));
      if (out.length >= limit) break;
    }
    return out;
  }

  // tin của nhiều người trong một ngày (mặc định hôm nay)
  function ofDay(keys, day = dayOf(now())) {
    const set = new Set(keys);
    return read(day).filter((e) => set.has(e.k));
  }

  // tin trong khoảng [fromDay, toDay] (dạng 2026-11-25), keys = null là mọi người
  function range(keys, fromDay, toDay = dayOf(now())) {
    const set = keys ? new Set(keys) : null;
    const out = [];
    for (const day of days()) {
      if (day < fromDay || day > toDay) continue;
      for (const e of read(day)) if (!set || set.has(e.k)) out.push(e);
    }
    return out;
  }

  // xoá mọi tin của một người (dọn tài khoản thử); trả số dòng đã xoá
  function removeKey(key) {
    let n = 0;
    for (const day of days()) {
      const f = fileOf(day);
      const lines = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
      const keep = lines.filter((l) => {
        try {
          return JSON.parse(l).k !== key;
        } catch {
          return true;
        }
      });
      if (keep.length === lines.length) continue;
      n += lines.length - keep.length;
      if (keep.length) fs.writeFileSync(f, keep.join("\n") + "\n");
      else fs.rmSync(f, { force: true });
    }
    return n;
  }

  function prune() {
    const cutoff = dayOf(now() - retentionDays * 86400000);
    for (const day of days()) if (day < cutoff) fs.rmSync(fileOf(day), { force: true });
  }

  function clear() {
    for (const day of days()) fs.rmSync(fileOf(day), { force: true });
  }

  return { add, recent, ofDay, range, removeKey, prune, clear, retentionDays };
}
