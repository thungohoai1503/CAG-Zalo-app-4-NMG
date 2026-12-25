// Kho dữ liệu đơn giản bằng file JSON (đủ cho prototype, vài trăm NMG).
import fs from "node:fs";
import path from "node:path";

const emptyDb = () => ({
  seq: { member: 0, question: 0, team: 0, booking: 0, bank: 0 },
  admins: [], // memberKey
  invites: [], // { code, createdBy, usedBy, createdAt }
  teams: [], // { id, code, name, leaderKey, createdAt }
  members: [], // { key, no, channel, userId, name, phone, role: 'admin'|'leader'|'ctv', teamId, status: 'pending'|'active'|'rejected', createdAt }
  questions: [], // { id, fromKey, teamId, toRole, text, summary, reason, status: 'open'|'answered', answer, answeredBy, createdAt, answeredAt, reminded }
  faq: [], // { teamId, q, a, by, at }  — câu người hỗ trợ đã trả lời, AI dùng lại
  history: {}, // memberKey -> [{ role: 'user'|'assistant', content }]
  // giỏ hàng — cùng cơ cấu web app booking: dự án -> căn -> booking -> hoa hồng
  projects: [], // { id, name, commissionRate, holdHours, deposit }
  units: [], // { code, projectId, block, kind, area, direction, price, status: 'available'|'held'|'deposited'|'sold'|'locked', note }
  bookings: [], // { id, unitCode, ctvKey, teamId, customerName, customerPhone, price, rate, deposit, status: 'holding'|'deposited'|'sold'|'cancelled'|'expired', holdExpiresAt, depositReported, warned, createdAt, updatedAt }
  // tin báo tiền vào từ điện thoại giữ tài khoản: { id, at, from, text, amount, content, bookingId, status: 'matched'|'waiting'|'unmatched'|'short'|'late', note }
  bankTx: [],
  // bài kiểm tra cơ bản qua chat: { id, memberKey, tier, ids, orders, answers, createdAt, submittedAt, score, passed }
  quizAttempts: [],
  // đồng bộ giỏ hàng từ web app: { at, projects, units } và các cảnh báo trùng đã gửi (khoá "BK3:held")
  webSync: null,
  // ảnh NMG gửi để xét hạng: { id, memberKey, teamId, kind: 'training'|'post', file, note, status: 'pending'|'approved'|'rejected', reviewerKey, reviewNote, createdAt, reviewedAt }
  proofs: [],
  // cơ chế NMG: khách quan tâm / data, căn độc quyền; bonuses là thưởng 500k cũ, đã bỏ (dạng dữ liệu xem src/nmg.js)
  leads: [],
  exclusives: [],
  bonuses: [],
  catalogOwned: false, // true = giỏ hàng nhập trên trang quản trị, không đồng bộ web app
  eliteCheckedMonth: null,
  syncAlerts: [],
  // phiên VAO đang mở: { staffKey, targetKey, lastAt }
  relays: [],
  commissions: [], // { bookingId, ctvKey, amount, rate, status: 'pending'|'paid', paidAt, createdAt }
});

// "A-01", "a 01", "A01" -> "A01"
export const unitKey = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export class Store {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = fs.existsSync(file) ? { ...emptyDb(), ...JSON.parse(fs.readFileSync(file, "utf8")) } : emptyDb();
  }

  save() {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    fs.renameSync(tmp, this.file);
  }

  reset() {
    this.db = emptyDb();
    this.save();
  }

  next(name) {
    this.db.seq[name] = (this.db.seq[name] || 0) + 1;
    return this.db.seq[name];
  }

  member(key) {
    return this.db.members.find((m) => m.key === key);
  }
  memberByNo(no) {
    return this.db.members.find((m) => m.no === Number(no));
  }
  team(id) {
    return this.db.teams.find((t) => t.id === id);
  }
  teamByCode(code) {
    return this.db.teams.find((t) => t.code.toUpperCase() === String(code).toUpperCase());
  }
  // tên hiển thị: "Người hỗ trợ Bạch Ngân" (không gọi là đội). Tên lưu trong team.name không dùng để hiện ra
  teamTitle(team, lower = false) {
    if (!team) return "";
    return `${lower ? "người" : "Người"} hỗ trợ ${this.member(team.leaderKey)?.name || team.code}`;
  }
  teamOfLeader(key) {
    return this.db.teams.find((t) => t.leaderKey === key);
  }
  teamMembers(teamId, status = "active") {
    return this.db.members.filter((m) => m.teamId === teamId && m.role === "ctv" && (!status || m.status === status));
  }
  question(id) {
    return this.db.questions.find((q) => q.id.toUpperCase() === String(id).toUpperCase());
  }

  unit(code) {
    const k = unitKey(code);
    return this.db.units.find((u) => u.code.toUpperCase() === String(code).toUpperCase()) || (k ? this.db.units.find((u) => unitKey(u.code) === k) : undefined);
  }
  booking(id) {
    const s = String(id).toUpperCase();
    return this.db.bookings.find((b) => b.id === s || b.id === "BK" + s);
  }

  pushHistory(key, role, content, max = 12) {
    const h = (this.db.history[key] ||= []);
    h.push({ role, content });
    while (h.length > max) h.shift();
    // lịch sử gửi cho Claude phải bắt đầu bằng lượt user
    while (h.length && h[0].role !== "user") h.shift();
  }
}
