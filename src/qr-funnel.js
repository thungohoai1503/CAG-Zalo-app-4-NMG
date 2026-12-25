// Phễu tuyển NMG qua mã QR của từng đội: lượt quét -> máy quét -> đăng ký qua QR -> Connector -> Partner -> Elite.
// Hạng tính theo hạng HIỆN TẠI của người đã đăng ký qua QR (ai đã rời đội tính riêng).
const RANK = { connector: 1, partner: 2, elite: 3 };

export function qrFunnel({ store, invites, team, since = 0 }) {
  const s = invites.stats(team.id, since);
  const ctvs = store.db.members.filter((m) => m.role === "ctv" && m.teamId === team.id);
  const viaQr = [...s.claimed.keys()].map((k) => store.member(k)).filter((m) => m && m.role === "ctv");
  const stay = viaQr.filter((m) => m.status !== "rejected");
  const atLeast = (list, r) => list.filter((m) => (RANK[m.level] || 0) >= r).length;
  const levels = (list) => ({
    none: list.filter((m) => !m.level).length,
    connector: list.filter((m) => m.level === "connector").length,
    partner: list.filter((m) => m.level === "partner").length,
    elite: list.filter((m) => m.level === "elite").length,
  });
  const activeTeam = ctvs.filter((m) => m.status === "active");
  return {
    external: !!invites.external, // trang mời ở ngoài: không có số lượt mở
    opens: s.opens,
    devices: s.devices,
    today: s.today,
    registered: viaQr.length,
    left: viaQr.length - stay.length,
    connectorUp: atLeast(stay, 1),
    partnerUp: atLeast(stay, 2),
    elite: atLeast(stay, 3),
    qrLevels: levels(stay),
    teamLevels: levels(activeTeam),
    teamTotal: activeTeam.length,
    teamViaCode: activeTeam.filter((m) => !s.claimed.has(m.key)).length,
    recent: viaQr
      .sort((a, b) => s.claimed.get(b.key) - s.claimed.get(a.key))
      .slice(0, 10)
      .map((m) => ({ key: m.key, no: m.no, name: m.name, level: m.level || null, status: m.status, at: s.claimed.get(m.key) })),
  };
}

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
