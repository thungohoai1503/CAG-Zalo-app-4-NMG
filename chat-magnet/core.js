// LÕI CHAT MAGNET: chia khách theo điểm CSKH, chuyển khi quá hạn, và AI ĐƯỢC XEM GÌ.
// Không dùng thư viện, không đụng mạng hay file: chạy được cả trên máy chủ lẫn trong trình duyệt (bản bấm thử).
// Mọi dữ liệu đưa ra cho người dùng đều đi qua row() / open() / fresh(), nơi kiểm tra quyền xem.
export const BOT_SIGN = "H·ai"; // trợ lý ảo tên Hai, viết H·ai để thấy là AI
export const RULE = {
  replyMin: 15, // NMG phải trả lời khách mới trong bấy nhiêu phút
  maxTries: 3, // qua bấy nhiêu NMG chưa ai trả lời thì báo manager
  waitMin: 120, // khách đang được chăm mà chờ quá lâu thì báo manager
  maxMissed: 3, // lỡ liên tiếp bấy nhiêu lần thì ngưng nhận khách
  hours: [8, 21], // giờ giao khách (giờ VN); null = cả ngày
  base: 100, virtual: 10, last: 20, min: 0.5, max: 2,
  onTime: 80, report: 20, visit: 100, deposit: 300, reportHours: 24,
};
const MIN = 60000;
const PHONE = /(?:\+?84|0)(?:[ .-]?\d){8,10}(?!\d)/g;
export const hidePhone = (s) => s.replace(PHONE, "[SĐT lưu ở NHD]");
const clean = (s, max) => String(s ?? "").trim().slice(0, max);
// ---------- ảnh, tệp, vị trí… đi kèm tin: chỉ giữ đúng các trường đã biết ----------
const NGUON = /^(\/files\/[\w-]{20,40}$|data:(image\/(png|jpeg|webp|svg\+xml)|audio\/[\w-]+|application\/pdf)[;,])/;
export function sachKem(k) {
  if (!k) return null;
  const nguon = (x) => (typeof x === "string" && NGUON.test(x) ? x : null), so = (x) => (Number.isFinite(+x) ? +x : 0), web = (x) => (/^https:\/\/[^\s"<>]+$/.test(x) ? String(x).slice(0, 500) : null);
  if (k.loai === "anh") { const ds = (Array.isArray(k.ds) ? k.ds : []).slice(0, 9).map((a) => ({ src: nguon(a?.src), w: so(a?.w) || 4, h: so(a?.h) || 3 })).filter((a) => a.src); return ds.length ? { loai: "anh", ds } : null; }
  if (k.loai === "tep") return { loai: "tep", ten: clean(k.ten, 120) || "Tệp", nang: so(k.nang), src: nguon(k.src) };
  if (k.loai === "vitri") return { loai: "vitri", ten: clean(k.ten, 120) || "Vị trí", diachi: clean(k.diachi, 200), lat: so(k.lat), lng: so(k.lng) };
  if (k.loai === "link") return web(k.url) ? { loai: "link", ten: clean(k.ten, 160) || clean(k.url, 160), url: web(k.url), anh: nguon(k.anh) } : null;
  if (k.loai === "thoai") return nguon(k.src) ? { loai: "thoai", giay: so(k.giay), src: k.src } : null;
  if (k.loai === "sticker") return { loai: "sticker", hinh: clean(k.hinh, 8) || "🙂" };
  return null;
}
// một dòng chữ thay cho phần đi kèm: dùng ở danh sách khách và khi H·ai đọc hội thoại
export const moTa = (k) => (!k ? "" : k.loai === "anh" ? (k.ds.length > 1 ? `[${k.ds.length} hình ảnh]` : "[Hình ảnh]") : { tep: `[Tệp] ${k.ten}`, vitri: `[Vị trí] ${k.ten}`, link: `[Link] ${k.ten}`, thoai: "[Tin nhắn thoại]", sticker: "[Sticker]", danhthiep: `[Danh thiếp] ${k.ten}` }[k.loai]);
const CAM_XUC = ["❤️", "👍", "😍", "😄", "😮", "😢"];
export class Denied extends Error {}

export function createCore({ state, now = () => Date.now(), rule = {}, noi = [], onChange = () => {} } = {}) {
  const R = { ...RULE, ...rule };
  const db = state || { seq: 0, agents: [], customers: [], msgs: {}, turns: [], log: [] };
  const agent = (id) => db.agents.find((a) => a.id === id);
  const customer = (id) => db.customers.find((c) => c.id === id);
  const isManager = (v) => v?.role === "manager";
  const canSee = (v, c) => !!v && !!c && !v.off && (isManager(v) || c.owner === v.id);
  // người không có quyền nhận đúng một câu như khi khách không tồn tại, để không dò được
  function need(v, cid) {
    const c = customer(cid);
    if (!canSee(v, c)) throw new Denied("Không tìm thấy khách này.");
    return c;
  }
  const needManager = (v) => { if (!isManager(v) || v.off) throw new Denied("Chỉ manager làm được việc này."); };
  const add = (c, m) => { const x = { n: ++db.seq, at: now(), ...m }; (db.msgs[c.id] ||= []).push(x); return x; };
  const openHour = () => { if (!R.hours) return true; const h = (new Date(now()).getUTCHours() + 7) % 24; return h >= R.hours[0] && h < R.hours[1]; };

  // hạn trả lời; rơi ra ngoài giờ giao khách thì tính lại từ giờ mở cửa hôm sau
  function dueAt() {
    const due = now() + R.replyMin * MIN;
    if (!R.hours) return due;
    const d = new Date(due + 7 * 60 * MIN), h = d.getUTCHours();
    if (h >= R.hours[0] && h < R.hours[1]) return due;
    if (h >= R.hours[1]) d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(R.hours[0], R.replyMin, 0, 0);
    return d.getTime() - 7 * 60 * MIN;
  }

  // ---------- điểm CSKH: trung bình 20 khách gần nhất + 10 khách ảo 100 điểm ----------
  function score(id) {
    const t = db.turns.filter((x) => x.agent === id && x.points != null).slice(-R.last);
    return Math.round((R.virtual * R.base + t.reduce((s, x) => s + x.points, 0)) / (R.virtual + t.length));
  }
  const weight = (id) => Math.max(R.min, Math.min(R.max, score(id) / R.base));
  const turnOf = (c) => db.turns.findLast((t) => t.cid === c.id && t.agent === c.owner);

  // ---------- chia khách: xoay vòng có trọng số, bỏ qua người đã từng giữ khách này ----------
  function pick(c) {
    const list = db.agents.filter((a) => a.role === "nmg" && !a.off && !a.busy && !a.locked && !a.khoa && !c.held.includes(a.id));
    if (!list.length) return null;
    let total = 0;
    for (const a of list) { const w = weight(a.id); total += w; a.cur = (a.cur || 0) + w; }
    const best = list.reduce((x, a) => (a.cur > x.cur + 1e-9 ? a : x));
    best.cur -= total;
    return best;
  }
  function give(c, a, by, reason) {
    db.log.push({ at: now(), cid: c.id, from: c.owner, to: a?.id || null, by, reason });
    c.owner = a?.id || null;
    c.need = !a;
    c.due = a ? dueAt() : null;
    if (a) {
      if (!c.held.includes(a.id)) c.held.push(a.id);
      db.turns.push({ cid: c.id, agent: a.id, at: now(), points: null });
    }
  }
  const auto = (c, reason) => give(c, c.tries >= R.maxTries ? null : pick(c), "hệ thống", reason);

  // ---------- khách nhắn vào OA ----------
  // ảnh đại diện của khách; chưa có thì trang chat hiện chữ cái đầu tên
  function datHinh(zid, src) { const c = db.customers.find((x) => x.zid === zid); if (c && c.hinh !== src && NGUON.test(src)) { c.hinh = src; onChange(c.id); } }
  function incoming(zid, name, text, kem, tl) {
    text = clean(text, 2000); kem = sachKem(kem);
    if (!text && !kem) return null;
    let c = db.customers.find((x) => x.zid === zid);
    if (!c) {
      c = { id: `K${db.customers.length + 1}`, zid, name: clean(name, 60) || "Khách Zalo", owner: null, held: [], tries: 0, need: false, queued: true, due: null, wait: null, phone: null };
      db.customers.push(c);
    }
    add(c, { from: "kh", text, ...(kem ? { kem } : {}), ...traLoi(c, tl) });
    c.phone = text.match(PHONE)?.at(-1)?.replace(/\D/g, "").replace(/^84/, "0") || c.phone;
    c.wait ??= now();
    if (c.queued && openHour()) { c.queued = false; auto(c, "khách mới"); }
    onChange(c.id);
    return c.id;
  }

  // ---------- nhân viên ----------
  // ---------- chữ ký cuối mỗi tin gửi khách, cùng hàng với chữ cuối: —Hương, —Dung, —H·ai (gạch dài, trước gạch có 2 khoảng trắng) ----------
  // trùng tên thì ký cả họ tên, hoặc đặt "sign" trong danh sách nhân sự
  function signOf(a) {
    const short = (x) => x.sign || x.name.trim().split(/\s+/).at(-1);
    return db.agents.some((x) => x !== a && !x.off && short(x) === short(a)) && !a.sign ? a.name.trim() : short(a);
  }
  // bỏ chữ ký gõ tay ở cuối, để không ký hai lần và không ai ký tên người khác
  function unsign(text) {
    for (const s of [BOT_SIGN, ...db.agents.flatMap((a) => [signOf(a), a.name])]) {
      const t = text.trimEnd(), end = t.slice(-s.length), head = t.slice(0, -s.length).trimEnd();
      if (end.toLowerCase() === s.toLowerCase() && /(^|\s)[-–—]$/.test(head)) return head.slice(0, -1).trimEnd();
    }
    return text;
  }
  // via: "troly" = câu trợ lý soạn, người duyệt là v; "ho" = lời của v, trợ lý chỉ gửi hộ
  // danh thiếp luôn lấy từ danh sách nhân sự: NMG chỉ gửi được của mình, manager gửi được của mọi người
  function danhThiep(v, ai) {
    const a = agent(ai);
    if (!a || a.off || (a.id !== v.id && !isManager(v))) throw new Denied("Không tìm thấy người này.");
    return { loai: "danhthiep", ten: a.name, vai: a.role === "manager" ? "Quản lý" : "Tư vấn viên", sdt: clean(a.phone, 20) };
  }
  // tin đang được trả lời: chỉ lưu số tin, lúc đọc mới lấy nội dung theo quyền người xem. Tin nội bộ không bao giờ được trích cho khách
  const traLoi = (c, n, noiBo = false) => (n && (db.msgs[c.id] || []).some((m) => m.n === n && (m.from === "nhac") === noiBo) ? { tl: n } : {});
  // chuyển tiếp một tin tới các khách, hoặc tới nhóm Magnet về một khách (nhom). Máy chủ tự đọc lại tin gốc theo quyền của v.
  // Tin nội bộ chỉ chuyển được vào nhóm Magnet. SĐT trong tin của khách luôn được che.
  function chuyenTin(v, cid, n, toi) {
    const m = cid ? (db.msgs[need(v, cid).id] || []).find((x) => x.n === n && visible(v, x)) : agent(v?.id) && !v.off && (db.chung || []).find((x) => x.n === n && thayChung(v, x));
    if (!m) throw new Denied("Không tìm thấy tin này.");
    toi = (Array.isArray(toi) ? toi : []).slice(0, 20); if (!toi.length) throw new Error("Chưa chọn nơi nhận.");
    for (const x of toi) { need(v, x?.id); if (!x.nhom && (!cid || m.from === "nhac")) throw new Denied("Tin nội bộ không chuyển cho khách được."); }
    const kh = m.from === "kh", an = (s) => (kh && s ? hidePhone(s) : s), text = an(m.cau || m.text), ten = kh ? customer(cid).name : m.via === "hai" ? BOT_SIGN : signOf(agent(m.by));
    const kem = m.kem && { ...m.kem, ...(m.kem.ten ? { ten: an(m.kem.ten) } : {}), ...(m.kem.diachi ? { diachi: an(m.kem.diachi) } : {}) };
    if (kem?.loai === "danhthiep" && !isManager(v) && kem.ten !== v.name && toi.some((x) => !x.nhom)) throw new Denied("Anh/chị chỉ gửi được danh thiếp của mình.");
    for (const x of toi) x.nhom ? note(v, x.id, text ? `${ten}: “${text.slice(0, 900)}”` : `${ten} gửi:`, kem ? { kem } : {}) : guiDi(v, need(v, x.id), text, undefined, kem);
    return kem;
  }
  function send(v, cid, text, via, kem, loiCua, tl) {
    const c = need(v, cid);
    text = unsign(clean(text, 1900).normalize("NFC"));
    kem = kem?.loai === "danhthiep" ? danhThiep(v, kem.ai) : sachKem(kem);
    if (!text && !kem) throw new Error("Tin đang trống.");
    return guiDi(v, c, text, via, kem, loiCua, tl);
  }
  function guiDi(v, c, text, via, kem, loiCua, tl) {
    const m = add(c, { from: "nv", by: v.id, text, sig: via === "troly" ? BOT_SIGN : signOf(loiCua || v), ...(via ? { via } : {}), ...(kem ? { kem } : {}), ...traLoi(c, tl) });
    const t = turnOf(c);
    if (c.due && t && t.points == null) {
      if (v.id === c.owner) { t.points = R.onTime; v.missed = 0; } else t.helped = true; // manager đỡ hộ: không tính điểm
    }
    if (c.queued) { c.queued = false; c.need = true; }
    c.due = null;
    c.wait = null;
    onChange(c.id);
    return m.n;
  }
  // thả cảm xúc: không tính là trả lời. sua tăng lên để máy đang mở nhận bản mới của tin cũ
  function tha(cid, ai, n, hinh) {
    const m = (db.msgs[cid] || []).find((x) => x.n === n && x.from !== "nhac");
    if (!m || !CAM_XUC.includes(hinh)) throw new Error("Không thả được cảm xúc cho tin này.");
    m.cx ||= {}; if (m.cx[ai] === hinh) delete m.cx[ai]; else m.cx[ai] = hinh;
    m.sua = ++db.seq; onChange(cid);
  }
  const react = (v, cid, n, hinh = "❤️") => tha(need(v, cid).id, v.id, n, hinh);
  const khachTha = (zid, n, hinh) => { const c = db.customers.find((x) => x.zid === zid); if (c) tha(c.id, "kh", n, hinh); };
  // nhóm Magnet về một khách: manager, NMG đang giữ khách và H·ai nhắn riêng với nhau. NMG nhận khách sau không đọc được đoạn cũ.
  // them = { via: "hai" } là lời H·ai (by = người nhờ); cau, ky, toi: câu nháp chờ đồng ý, soạn khi tin khách cuối là số toi
  function note(v, cid, text, { tl, ...them } = {}) {
    const c = need(v, cid);
    text = clean(text, 1000);
    if (!text) throw new Error("Tin đang trống.");
    const m = add(c, { from: "nhac", by: v.id, to: c.owner, text, ...them, ...traLoi(c, tl, true) });
    if (!them.via) (c.doc ||= {})[v.id] = m.n;
    onChange(c.id);
    return m;
  }
  // ---------- nhóm ở trang danh sách: mỗi NMG một nhóm riêng với manager, các NMG không thấy nhau. to "*" = manager nhắn mọi NMG ----------
  const thayChung = (v, m) => isManager(v) || m.to === v.id || m.to === "*";
  function nhanChung(v, text, to, tl) {
    text = clean(text, 1000);
    if (!agent(v?.id) || v.off) throw new Denied("Chưa đăng nhập.");
    if (!text) throw new Error("Tin đang trống.");
    if (!isManager(v)) to = v.id; else { const a = agent(to); if (to !== "*" && (!a || a.off || a.role !== "nmg")) throw new Error("Chưa rõ nhắn cho ai."); }
    const l = (db.chung ||= []), m = { n: ++db.seq, at: now(), by: v.id, to, text, ...(l.some((x) => x.n === tl && thayChung(v, x)) ? { tl } : {}) }; l.push(m); if (l.length > 2000) l.shift();
    v.docChung = m.n; onChange(null);
  }
  const chung = (v) => (v.off ? [] : (db.chung || []).filter((m) => thayChung(v, m)).slice(-60).map((m) => ({ n: m.n, at: m.at, from: "nhac", text: m.text, me: m.by === v.id, sig: signOf(agent(m.by)), ...trich(m, (db.chung || []).find((x) => x.n === m.tl && thayChung(v, x))), ...(isManager(v) ? { by: agent(m.by).role === "nmg" ? m.by : null, to: m.to, den: m.to === "*" ? "mọi người" : signOf(agent(m.to)) } : {}) })));
  function docChung(v) { const n = (db.chung || []).findLast((m) => thayChung(v, m))?.n || 0; if (n > (v.docChung || 0)) { v.docChung = n; onChange(null); } }
  function docNhom(v, cid) { const c = need(v, cid), l = moiCua(v, c); if (l) { (c.doc ||= {})[v.id] = l.n; onChange(c.id); } }
  // tin mới nhất trong nhóm do đồng nghiệp nhắn mà người này chưa xem
  const moiCua = (v, c) => (db.msgs[c.id] || []).findLast((m) => m.from === "nhac" && !m.via && m.by !== v.id && m.n > (c.doc?.[v.id] || 0) && visible(v, m));
  // tin đầu tiên trong đoạn chat với khách mà người này chưa xem; đã tự nhắn tin nào thì coi như đã xem tới đó
  const tinMoi = (v, c) => { const l = db.msgs[c.id] || [], den = Math.max(c.xem?.[v.id] || 0, l.findLast((m) => m.from !== "nhac" && m.by === v.id)?.n || 0); return l.find((m) => m.from !== "nhac" && m.n > den)?.n; };
  function daXem(v, cid) { const c = need(v, cid); if (tinMoi(v, c)) { (c.xem ||= {})[v.id] = db.msgs[c.id].at(-1).n; onChange(c.id); } }
  // câu nháp còn chờ đồng ý
  const nhap = (v, cid) => { need(v, cid); return (db.msgs[cid] || []).findLast((m) => m.cau && !m.xong && visible(v, m)); };
  function xongNhap(m, cid) { m.xong = true; m.sua = ++db.seq; onChange(cid); }
  // chuyển hoặc giao lại; chỉ manager mới giao được cho người đã từng giữ khách
  function transfer(v, cid, to, reason) {
    needManager(v);
    const c = need(v, cid);
    const a = agent(to);
    if (!a || a.role !== "nmg" || a.off) throw new Error("Chưa chọn NMG nhận khách.");
    if (a.id === c.owner) throw new Error("NMG này đang giữ khách rồi.");
    c.queued = false;
    c.tries = 0;
    give(c, a, v.id, clean(reason, 200) || "manager chuyển");
    c.wait ??= now();
    onChange(c.id);
  }
  // NMG báo kết quả trong 24 giờ; manager ghi tham quan / cọc
  function mark(v, cid, what, text) {
    const c = need(v, cid);
    const t = turnOf(c);
    if (what === "report") {
      if (v.id !== c.owner) throw new Error("NMG phụ trách mới báo kết quả được.");
      text = clean(text, 500);
      if (!text) throw new Error("Kết quả đang trống.");
      add(c, { from: "nhac", by: v.id, to: v.id, text: `Kết quả: ${text}` });
      if (t?.points != null && !t.report && now() - t.at <= R.reportHours * 60 * MIN) { t.report = true; t.points += R.report; }
    } else if (what === "visit" || what === "deposit") {
      needManager(v);
      if (!t) throw new Error("Khách chưa có NMG phụ trách.");
      if (t[what]) throw new Error("Đã ghi rồi.");
      t[what] = true;
      t.points = (t.points || 0) + R[what];
      c[what] = true;
    } else throw new Error("Không rõ việc cần ghi.");
    onChange(c.id);
  }
  // mất điện thoại: không vào được, không nhận khách mới, tới khi manager gửi link đăng nhập mới
  function khoaMay(v, id) { needManager(v); const a = agent(id); if (!a || a.off || a.role !== "nmg") throw new Error("Không tìm thấy NMG này."); a.khoa = true; onChange(null); }
  function unlock(v, id) { needManager(v); const a = agent(id); if (a) { a.locked = false; a.missed = 0; onChange(null); } }
  function busy(v, on) { v.busy = !!on; onChange(null); }

  // cập nhật danh sách nhân sự; ai không còn trong danh sách thì mất quyền, khách của họ báo manager giao lại
  function sync(list) {
    for (const a of db.agents) if (!list.some((x) => x.id === a.id)) a.off = true;
    for (const { id, name, role, sign, phone, xung } of list) { const a = agent(id); if (a) Object.assign(a, { name, role, sign, phone, xung, off: false }); else db.agents.push({ id, name, role, sign, phone, xung }); }
    for (const c of db.customers) { const a = c.owner && agent(c.owner); if (a && (a.off || a.role !== "nmg")) { give(c, null, "hệ thống", `${a.name} không còn trong danh sách`); onChange(c.id); } }
  }

  // ---------- chạy định kỳ ----------
  function tick() {
    for (const c of db.customers) {
      if (c.queued && openHour()) { c.queued = false; auto(c, "đến giờ giao khách"); onChange(c.id); continue; }
      if (c.due && now() > c.due && openHour()) {
        const a = agent(c.owner), t = turnOf(c);
        if (t && t.points == null) t.points = 0;
        if (a) { a.missed = (a.missed || 0) + 1; if (a.missed >= R.maxMissed) a.locked = true; }
        c.tries++;
        auto(c, `quá ${R.replyMin} phút chưa trả lời`);
        onChange(c.id);
      } else if (!c.due && !c.late && c.wait && now() - c.wait > R.waitMin * MIN) { c.late = true; onChange(c.id); }
      if (c.late && !c.wait) { c.late = false; onChange(c.id); }
    }
  }

  // ---------- đọc dữ liệu (đã lọc theo quyền) ----------
  const visible = (v, m) => m.from !== "nhac" || isManager(v) || m.to === v.id;
  const cx = (m, toi) => { const l = Object.entries(m.cx || {}); return l.length ? { cx: { hinh: [...new Set(l.map((x) => x[1]))], so: l.length, toi: l.some((x) => x[0] === toi) } } : {}; };
  // NMG không thấy SĐT khách, kể cả khi nằm trong tên tệp hay địa chỉ
  const che = (v, m) => { const k = m.kem; return !k ? {} : { kem: isManager(v) || m.from !== "kh" || !k.ten ? k : { ...k, ten: hidePhone(k.ten), ...(k.diachi ? { diachi: hidePhone(k.diachi) } : {}) } }; };
  // câu trích của tin đang được trả lời: x là tin gốc, người xem không có quyền đọc x thì không có câu trích
  const trich = (m, x, ten, an = (s) => s) => (m.tl && x ? { tl: { n: x.n, ten: ten || (x.via === "hai" ? BOT_SIGN : x.sig || signOf(agent(x.by))), text: an(x.cau || x.text || moTa(x.kem)).slice(0, 120) } } : {});
  const trichTin = (v, m, cid) => { const x = m.tl && (db.msgs[cid] || []).find((y) => y.n === m.tl), kh = x?.from === "kh"; return x && (!v || visible(v, x)) ? trich(m, x, kh ? customer(cid).name : v ? "" : "Magnet", kh && v && !isManager(v) ? hidePhone : undefined) : {}; };
  const out = (v, m, cid) => ({ n: m.n, at: m.at, from: m.from, text: isManager(v) || m.from !== "kh" ? m.text : hidePhone(m.text), by: m.by && agent(m.by)?.name, me: m.by === v.id, ...(m.via ? { via: m.via } : {}), ...(m.sig || m.from === "nhac" ? { sig: m.via === "hai" ? BOT_SIGN : m.sig || signOf(agent(m.by)) } : {}), ...(m.cau ? { cau: m.cau, ky: m.ky, xong: !!m.xong } : {}), ...che(v, m), ...cx(m, v.id), ...trichTin(v, m, cid) });
  function row(v, cid) {
    const c = customer(cid);
    if (!canSee(v, c)) return null;
    const last = (db.msgs[cid] || []).findLast((m) => m.from !== "nhac"), moi = moiCua(v, c), tin = tinMoi(v, c);
    const r = { id: c.id, name: c.name, hinh: c.hinh || null, last: last ? ((o) => (o.text || moTa(o.kem)).slice(0, 90))(out(v, last, cid)) : "", at: last?.at || 0, due: c.due, wait: c.wait, khAt: (db.msgs[c.id] || []).findLast((m) => m.from === "kh")?.at || 0, late: !!c.late, visit: !!c.visit, deposit: !!c.deposit, ...(tin ? { tinMoi: tin } : {}), ...(moi ? { moi: { n: moi.n, ten: signOf(agent(moi.by)), text: moi.text.slice(0, 120) } } : {}) };
    return isManager(v) ? { ...r, owner: agent(c.owner)?.name || null, ownerId: c.owner || null, need: c.need, queued: c.queued, phone: c.phone } : r;
  }
  const list = (v) => db.customers.map((c) => row(v, c.id)).filter(Boolean).sort((a, b) => b.at - a.at);
  const open = (v, cid, limit = 50) => { need(v, cid); const l = (db.msgs[cid] || []).filter((m) => visible(v, m)), k = [false, true].flatMap((x) => l.filter((m) => (m.from === "nhac") === x).slice(-limit)); return k.sort((a, b) => a.n - b.n).map((m) => out(v, m, cid)); };
  const fresh = (v, cid, after) => (canSee(v, customer(cid)) ? (db.msgs[cid] || []).filter((m) => (m.n > after || m.sua > after) && visible(v, m)).slice(-50).map((m) => out(v, m, cid)) : []);
  const me = (v) => ({ id: v.id, name: v.name, role: v.role, sdt: v.phone || "", xung: ["anh", "chị"].includes(v.xung) ? v.xung : "", noi, busy: !!v.busy, locked: !!v.locked, ...(() => { const l = (db.chung || []).filter((m) => thayChung(v, m)), x = l.findLast((m) => m.by !== v.id); return { chung: l.at(-1)?.n || 0, chungMoi: !!x && x.n > (v.docChung || 0) }; })(), ...(isManager(v) ? {} : { score: score(v.id) }) });
  const team = (v) => (needManager(v), db.agents.filter((a) => a.role === "nmg" && !a.off).map((a) => ({ id: a.id, name: a.name, sdt: a.phone || "", score: score(a.id), busy: !!a.busy, locked: !!a.locked, holding: db.customers.filter((c) => c.owner === a.id).length })));
  // khách chỉ thấy tin của mình và tin trả lời, không thấy lời nhắc nội bộ
  const customerView = (zid) => { const c = db.customers.find((x) => x.zid === zid); return c ? (db.msgs[c.id] || []).filter((m) => m.from !== "nhac").slice(-50).map((m) => ({ n: m.n, at: m.at, me: m.from === "kh", text: m.sig ? `${m.text}  —${m.sig}`.trim() : m.text, ...(m.kem ? { kem: m.kem } : {}), ...cx(m, "kh"), ...trichTin(null, m, c.id) })) : []; };

  return { db, rule: R, BOT_SIGN, agent, signOf, hidePhone, moTa, incoming, datHinh, send, chuyenTin, react, khachTha, note, nhanChung, chung, docChung, docNhom, daXem, nhap, xongNhap, transfer, mark, unlock, khoaMay, busy, sync, tick, row, list, open, fresh, me, team, score, customerView, zidOf: (cid) => customer(cid)?.zid };
}
