// Đọc dự án + giỏ hàng từ web app booking (SQLite, CHỈ ĐỌC — không bao giờ ghi vào DB của web app).
// Kết quả đưa cho booking.applyCatalog() gộp vào giỏ hàng của trợ lý.
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const UNIT_STATUSES = new Set(["available", "held", "deposited", "sold", "locked"]);

export function readWebapp(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) throw new Error(`không thấy file dữ liệu web app: ${dbPath}`);
  const d = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const cols = new Set(d.prepare("PRAGMA table_info(projects)").all().map((c) => c.name));
    const bank = cols.has("bank_account") ? ", bank_name, bank_account, bank_holder" : "";
    const projects = d
      .prepare(`SELECT id, name, location, developer, description, commission_rate, hold_hours, default_deposit${bank} FROM projects WHERE status = 'open' ORDER BY id`)
      .all()
      .map((p) => ({
        id: `W${p.id}`,
        name: p.name,
        location: p.location || "",
        developer: p.developer || "",
        description: p.description || "",
        commissionRate: Number(p.commission_rate),
        holdHours: Number(p.hold_hours),
        deposit: Number(p.default_deposit),
        bank: p.bank_account ? { name: p.bank_name || "", account: p.bank_account, holder: p.bank_holder || "" } : null,
        source: "web",
      }));
    const open = new Set(projects.map((p) => p.id));
    const units = d
      .prepare("SELECT project_id, code, block, kind, area, direction, price, status, note FROM units ORDER BY project_id, code")
      .all()
      .filter((u) => open.has(`W${u.project_id}`))
      .map((u) => ({
        code: String(u.code).trim(),
        projectId: `W${u.project_id}`,
        block: u.block || "",
        kind: u.kind || "",
        area: Number(u.area) || 0,
        direction: u.direction || "",
        price: Number(u.price) || 0,
        webStatus: UNIT_STATUSES.has(u.status) ? u.status : "locked",
        note: u.note || "",
      }));
    return { projects, units };
  } finally {
    d.close();
  }
}
