// Lý lịch làm nghề của NMG, trợ lý hỏi dần từng ý sau khi đăng ký (nguyên tắc 25/12/2026).
// m.profile = { values: { moi_gioi: "roi" | "chua", ... }, asked: { <id>: số lần đã hỏi }, stopped, doneAt }
export const PROFILE_FIELDS = [
  { id: "moi_gioi", label: "Đang làm môi giới", ask: "đang làm môi giới rồi hay chưa (hỏi dạng: đang làm môi giới rồi đúng không)" },
  { id: "kinh_nghiem", label: "Kinh nghiệm", ask: "làm môi giới được bao lâu rồi" },
  { id: "thi_truong", label: "Thị trường chuyên", ask: "chuyên thị trường nào (khu vực, loại nhà đất)" },
  { id: "san", label: "Sàn đã làm", ask: "đã làm cho những sàn nào" },
  { id: "chu_dau_tu", label: "Đã bán cho chủ đầu tư", ask: "từng bán hàng cho chủ đầu tư nào" },
  { id: "kenh", label: "Kênh quảng cáo", ask: "chuyên quảng cáo trên kênh nào" },
];
const MAX_ASK = 2; // hỏi 2 lần mà họ không trả lời thì bỏ qua ý đó

export function profileMissing(m) {
  if (m?.role !== "ctv" || m.status !== "active" || m.needPhone || m.profile?.stopped) return [];
  const { values = {}, asked = {} } = m.profile || {};
  // chưa làm môi giới bao giờ thì chỉ hỏi kênh hay dùng
  const list = values.moi_gioi === "chua" ? PROFILE_FIELDS.filter((f) => ["moi_gioi", "kenh"].includes(f.id)) : PROFILE_FIELDS;
  return list.filter((f) => !values[f.id] && (asked[f.id] || 0) < MAX_ASK);
}

// ghi phần vừa khai; trả true khi có thay đổi
export function saveProfile(m, data) {
  const p = (m.profile ||= {});
  p.values ||= {};
  let changed = false;
  for (const f of PROFILE_FIELDS) {
    const v = String(data[f.id] || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!v || (f.id === "moi_gioi" && !["roi", "chua"].includes(v)) || p.values[f.id] === v) continue;
    p.values[f.id] = v;
    changed = true;
  }
  if (data.stop && !p.stopped) changed = p.stopped = true;
  return changed;
}

export function markAsked(m, id) {
  const p = (m.profile ||= {});
  (p.asked ||= {})[id] = (p.asked[id] || 0) + 1;
}

export const profileLines = (m) =>
  PROFILE_FIELDS.filter((f) => m?.profile?.values?.[f.id]).map((f) => ({
    label: f.label,
    value: f.id === "moi_gioi" ? (m.profile.values.moi_gioi === "roi" ? "Rồi" : "Chưa") : m.profile.values[f.id],
  }));
