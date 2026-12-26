// Trang chat của NMG và manager. Không thư viện. Dùng chung cho máy chủ thật và bản bấm thử:
// api = { me, list(), open(id), act(việc, dữ liệu), team(), on(hàm), link?(id), hai?, hist?, start?, now? }
// ảnh, tệp, vị trí, link, ghi âm, sticker trong một tin. Không dùng innerHTML với dữ liệu của khách. xem(i): mở ảnh thứ i
const ic = (d, s = 26, w = 1.8) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export function veKem(k, xem) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const img = (src, alt) => { const i = el("img"); i.loading = "lazy"; i.decoding = "async"; i.alt = alt; i.src = src; return i; };
  const hinh = (d) => { const s = el("span", "bt"); s.innerHTML = ic(d); return s; };
  const the = (href, a, ten, phu) => { const t = el(href ? "a" : "div", "the"), c = el("span", "chu"); if (href) { t.href = href; t.target = "_blank"; t.rel = "noopener noreferrer"; } c.append(el("b", "", ten), el("small", "", phu)); t.append(a, c); return t; };
  if (k.loai === "anh") {
    const l = el("div", `luoi n${Math.min(k.ds.length, 4)}`);
    k.ds.slice(0, 4).forEach((a, i) => { const b = el(xem ? "button" : "span", "o-anh"); if (xem) { b.type = "button"; b.onclick = () => xem(i); b.setAttribute("aria-label", `Xem ảnh ${i + 1} trong ${k.ds.length}`); } b.append(img(a.src, "")); if (k.ds.length === 1) b.style.aspectRatio = Math.min(1.8, Math.max(0.7, a.w / a.h)); if (i === 3 && k.ds.length > 4) b.append(el("span", "them", `+${k.ds.length - 4}`)); l.append(b); });
    return l;
  }
  if (k.loai === "tep") { const t = the(k.src, el("span", "pdf", k.ten.split(".").pop().slice(0, 4).toUpperCase()), k.ten, k.nang ? (k.nang > 1e6 ? `${(k.nang / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(k.nang / 1024))} KB`) : "Tệp"); if (k.src) t.download = k.ten; return t; }
  if (k.loai === "vitri") { const t = the(`https://www.google.com/maps?q=${k.lat},${k.lng}`, hinh('<path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>'), k.ten, k.diachi || "Mở bản đồ"); t.classList.add("dut"); return t; }
  if (k.loai === "link") return the(k.url, k.anh ? img(k.anh, "") : hinh('<path d="M10 14a4 4 0 0 0 6 .400l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.400l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'), k.ten, new URL(k.url).hostname);
  if (k.loai === "thoai") {
    const t = el("div", "thoai"), b = el("button", "nghe"), v = el("span", "song"), s = el("small", "", `0:${String(Math.round(k.giay)).padStart(2, "0")}`), a = new Audio(); let d = false;
    const ve = () => { b.innerHTML = ic(d ? '<path d="M9 6v12M15 6v12"/>' : '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>', 22, 2.4); b.setAttribute("aria-label", d ? "Dừng" : "Nghe tin thoại"); };
    a.preload = "none"; b.type = "button"; b.onclick = () => { if (d) a.pause(); else { a.src ||= k.src; a.play().catch(() => (s.textContent = "Không phát được")); } };
    a.onplay = () => { d = true; ve(); }; a.onpause = a.onended = () => { d = false; ve(); }; a.ontimeupdate = () => v.style.setProperty("--di", `${(100 * a.currentTime) / (a.duration || k.giay || 1)}%`);
    ve(); t.append(b, v, s); return t;
  }
  if (k.loai === "danhthiep") { const t = the(k.sdt && `tel:${k.sdt.replace(/[^\d+]/g, "")}`, el("span", "bt", k.ten.trim().split(" ").at(-1)[0]), k.ten, k.sdt || k.vai); t.removeAttribute("target"); t.classList.add("thiep"); return t; }
  return el("span", "to", k.hinh);
}
// Hiểu câu nhắn cho Magnet: mọi việc đều nhờ bằng lời, không có nút. Chỉ nhận khi CẢ câu là lời nhờ; còn lại là lời dặn để soạn câu trả lời.
// Bỏ dấu rồi so, nên "đúng", "dừng", "đừng", "dùng" thành một: không bao giờ coi là đồng ý.
export const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const chuan = (t) => boDau(t).replace(/[.!,“”":]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(da|em oi|magnet oi) /, "").replace(/( (em|nhe|nha|a|voi|di|luon|giup|(giup|cho|ho) (em|anh|chi|toi|minh)))+$/, "");
// "Nhắc Hương hỏi ngân sách nhé", "Báo kết quả: khách cần 3 phòng": lấy nguyên văn phần lời, còn dấu
function loiRieng(cau, { boss, khach, nmg }) {
  const goc = String(cau || "").normalize("NFC").trim(), b = boDau(goc), ten = boDau(khach).trim(), dau = (x, t) => t && x.startsWith(t) && !/^[a-z0-9]/.test(x.slice(t.length));
  const lay = (i) => { let x = goc.slice(i).replace(/^[\s:,.–-]+/, ""); for (const t of [`ve ${ten}`, ten, "la", "rang"]) if (ten && dau(boDau(x), t)) x = x.slice(t.length).replace(/^[\s:,.–-]+/, ""); return x.charAt(0).toUpperCase() + x.slice(1); };
  if (!boss) {
    const m = b.match(/^(?:da )?(?:(?:bao|bao cao|ghi) ket qua(?=[\s:,.]|$)|ket qua *:)/);
    if (m && !/^[\s:]*cho (khach|anh|chi)/.test(b.slice(m[0].length))) return { viec: "report", text: lay(m[0].length) };
    return null;
  }
  const m = b.match(/^(?:em )?(?:nhan|nhac|dan|noi|bao|nho|hoi)( tin)?( rieng| noi bo)?(?: voi| cho)?(?=[\s:,]|$)[\s:,]*/);
  if (!m) return null;
  const x = b.slice(m[0].length), k = x.match(/^(em|anh|chi|ban|nmg) /)?.[0].length || 0;
  if (dau(x, "khach") || dau(x, ten)) return null;
  for (const i of [0, k]) {
    const y = x.slice(i), ai = nmg.map((a) => [a, boDau(a.name).trim()]).map(([a, t]) => [a, dau(y, t) ? t : dau(y, t.split(" ").at(-1)) ? t.split(" ").at(-1) : ""]).filter((p) => p[1]).sort((p, q) => q[1].length - p[1].length);
    if (ai.length) return { viec: "nhan", ai: ai.filter((p) => p[1] === ai[0][1]).map((p) => p[0]), text: lay(m[0].length + i + ai[0][1].length) };
  }
  return m[2] ? { viec: "nhan", ai: [], text: lay(m[0].length) } : null;
}
export function hieu(cau, { boss = false, khach = "", nmg = [], doi = "" } = {}) {
  const k = chuan(cau);
  const ten = boDau(khach).trim(), tim = (x) => { x = x.replace(/^(em|anh|chi|ban|nmg) /, ""); const d = nmg.filter((a) => boDau(a.name).trim() === x); return d.length ? d : nmg.filter((a) => boDau(a.name).trim().split(" ").at(-1) === x); };
  if (/^(ok|oke|okay|okie|yes|dong y|duoc|gui)( em)?( gui)?$/.test(k)) return { viec: "ok" };
  if (/^(khong|ko|no|huy|thoi|khoan|dung|(khong|dung|khoan) (gui|chuyen|giao|ghi))$/.test(k)) return { viec: "khong" };
  if (doi && tim(k).length) return { viec: doi, ai: tim(k) };
  if (/^((em|magnet) )?(lam duoc gi|giup duoc gi|biet lam gi|huong dan)( (anh|chi|em|toi))?$/.test(k)) return { viec: "giup" };
  if (/^viet lai( cau)?( (anh|chi|em|toi|minh))?( dang go| go do)?$/.test(k)) return { viec: "vietlai" };
  const rieng = loiRieng(cau, { boss, khach, nmg }); if (rieng) return rieng;
  const la = (x) => ["khach", "khach nay", ten].includes(x);
  let m = k.match(/^(?:(?:soan|viet)(?: (?:giup|ho))?(?: mot| 1)?(?: cau)?(?: tra loi)?(?: khac)?|tra loi)(?: (?:cho )?(.+))?$/);
  if (m && (!m[1] || la(m[1]))) return { viec: "soan" };
  if (/^((de|cho) )?((em|anh|chi|toi|minh) )?(tu )?sua( lai)?$|^(dua|cho|chep) (cau nay )?(vao|xuong) o nhap$/.test(k)) return { viec: "sua" };
  if (/^(cho )?((em|anh|chi|toi|minh) )?(xem|mo)( lai)?( cac| tat ca)?( (anh|hinh|tep|file|link|vi tri|va))+( cua khach| khach gui| trong chat)?$/.test(k)) return { viec: "kho" };
  if ((m = k.match(/^(?:chuyen|giao) (.+)$/))) {
    const [x, y] = m[1].split(/(?:^| )(?:cho|qua|sang) /);
    if (la(m[1]) || (y && (la(x) || (!x && tim(y).length)))) return { viec: "chuyen", ai: y ? tim(y) : [], ten: y };
  }
  if ((m = k.match(/^(?:(?:ghi|ghi nhan|danh dau)(?: (.+?))?(?: da)?|(.+?) da) (tham quan|coc)( roi)?$/)) && (!(m[1] || m[2]) || la(m[1] || m[2]) || m[1] === "da")) return { viec: m[3] === "coc" ? "deposit" : "visit" };
  if (boss && (m = k.match(/^(?:moi|gui link|lay link|tao link)(?: (.+?))? dang nhap$/))) return { viec: "moi", ai: m[1] ? tim(m[1]) : [], ten: m[1] };
  if (boss && (m = k.match(/^khoa(?: het)?(?: cac)? (?:may|dien thoai)(?: cua)?(?: (.+))?$/))) return { viec: "khoa", ai: m[1] ? tim(m[1]) : [], ten: m[1] };
  return { viec: "dan" };
}
// Trong nhóm về một khách, câu không phải lời nhờ quen thuộc: là nói với H·ai hay đồng nghiệp nói với nhau?
// sau: tin ngay trước là của H·ai trả lời chính người này. ten: tên đồng nghiệp đã biết trong nhóm
export function noiVoiHai(cau, { khach = "", ten = [], sau = false } = {}) {
  const k = boDau(cau).replace(/\s+/g, " ").trim(), kh = boDau(khach).trim();
  if (/^@?h[·.-]ai(?![a-z])|^@?hai oi/.test(k)) return true;
  if (ten.some((t) => new RegExp(`^((nhan|nhac|hoi|nho|dan|bao) )?((chi|anh|em|co|chu) )?${boDau(t).trim().split(" ").at(-1)}( |,|:|$)`).test(k))) return false;
  if (/^(tra loi|soan|viet)( |$)|^noi (them|la|voi (khach|anh ay|chi ay))( |$)|^them /.test(k)) return true;
  const m = k.match(/^(?:nhan|bao|gui|noi)(?: (?:cho|voi|voi cho))? (.+)/);
  if (m && (/^(khach|anh ay|chi ay)( |$)/.test(m[1]) || (kh && m[1].startsWith(kh)))) return true;
  return sau && !/\?$|(^| )oi([ ,]|$)/.test(k);
}
// Ở trang danh sách, manager nhắn đồng nghiệp: "Hương ơi…", "Nhắc Hương…", "Mọi người ơi…". Trả về { all } hoặc { ai } hoặc null
export function goiTen(cau, nmg = []) {
  const k = boDau(cau).replace(/\s+/g, " ").trim().replace(/^(da|alo) /, "").replace(/^(nhan|nhac|hoi|nho|dan|bao)( tin)?( rieng)?( cho| voi)? /, "").replace(/^(chi|anh|em|co|chu|ban) /, "");
  if (/^(moi nguoi|ca nhom|cac ban|cac em|tat ca|ca nha)( |,|:|$)/.test(k)) return { all: true };
  const co = (t) => t && k.startsWith(t) && !/^[a-z0-9]/.test(k.slice(t.length)), du = nmg.filter((a) => co(boDau(a.name).trim())), ai = du.length ? du : nmg.filter((a) => co(boDau(a.name).trim().split(" ").at(-1)));
  return ai.length ? { ai } : null;
}
const boHai = (t) => t.replace(/^@?h[·.-]?ai( ơi)?[\s,:]+/i, "");
// Câu nhắn cho Magnet ở trang danh sách khách: hỏi về cả danh sách, hoặc nhờ việc cho một khách gọi đúng tên
export const HOI_DS = /^(con |co )?(ai|(nhung )?khach nao|may khach|bao nhieu khach|tinh hinh|tom tat|danh (sach|muc))( |$)/;
export function hieuDs(cau, { boss = false, khach = [], nmg = [], doi = "" } = {}) {
  const k = chuan(cau).replace(/\?/g, "").trim(), co = (ten) => ` ${k} `.includes(` ${boDau(ten).trim()} `), dai = (l) => l.filter((x) => co(x.name)).sort((a, b) => b.name.length - a.name.length);
  const ai = dai(khach), kh = ai[0], n = boss ? dai(nmg)[0] : null, chung = hieu(cau, { boss, nmg, doi });
  if (["ok", "khong", "giup", "moi", "khoa"].includes(chung.viec) || (doi && chung.viec === doi)) return chung;
  if (kh) {
    if (ai[1] && boDau(ai[1].name) === boDau(kh.name)) return { viec: "trung", ten: kh.name };
    const y = hieu(cau, { boss, khach: kh.name, nmg }), ten = boDau(kh.name).trim();
    if (["soan", "chuyen", "visit", "deposit", "nhan", "report"].includes(y.viec)) return { ...y, kh: kh.id };
    if (k.endsWith(ten) && /^(mo|xem|vao|chat)( (chat|khach|doan chat|voi|cua))*$/.test(k.slice(0, -ten.length).trim())) return { viec: "mo", kh: kh.id };
    return { viec: "mot", kh: kh.id };
  }
  if (["soan", "chuyen", "visit", "deposit", "nhan", "report"].includes(chung.viec) && !/ nao|^hoi /.test(k)) return { viec: "thieu" };
  if (/diem/.test(k)) return { viec: "diem", n: n?.id };
  if (n) return { viec: "loc", loc: "nmg", n: n.id };
  for (const [loc, re] of [["late", /qua (han|2 gio|lau)|tre |lau nhat|gap/], ["need", /chua (giao|ai|co ai|co nguoi)|can giao/], ["deposit", /coc/], ["visit", /tham quan/], ["wait", /dang cho|cho tra loi|cho lau|ai cho|chua (duoc )?tra loi|can tra loi|tra loi ai|ai truoc/]]) if (re.test(k)) return { viec: "loc", loc };
  return { viec: /may khach|bao nhieu|tinh hinh|tom tat|tong|hom nay|co gi|danh (sach|muc)/.test(k) ? "tomtat" : "chua" };
}
export function mount(root, api) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const button = (cls, text, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
  const hm = (t) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const flat = boDau, TRA_LOI = '<path d="M9 6 3.500 11.500 9 17M4 11.500h9c4.500 0 7 2.500 7.500 7"/>', CHUYEN = '<path d="m15 6 5.500 5.500L15 17M20 11.500h-9c-4.500 0-7 2.500-7.500 7"/>';
  // ảnh đại diện: chữ cái đầu của hai từ cuối, màu cố định theo tên
  const MAU = ["#0b6bcb", "#7a4fc0", "#0b7a5b", "#b3472f", "#8a5a00", "#a83a78", "#36648b"];
  const avatar = (name, hinh) => { const a = el("span", "av", hinh ? "" : name.trim().split(/\s+/).slice(-2).map((x) => x[0]).join("").toUpperCase()); a.style.background = MAU[[...name].reduce((n, c) => n + c.codePointAt(0), 0) % MAU.length]; a.setAttribute("aria-hidden", "true"); if (hinh) { const i = el("img"); i.src = hinh; i.alt = ""; a.append(i); } return a; };
  const GUI = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21.5 12 3.4 3.6 3.3 10l12 2-12 2z"/></svg>';

  const now = api.now || Date.now;
  const ngay = (t) => { const d = new Date(t); return [d.getDate(), d.getMonth() + 1].map((x) => String(x).padStart(2, "0")).join("/"); }; // 22/12, không theo máy vì có máy ghi 22-12
  const day = (t) => { const d = new Date(t), n = new Date(now()); return `${hm(t)} ${d.toDateString() === n.toDateString() ? "Hôm nay" : `${ngay(t)}/${d.getFullYear()}`}`; };
  const gon = (t) => (new Date(t).toDateString() === new Date(now()).toDateString() ? hm(t) : ngay(t));
  const boss = api.me.role === "manager";
  const rows = new Map(), nodes = new Map(), drafts = new Map();
  let cur = null, stop = false, lastAt = 0, seen = [], pushed = false, panel = null, timer;
  root.textContent = "";
  root.className = "app"; // NMG và manager dùng chung một giao diện

  // ---------- danh sách ----------
  const side = el("section", "side"), head = el("header"), title = el("h1"), sub = el("small"), ul = el("div", "list"), none = el("p", "none");
  const find = el("label", "find"), q = el("input");
  q.type = "search"; q.id = "tim"; q.placeholder = boss ? "Tên khách hoặc NMG" : "Tên khách"; q.autocomplete = "off"; q.oninput = () => draw();
  q.setAttribute("aria-label", "Tìm khách"); find.innerHTML = ic('<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500 20.500 20.500"/>', 20, 1.8); find.append(q); find.hidden = true;
  const KINH = ic('<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500 20.500 20.500"/>', 26, 1.9), LUI = ic('<path d="M15.500 4l-8 8 8 8"/>', 28, 1.7);
  // bấm kính lúp: ô tìm hiện ngay trên title, mũi tên lui để đóng như Zalo; đóng lại thì bỏ chữ đang tìm
  const nutTim = button("tim-kh", null, () => tim(find.hidden));
  function tim(mo) { find.hidden = !mo; ten.hidden = mo; head.classList.toggle("tk", mo); nutTim.innerHTML = mo ? LUI : KINH; nutTim.setAttribute("aria-label", mo ? "Đóng tìm kiếm" : "Tìm khách"); if (mo) q.focus(); else { q.value = ""; draw(); nutTim.focus(); } }
  q.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); tim(false); } };
  nutTim.innerHTML = KINH; nutTim.setAttribute("aria-label", "Tìm khách");
  const ten = el("div", "who"); ten.append(title, sub); head.append(ten, find, nutTim);
  side.append(head, ul, none);

  // ---------- khung chat ----------
  const main = el("section", "main"), bar = el("header"), who = el("div", "who"), log = el("div", "log"), form = el("form"), box = el("textarea"), go = el("button", "go", "Gửi");
  const back = button("back", null, () => (tk ? tkMo(false) : pushed ? history.back() : leave())), fresh = button("fresh", "Xem tin mới", () => bottom());
  const toast = el("p", "toast");
  back.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.500 4l-8 8 8 8"/></svg>';
  back.setAttribute("aria-label", "Về danh sách khách");
  box.rows = 1; box.id = "tin"; box.enterKeyHint = "send";
  toast.setAttribute("role", "status"); log.setAttribute("aria-live", "polite"); fresh.hidden = true;
  const phu = (ten, d, fn) => { const b = button("phu", null, fn); b.innerHTML = ic(d); b.setAttribute("aria-label", ten); return b; };
  // nút và bảng cảm xúc, dùng chung cho ô nhắn khách và ô nhắn Magnet
  function camXuc(o, xong) {
    const bang = el("div", "emo"), nut = phu("Biểu tượng cảm xúc", '<rect x="3" y="3" width="18" height="18" rx="6"/><path d="M8.500 9.500v.5M15.500 9.500v.5M7.500 13.500c1 4 8 4 9 0z"/>', () => mo(bang.hidden)), mo = (x) => { bang.hidden = !x; nut.setAttribute("aria-expanded", x); };
    bang.append(..."😊 😄 😍 🥰 😘 😅 🤗 🙏 👍 👌 👏 💪 ❤️ 🌹 🎉 🏡 🌊 ☀️ 📍 📞 📅 ✅ ⏰ 🚗".split(" ").map((x) => button("", x, () => { o.setRangeText(x, o.selectionStart, o.selectionEnd, "end"); xong(); })));
    mo(false); return [bang, nut, mo];
  }
  const [emo, nutEmo, moEmo] = camXuc(box, () => size()), HINH_ANH = '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.700"/><path d="M3 17c4-5 6-4 8-2s5 1 10-4"/>', BA_CHAM = '<circle cx="5" cy="12" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="12" r="1.900"/>';
  const tep = el("input"); tep.type = "file"; tep.hidden = true; tep.onchange = () => { const l = [...tep.files]; tep.value = ""; if (l.length) xemTruoc(l); };
  const moTep = (loai) => { tep.accept = loai; tep.multiple = loai !== "application/pdf"; tep.click(); };
  // bảng "gửi thêm" nằm dưới ô nhập như Zalo; mở bàn phím hoặc bảng cảm xúc thì tự đóng
  const bangThem = el("div", "gui-them"), nutThem = phu("Gửi thêm", BA_CHAM, () => { moThem(bangThem.hidden); });
  const moThem = (x) => { const cuoi = log.scrollHeight - log.scrollTop - log.clientHeight < 60; bangThem.hidden = !x; nutThem.setAttribute("aria-expanded", x); if (x) { moEmo(false); box.blur(); } if (cuoi) bottom(); };
  for (const [t, mau, d, fn] of [
    ["Vị trí", "#f0948c,#d9635a", '<path d="M12 2.500a7 7 0 0 0-7 7c0 5 7 12 7 12s7-7 7-12a7 7 0 0 0-7-7zm0 9.500a2.600 2.600 0 1 1 0-5.200 2.600 2.600 0 0 1 0 5.200z"/>', guiViTri],
    ["Danh thiếp", "#55a0dd,#2c6cbd", '<path fill-rule="evenodd" d="M4.500 5h15A2.500 2.500 0 0 1 22 7.500v9a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 2 16.500v-9A2.500 2.500 0 0 1 4.500 5zM8.500 7.800a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5 16h7c0-4-7-4-7 0zm9-6.500V11h5V9.500zm0 3.500v1.500h5V13z"/>', guiThiep],
    ["Tài liệu", "#4f5bdc,#2b34a8", '<path fill-rule="evenodd" d="M7 2.500h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM8 11v1.500h8V11zm0 3.500V16h8v-1.500zM13.500 4v4h4z"/>', () => moTep("application/pdf")],
  ]) { const b = button("", null, () => { moThem(false); fn(); }), i = el("span"); i.style.background = `linear-gradient(160deg,${mau})`; i.innerHTML = `<svg viewBox="0 0 24 24" width="28" height="28" fill="#fff" aria-hidden="true">${d}</svg>`; b.append(i, t); bangThem.append(b); }
  // ---------- trả lời một tin (vuốt tin sang trái, hoặc nhấn giữ) và chuyển tiếp ----------
  const tomTat = (m) => { const k = m.kem; return m.cau || m.text || (!k ? "" : { anh: "[Hình ảnh]", thoai: "[Tin nhắn thoại]", sticker: "[Sticker]" }[k.loai] || k.ten); }, tenTin = (m) => (m.from === "kh" ? rows.get(cur)?.name : m.sig) || "", trichTin = (m) => m && { n: m.n, ten: tenTin(m), text: tomTat(m) };
  // thanh trích dẫn nằm ngay trên ô nhập
  function thanhTl(bo) {
    const d = el("div", "tl-bar"), c = el("div"), o = { d, m: null, dat(m) { o.m = m; d.hidden = !m; if (m) c.replaceChildren(el("b", "", tenTin(m)), el("small", "", tomTat(m))); } }, x = button("phu", null, () => { const m = o.m; o.dat(null); bo(m); });
    x.innerHTML = ic('<path d="M6 6l12 12M18 6 6 18"/>', 24, 1.6); x.setAttribute("aria-label", "Bỏ trả lời"); x.onmousedown = (e) => e.preventDefault(); d.append(c, x); d.hidden = true; return o;
  }
  // câu trích trong bong bóng: bấm vào thì về đúng tin gốc
  const veTl = (t, l) => { const b = button("tl", null, () => { const g = l.querySelector(`[data-n="${t.n}"]`); if (!g) return say("Tin gốc đã cũ, không còn trên màn hình."); g.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); g.classList.add("goc"); setTimeout(() => g.classList.remove("goc"), 1400); }); b.append(el("b", "", t.ten), el("span", "", t.text)); return b; };
  const tlChat = thanhTl(() => box.focus()), tlMg = thanhTl((m) => { if (mgBox.value.trim() === `@${m.sig}`) mgBox.value = ""; mgBox.oninput(); mgBox.focus(); });
  function traLoi(m) {
    if (m.from !== "nhac") { moThem(false); tlChat.dat(m); return box.focus(); }
    // trong nhóm: gọi tên người được trả lời, như Zalo
    const cu = tlMg.m?.sig; let t = mgBox.value; if (cu && t.startsWith(`@${cu} `)) t = t.slice(cu.length + 2);
    tlMg.dat(m); mgBox.value = m.me || m.via ? t : `@${m.sig} ${t}`; mgBox.oninput(); mgBox.focus();
  }
  // chép chữ, link, địa chỉ bản đồ; ảnh thì chép thẳng tấm ảnh
  function chep(m) {
    const k = m.kem, t = m.cau || m.text || k.url || `https://www.google.com/maps?q=${k.lat},${k.lng}`, xong = () => say("Đã sao chép."), hong = () => say("Máy này không cho sao chép.", true);
    if (k?.loai === "anh" && !m.text) { try { return navigator.clipboard.write([new ClipboardItem({ "image/png": thanhPng(k.ds[0].src) })]).then(xong, hong); } catch { return hong(); } }
    const o = el("textarea", "an", t), cu = document.activeElement; o.readOnly = true; root.append(o); o.select(); o.setSelectionRange(0, t.length); let duoc = false; try { duoc = document.execCommand("copy"); } catch {} o.remove(); cu?.focus?.({ preventScroll: true });
    duoc ? xong() : navigator.clipboard ? navigator.clipboard.writeText(t).then(xong, hong) : hong();
  }
  async function thanhPng(src) { const i = new Image(); i.src = src; await i.decode(); const c = el("canvas"); c.width = i.naturalWidth || 1200; c.height = i.naturalHeight || 900; c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), "image/png")); }
  // dán ảnh hoặc PDF vào ô nhắn khách: hiện bảng xem trước rồi mới gửi. Dán chữ thì trình duyệt tự làm
  box.addEventListener("paste", (e) => { const l = [...(e.clipboardData?.files || [])], a = l.filter((f) => f.type.startsWith("image/")), t = a.length ? a : l.filter((f) => f.type === "application/pdf"); if (t.length && !e.clipboardData.getData("text/plain")) { e.preventDefault(); xemTruoc(t); } });
  function bangTin(m) {
    if (panel) return; const { d, body } = sheet(m.me && m.via !== "hai" ? "Tin của bạn" : `Tin của ${tenTin(m)}`), pick = el("div", "chon"), viec = (t, p, fn) => { const b = button("dong", null, () => { d.close(); fn(); }); b.innerHTML = ic(p, 24); b.append(t); pick.append(b); };
    viec("Trả lời", TRA_LOI, () => traLoi(m)); viec("Chuyển tiếp", CHUYEN, () => chuyenTiep(m));
    if (m.text || ["anh", "link", "vitri"].includes(m.kem?.loai)) viec(m.kem?.loai === "anh" && !m.text ? "Sao chép ảnh" : "Sao chép", '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 5a2 2 0 0 0-2-2H6a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2"/>', () => chep(m));
    body.append(el("p", "gon", tomTat(m)), pick, button("ghost", "Đóng", () => d.close()));
  }
  function chuyenTiep(m) {
    const id = cur || "", noiBo = m.from === "nhac", { d, body } = sheet("Chuyển tiếp"), nho = el("div", "nho"), chon = new Map(), pick = el("div", "chon cuon"), loi = el("p", "loi"), tim = el("input"), ds = [...rows.values()].sort((a, b) => b.at - a.at);
    const gui = button("go", "Chuyển tiếp", async () => {
      if (!chon.size) return (loi.textContent = "Chọn nơi nhận trước nhé.");
      gui.disabled = true; loi.textContent = "";
      try { await api.act("chuyen", { id, n: m.n, toi: [...chon.keys()].map((k) => ({ id: k.slice(1), nhom: k[0] === "*" })) }); d.close(); say(`Đã chuyển cho ${ten()}.`); } catch (e) { gui.disabled = false; loi.textContent = e.message || "Chưa chuyển được. Thử lại nhé."; }
    }), ten = () => (chon.size > 2 ? `${chon.size} nơi` : [...chon.values()].join(" và "));
    const them = (r, nhom) => {
      const l = el("label", "dong"), o = el("input"), c = el("span", "chu"), t = nhom && !noiBo ? "nhóm Magnet" : r.name; o.type = "checkbox"; l.ten = flat(r.name);
      o.onchange = () => { const k = (nhom ? "*" : "-") + r.id; o.checked ? chon.set(k, t) : chon.delete(k); loi.textContent = ""; gui.textContent = chon.size ? `Chuyển cho ${ten()}` : "Chuyển tiếp"; };
      c.append(el("b", "", nhom ? `Nhóm Magnet về ${r.name}` : r.name), el("small", "", nhom ? "Khách không thấy" : boss && r.owner ? `Khách của ${r.owner}` : "Gửi vào Zalo của khách")); l.append(avatar(r.name, r.hinh), c, o); pick.append(l);
    };
    if (!noiBo && rows.has(id)) them(rows.get(id), true);
    for (const r of ds) if (noiBo || r.id !== id) them(r, noiBo);
    tim.type = "search"; tim.placeholder = "Tên khách"; tim.setAttribute("aria-label", "Tìm nơi nhận"); tim.oninput = () => { for (const l of pick.children) l.hidden = !l.ten.includes(flat(tim.value.trim())); }; const o = el("label", "find"); o.append(tim); o.hidden = pick.children.length < 9;
    loi.setAttribute("role", "alert"); nho.append(m.kem ? veKem(m.kem) : el("p", "gon", tomTat(m))); body.append(nho, o, pick, loi, gui, button("ghost", "Đóng", () => d.close()));
  }
  // vuốt tin sang trái để trả lời; nhấn giữ thì mở bảng Trả lời, Chuyển tiếp
  function cuChi(l) {
    let g = null, nuot = false; const cua = (e) => { const b = e.target.closest(".msg,.tb"); return b?.m?.n && b; }, bo = () => { if (g) { clearTimeout(g.h); g.b.style.transform = ""; g.b.classList.remove("vuot"); g = null; } };
    l.addEventListener("pointerdown", (e) => { nuot = false; bo(); const b = cua(e); if (b && !e.button && e.isPrimary) g = { b, x: e.clientX, y: e.clientY, h: setTimeout(() => { bo(); nuot = true; bangTin(b.m); }, 450) }; });
    l.addEventListener("pointermove", (e) => {
      if (!g) return; const dx = e.clientX - g.x;
      if (!g.q) { if (Math.hypot(dx, e.clientY - g.y) < 8) return; if (e.pointerType === "mouse" || dx > 0 || Math.abs(dx) < Math.abs(e.clientY - g.y)) return bo(); clearTimeout(g.h); g.q = true; g.b.classList.add("vuot"); l.setPointerCapture(e.pointerId); }
      g.d = Math.max(-64, Math.min(0, dx)); g.b.style.transform = `translateX(${g.d}px)`;
    });
    l.addEventListener("pointerup", () => { const m = g?.q && g.d < -44 && g.b.m; if (g?.q) nuot = true; bo(); if (m) traLoi(m); }); l.addEventListener("pointercancel", bo);
    l.addEventListener("click", (e) => { if (nuot && e.detail) { e.preventDefault(); e.stopPropagation(); } nuot = false; }, true);
    l.addEventListener("contextmenu", (e) => { const b = cua(e); if (b) { e.preventDefault(); bo(); bangTin(b.m); } });
  }
  bangThem.hidden = true; box.addEventListener("focus", () => moThem(false)); nutEmo.addEventListener("click", () => moThem(false));
  form.append(nutEmo, box, nutThem, phu("Gửi ảnh", HINH_ANH, () => moTep("image/*")), go, tep); bar.append(back, who);
  // ---------- tìm tin trong đoạn chat, như Zalo: ô tìm trên title, chữ khớp tô vàng, thanh kết quả thay cho ô nhập ----------
  let tk = null; // { ds: các bong bóng khớp, i: đang ở kết quả thứ mấy, ai: chỉ tin của người này }
  const tkO = el("label", "find"), tkQ = el("input"), tkBar = el("div", "tk-bar"), tkSo = el("span"), nutTk = button("tim-kh", null, () => tkMo(true)), tkNut = (t, d, fn) => { const b = phu(t, d, fn); b.onmousedown = (e) => e.preventDefault(); return b; };
  const tkAi = tkNut("Lọc theo người gửi", '<circle cx="9" cy="7" r="3.500"/><path d="M11 13.500H7a4 4 0 0 0-4 4V19h7"/><circle cx="16" cy="16" r="3.500"/><path d="m18.700 18.700 2.300 2.300"/>', tkChon), tkXuong = tkNut("Kết quả mới hơn", '<path d="m6 9 6 6 6-6"/>', () => tkDi(1)), tkLen = tkNut("Kết quả cũ hơn", '<path d="m6 15 6-6 6 6"/>', () => tkDi(-1));
  nutTk.innerHTML = KINH; nutTk.setAttribute("aria-label", "Tìm tin nhắn"); tkO.innerHTML = find.innerHTML; tkO.querySelector("input").remove(); tkO.append(tkQ); tkO.hidden = tkBar.hidden = true; tkSo.setAttribute("role", "status");
  tkQ.type = "search"; tkQ.placeholder = "Tìm tin nhắn"; tkQ.autocomplete = "off"; tkQ.enterKeyHint = "search"; tkQ.setAttribute("aria-label", "Tìm tin nhắn"); tkQ.oninput = () => tkLoc(); tkBar.append(tkAi, tkSo, tkXuong, tkLen); bar.append(tkO, nutTk);
  tkQ.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); tkMo(false); } if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); tkDi(e.shiftKey ? 1 : -1); } };
  function tkMo(mo) {
    if (mo === !!tk) return; const id = cur; tk = mo ? { ds: [], i: -1, ai: "" } : null; bar.classList.toggle("tk", mo); who.hidden = nutTk.hidden = form.hidden = mo; tkO.hidden = tkBar.hidden = !mo; tkQ.value = ""; tkXoa(); tkAi.classList.remove("on");
    if (!mo) { back.setAttribute("aria-label", "Về danh sách khách"); fresh.hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 60; return; }
    back.setAttribute("aria-label", "Đóng tìm kiếm"); moEmo(false); moThem(false); tlChat.dat(null); tkLoc(); tkQ.focus();
    // lúc mở chat chỉ tải 50 tin cuối; tìm thì phải có cả đoạn
    const t = tk; if (seen.filter((m) => m.from !== "nhac").length >= 50) api.act("het", { id }).then((l) => { if (tk === t && cur === id) { add(l, true); tkLoc(); } }).catch(() => say("Mới tìm được trong 50 tin gần nhất.", true));
  }
  const tkXoa = () => { for (const m of log.querySelectorAll("mark")) { const p = m.parentNode; m.replaceWith(m.textContent); p.normalize(); } log.querySelector(".dang")?.classList.remove("dang"); };
  // gõ không dấu thì tìm cả chữ có dấu; gõ có dấu thì khớp đúng dấu
  function tkLoc(giu) {
    if (!tk) return; const cu = giu && tk.ds[tk.i]?.dataset.n, k = tkQ.value.normalize("NFC").trim().toLowerCase(), dau = boDau(k) !== k, gap = (c) => (dau ? c.toLowerCase() : boDau(c)); tkXoa(); tk.ds = [];
    for (const b of k || tk.ai ? log.querySelectorAll(".msg[data-n]") : []) {
      if (!b.m || (tk.ai && tenTin(b.m) !== tk.ai)) continue; let co = !k;
      if (k) for (const o of b.querySelectorAll(":scope>p,.the b,.the.dut small")) {
        const w = document.createTreeWalker(o, 4), nut = []; while (w.nextNode()) if (!w.currentNode.parentNode.closest(".sig")) nut.push(w.currentNode);
        for (const t of nut) {
          let chu = "", vt = [], s = t.data; for (let i = 0; i < s.length; i++) { const g = gap(s[i]); for (const x of g) { chu += x; vt.push(i); } }
          const cho = []; for (let i = chu.indexOf(k); i >= 0; i = chu.indexOf(k, i + k.length)) cho.push([vt[i], vt[i + k.length - 1] + 1]);
          for (const [a, z] of cho.reverse()) { const r = document.createRange(); r.setStart(t, a); r.setEnd(t, z); r.surroundContents(el("mark")); co = true; }
        }
      }
      if (co) tk.ds.push(b);
    }
    tk.i = tk.ds.length - 1; if (cu) { const j = tk.ds.findIndex((b) => b.dataset.n === cu); if (j >= 0) tk.i = j; } tkHien();
  }
  function tkHien() {
    const n = tk.ds.length; log.querySelector(".dang")?.classList.remove("dang"); tkSo.textContent = n ? `Kết quả ${tk.i + 1}/${n}` : tkQ.value.trim() || tk.ai ? "Không tìm thấy" : ""; tkXuong.disabled = tk.i >= n - 1; tkLen.disabled = tk.i <= 0;
    if (n) { tk.ds[tk.i].classList.add("dang"); tkCuon(); }
  }
  const tkCuon = () => { const b = tk?.ds[tk.i]; if (b) log.scrollTop = b.offsetTop - log.offsetTop - (log.clientHeight - b.offsetHeight) / 2; };
  function tkDi(d) { const i = tk.i + d; if (tk.ds[i]) { tk.i = i; tkHien(); } }
  function tkChon() {
    const { d, body } = sheet("Tin của ai"), pick = el("div", "chon"), dat = (t) => () => { d.close(); tk.ai = t; tkAi.classList.toggle("on", !!t); tkAi.setAttribute("aria-label", t ? `Đang lọc tin của ${t}` : "Lọc theo người gửi"); tkLoc(); };
    pick.append(button("dong", "Tất cả", dat("")), ...[...new Set(seen.filter((m) => m.from !== "nhac").map(tenTin))].map((t) => button("dong", t, dat(t)))); body.append(pick, button("ghost", "Đóng", () => d.close()));
  }
  main.append(bar, log, fresh, emo, tlChat.d, form, tkBar, bangThem); cuChi(log); root.append(side, main, toast);
  menu();

  const say = (text, bad, ms = 5000) => { toast.textContent = text; toast.className = bad ? "toast bad" : "toast"; clearTimeout(timer); timer = setTimeout(() => (toast.textContent = ""), ms); };
  const act = (name, data) => Promise.resolve().then(() => api.act(name, data)).catch((e) => { say(e.message || "Chưa gửi được. Thử lại nhé.", true); throw e; });

  // ---------- góc phải: logo Magnet, kéo khung chat với Magnet ra: về khách đang mở, hoặc về cả danh sách khách ----------
  function menu() {
    const w = el("div", "menu"), b = button("logo", null, () => keo(true));
    // logo MG màu bản nền trắng, nằm trong hình tròn
    b.innerHTML = '<svg class="mg" viewBox="0 0 512 512" width="40" height="40" aria-hidden="true"><path fill="#0f172a" d="M58 311V211A53 53 0 0 1 146 171.200A53 53 0 0 1 234 211V311H198V211A17 17 0 0 0 164 211V299H128V211A17 17 0 0 0 94 211V311ZM418 158H362A98 98 0 0 0 362 354H418V318H362A62 62 0 0 1 362 194H418Z"/><path fill="var(--cuc)" d="M58 311H94V354H68A10 10 0 0 1 58 344ZM198 311H234V344A10 10 0 0 1 224 354H198ZM418 158H444A10 10 0 0 1 454 168V234H418ZM418 278H454V344A10 10 0 0 1 444 354H418Z"/></svg><svg class="mui" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    w.append(b); root.append(w);
  }
  // ---------- khung chat với Magnet: thân rộng hết khung, title chiếm 2/3 phải, 1/3 trái vẫn là title của khách ----------
  // Ở một khách: nhóm riêng của manager, NMG đang giữ khách và H·ai; tin nằm trên máy chủ, cả nhóm thấy, khách không thấy.
  // Ở trang danh sách: mỗi NMG một nhóm với manager và H·ai (nhom), mở ra thấy ngay việc cần làm gấp.
  // loi: phần chỉ người này thấy (lời nhắc, việc của manager, hỏi danh sách), giữ trên máy này; sau = đứng sau tin nhóm số mấy.
  let dangTl = null; // tin đang được trả lời trong khung Magnet, chỉ có trong lúc xử lý câu vừa nhắn
  const loi = new Map(), kMg = el("section", "mg-khung"), mgThan = el("div", "mg-than"), mgLog = el("div", "mg-log"), mgForm = el("form", "send"), mgBox = el("textarea"), mgDong = button("mg-dong", null, () => keo(false));
  { const dau = el("header"), gui = el("button", "go mg-gui"), [bang, nutBang, moBang] = camXuc(mgBox, () => mgBox.oninput()), logo = root.querySelector(".logo");
    mgDong.innerHTML = logo.innerHTML; mgDong.setAttribute("aria-label", "Đóng khung Magnet");
    gui.innerHTML = GUI; gui.setAttribute("aria-label", "Nhắn Magnet"); mgBox.rows = 1; mgBox.id = "tin-mg"; mgBox.placeholder = "Tin nhắn"; mgBox.setAttribute("aria-label", "Nhắn Magnet"); mgBox.enterKeyHint = "send";
    kMg.setAttribute("aria-label", "Chat với Magnet"); mgLog.setAttribute("aria-live", "polite");
    dau.append(mgDong); mgForm.append(nutBang, mgBox, gui); mgThan.append(mgLog, bang, tlMg.d, mgForm); cuChi(mgLog); kMg.append(dau, mgThan); main.append(kMg);
    for (const x of [who, ten]) x.addEventListener("click", (e) => { if (!e.target.closest("a")) keo(false); }); kMg.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); keo(false); } };
    mgBox.oninput = () => { mgBox.style.height = "auto"; mgBox.style.height = `${Math.min(mgBox.scrollHeight, 110)}px`; mgForm.classList.toggle("co", !!mgBox.value.trim()); };
    mgBox.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); mgForm.requestSubmit(); } };
    mgForm.onsubmit = (e) => { e.preventDefault(); const t = mgBox.value.trim(); if (!t) return mgBox.focus(); if (!cur && cho("")) return; moBang(false); mgBox.value = ""; mgBox.oninput(); dangTl = tlMg.m; tlMg.dat(null); try { nghe(t); } finally { dangTl = null; } }; }
  function cho(id) { return !!loi.get(id)?.at(-1)?.cho; }
  function keo(mo) {
    const dang = root.classList.contains("keo"); if (mo === dang) return; heXong(); clearTimeout(henHe); bung?.xong(); // khách đang bung ra hoặc thu về thì cho xong ngay
    // điện thoại ở trang danh sách: khung nằm trên danh sách; còn lại nằm trên khung chat
    if (mo) { (cur || getComputedStyle(main).display !== "none" ? main : side).append(kMg); kMg.offsetWidth; if (!cur) who.replaceChildren(el("h1", "", "Khách hàng")); }
    const o = kMg.parentNode; root.classList.toggle("keo", mo); o.classList.toggle("co-mg", mo);
    for (const x of o === side ? [ul, none, nutTim, find] : [log, fresh, emo, form, bangThem, nutTk]) x.inert = mo; // đang bị khung Magnet che
    if (mo) { toast.textContent = ""; if (o === side && !find.hidden) tim(false); if (cur) { chua.delete(cur); docNhom(); } else nhacDs(); cham(); mgLog.cuoi = !!cur || !!api.me.chungMoi; if (!mgLog.cuoi) mgLog.scrollTop = 0; veMg(); if (!root.classList.contains("theo")) mgDong.focus({ preventScroll: true }); } else { mgBox.value = ""; tlMg.dat(null); mgBox.oninput(); if (!cur) who.textContent = ""; xemTin(); root.querySelector(".logo").focus({ preventScroll: true }); }
  }
  // logo nhún 5 lần mà chưa ai bấm: khung Magnet từ từ hé ra một phần tư, dừng nửa giây rồi đóng nhanh; sau đó cứ 30 giây hé một lần. Chỉ là hé: chưa tính là đã xem
  let henHe = 0;
  const heXong = (nhanh) => { root.classList.toggle("he-ve", nhanh === true); if (!root.classList.contains("he")) return; root.classList.remove("he"); kMg.removeAttribute("aria-hidden"); };
  function lichHe(ms) { clearTimeout(henHe); henHe = setTimeout(he, ms); }
  function he() {
    if (stop || root.classList.contains("keo") || !root.querySelector(".logo").classList.contains("co-nhac")) return;
    // đang gõ, đang tìm, đang mở bảng, đang chạm hay đang cuộn thì không chen vào, lát nữa thử lại
    if (document.hidden || !root.offsetWidth || bung || tk || !find.hidden || !emo.hidden || !bangThem.hidden || document.querySelector("dialog[open]") || document.activeElement?.closest("input,textarea") || Date.now() - chamCuoi < 2500) return lichHe(3000);
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    (cur || getComputedStyle(main).display !== "none" ? main : side).append(kMg); veMg(true); mgLog.scrollTop = cur ? mgLog.scrollHeight : 0; kMg.setAttribute("aria-hidden", "true"); root.classList.remove("he-ve"); kMg.offsetWidth; root.classList.add("he");
    henHe = setTimeout(() => { heXong(true); lichHe(3e4); }, 1500); // ra 1 giây, dừng nửa giây
  }
  let chamCuoi = 0; for (const t of ["pointerdown", "pointerup", "wheel"]) root.addEventListener(t, () => (chamCuoi = Date.now()), { capture: true, passive: true });
  for (const l of [ul, log]) l.addEventListener("scroll", () => (chamCuoi = Date.now()), { passive: true });
  root.addEventListener("click", (e) => { if (root.classList.contains("he") && e.target.closest(".mg-khung")) { e.stopPropagation(); e.preventDefault(); keo(true); } }, true); // bấm vào phần đang hé thì mở luôn
  // bàn phím đóng mở làm khung tin đổi chiều cao: đang ở cuối thì vẫn ở cuối
  for (const l of [log, mgLog]) { let cao = 0; l.cuoi = true; l.addEventListener("scroll", () => { if (l.clientHeight === cao) l.cuoi = l.scrollHeight - l.scrollTop - cao < 40; }, { passive: true }); new ResizeObserver(() => { cao = l.clientHeight; if (l === log && tk?.ds.length) tkCuon(); else if (l.cuoi) l.scrollTop = l.scrollHeight; }).observe(l); }
  root.addEventListener("mousedown", (e) => { if (e.target.closest("form.send .go")) e.preventDefault(); }); // giữ bàn phím
  // kéo khung bằng ngón tay; vuốt nhanh thì theo hướng vuốt, thả chậm thì về phía gần hơn
  { let g = null, chan = false; 
    root.addEventListener("pointerdown", (e) => { chan = false; g = null; const t = e.target, mo = root.classList.contains("keo"), dau = t.closest("header,.menu"); if (e.button || !e.isPrimary || dau?.classList.contains("tk") || t.closest("input,textarea,.emo,dialog") || !(mo ? t.closest(".mg-khung") : dau) || (e.pointerType === "mouse" && !dau)) return; g = { x: e.clientX, y: e.clientY, mo, dau, v: 0, t: e.timeStamp, cu: e.clientX }; });
    root.addEventListener("pointermove", (e) => {
      if (!g) return; const dx = e.clientX - g.x;
      if (!g.q) {
        if (Math.hypot(dx, e.clientY - g.y) < 8) return; if (Math.abs(dx) < Math.abs(e.clientY - g.y) || dx > 0 !== g.mo) return (g = null);
        root.setPointerCapture(e.pointerId); root.classList.add("theo"); if (!g.mo) keo(true); g.x = e.clientX; g.q = g.dau ? kMg.firstChild.offsetWidth - 94 : kMg.offsetWidth; chan = true;
      }
      const dt = e.timeStamp - g.t; if (dt > 0) { g.v = (e.clientX - g.cu) / dt; g.t = e.timeStamp; g.cu = e.clientX; } root.style.setProperty("--k", (g.k = Math.max(0, Math.min(1, +g.mo - (e.clientX - g.x) / g.q))));
    });
    const tha = (e) => { const d = g; g = null; if (!d?.q) return; const v = e.timeStamp - d.t > 80 ? 0 : d.v, mo = e.type === "pointercancel" ? d.mo : Math.abs(v) > 0.4 ? v < 0 : d.k > 0.5; root.classList.remove("theo"); root.style.removeProperty("--k"); if (!mo) keo(false); };
    root.addEventListener("pointerup", tha); root.addEventListener("pointercancel", tha);
    root.addEventListener("click", (e) => { if (chan) { chan = false; e.stopPropagation(); e.preventDefault(); } }, true); }
  // lời nhắc của mọi khách, đọc ở trang danh sách thì coi như đã xem
  function nhacDs() {
    taiChung();
    const can = [...chua.keys()].filter((id) => rows.get(id)?.need); chua.clear(); for (const r of moiNhat()) daBao.set(r.id, r.moi.n);
    if (can.length === 1 && !treo.has("")) treo.set("", { doi: "chuyen", kh: can[0] });
  }
  // tải tin nhóm ở trang danh sách khi có tin mới hơn tin đang giữ
  async function taiChung() {
    const n = api.me.chung || 0;
    if (n > nChung) { nChung = n; try { nhom = await api.act("chung", {}); veMg(); } catch { nChung = 0; return; } }
    if (!stop && !cur && root.classList.contains("keo") && api.me.chungMoi && docN !== n) { docN = n; Promise.resolve().then(() => api.act("docChung", {})).catch(() => (docN = 0)); }
  }
  // H·ai nói như người: mỗi tin một ý, không gạch đầu dòng; nhắc tới khách nào thì kèm thẻ bấm vào đoạn chat của khách đó
  const noiTen = (l, chu = "và") => l.map((x) => x.name || x).join(", ").replace(/, ([^,]*)$/, ` ${chu} $1`);
  const veKhach = (r) => {
    const ai = boss ? r.owner : "Mình", m = r.due && Math.ceil((r.due - now()) / 60000), noi = r.last && (r.last[0] === "[" ? `vừa gửi ${r.last}.` : `${/\?\s*$/.test(r.last) ? "hỏi" : "nhắn"} “${r.last}”.`);
    if (!r.need && !r.wait) return `${r.name} ${r.deposit ? "đã cọc" : r.visit ? "đã tham quan" : "đã được trả lời"}.${r.last ? ` Tin cuối: “${r.last}”.` : ""}`;
    return `${r.name} ${noi || "đang chờ."} ${r.need || !ai ? "Chưa ai trả lời, cần giao cho NMG." : `${ai} chưa trả lời${r.late ? ", đã quá 2 giờ" : m > 0 ? `, còn ${m} phút` : ""}.`}`;
  };
  // việc cần làm ngay, tính từ những khách người này được xem
  function viecGap() {
    const l = [...rows.values()].map((r) => [r, r.need ? 0 : r.late ? 1 : r.due && !boss ? 2 : r.wait ? 3 : 9]).filter((x) => x[1] < 9).sort((a, b) => a[1] - b[1] || a[0].wait - b[0].wait).map((x) => x[0]), dau = l.slice(0, 4), goi = [api.me.xung, api.me.name].filter(Boolean).join(" ");
    const moi = (r) => (r.moi ? [{ text: `${r.moi.ten} nhắn về ${r.name}: “${r.moi.text}”` }] : []);
    return [{ text: `${goi[0].toUpperCase() + goi.slice(1)} ơi, ${l.length ? `chúng ta có ${l.length} khách đang cần gấp: ${noiTen(l.length > 5 ? [...dau, `${l.length - 4} khách nữa`] : l)}.` : "hiện chưa có khách nào cần gấp ạ."}`, ky: api.hai && "H·ai" },
      ...dau.flatMap((r) => [{ text: veKhach(r) }, ...moi(r), { khach: r.id }]), ...[...rows.values()].filter((r) => r.moi && !dau.includes(r)).slice(0, 3).flatMap((r) => [...moi(r), { khach: r.id }]),
      ...(l.length > 4 ? [{ text: `Còn ${l.length - 4} khách nữa. Anh/chị nhắn “Ai đang chờ trả lời?” để em gửi tiếp ạ.` }] : [])];
  }
  // tin đồng nghiệp nhắn trong nhóm mà chưa xem
  const moiNhat = () => [...rows.values()].filter((r) => r.moi && daBao.get(r.id) !== r.moi.n);
  function docNhom() { const r = rows.get(cur); if (r?.moi && daDoc !== r.moi.n) { daDoc = r.moi.n; Promise.resolve().then(() => api.act("doc", { id: cur })).catch(() => (daDoc = 0)); } }
  // Magnet nhắc việc: logo nhún nhảy, mở khung ra xem thì tắt. Mỗi việc chỉ nhắc một lần.
  const treo = new Map(), chua = new Map(), daNhac = new Map(), daBao = new Map(); let daDoc = 0, nhom = [], nChung = 0, docN = 0, gap = "";
  const xung = (t) => (api.me.xung ? t.replace(/Anh\/chị/g, api.me.xung[0].toUpperCase() + api.me.xung.slice(1)).replace(/anh\/chị/g, api.me.xung) : t);
  function nhac(r) {
    const con = r.due && Math.ceil((r.due - now()) / 60000);
    if (r.need) return boss && ["need", `Chưa ai trả lời ${r.name}. Anh/chị muốn giao cho ai ạ?`];
    if (r.late) return ["late", `${r.name} đã chờ quá 2 giờ rồi ạ.`];
    if (boss || !r.wait) return null;
    if (con > 0 && con <= 5) return ["due", `Còn ${con} phút là ${r.name} chuyển cho người khác. Anh/chị trả lời giúp em nhé.`];
    return now() - r.wait >= 3e5 && ["wait", `${r.name} đang chờ trả lời. Anh/chị cần em soạn giúp không ạ?`];
  }
  function quet() {
    for (const r of rows.values()) {
      const n = nhac(r), k = n && `${n[0]} ${r.wait}`;
      if (!n) { chua.delete(r.id); continue; }
      if (daNhac.get(r.id) === k) continue;
      const l = loi.get(r.id) || [], i = l.findIndex((x) => x.cho); loi.set(r.id, l); daNhac.set(r.id, k);
      l.splice(i < 0 ? l.length : i, 0, { text: n[1], sau: r.id === cur ? cuoiNhom() : 1e15 }); if (!treo.has(r.id) && ["need", "wait"].includes(n[0])) treo.set(r.id, n[0] === "need" ? { doi: "chuyen" } : { soan: true });
      if (r.id === cur && root.classList.contains("keo")) veMg(); else chua.set(r.id, n[1]);
    }
    if (root.classList.contains("keo")) { if (cur) docNhom(); else { nhacDs(); if (gap !== JSON.stringify(viecGap())) veMg(); } }
    cham();
  }
  function cham() {
    const b = root.querySelector(".logo"), co = cur ? chua.has(cur) || (!!rows.get(cur)?.moi && !root.classList.contains("keo")) : chua.size + moiNhat().length > 0 || (!!api.me.chungMoi && !root.classList.contains("keo"));
    if (co !== b.classList.contains("co-nhac")) { if (co) lichHe(14000); else clearTimeout(henHe); } // 5 lần nhún, mỗi lần 2,8 giây
    b.classList.toggle("co-nhac", co); b.setAttribute("aria-label", "Chat với Magnet" + (co ? ", có tin mới" : ""));
  }
  const quen = (id) => { loi.delete(id); treo.delete(id); chua.delete(id); daNhac.delete(id); daBao.delete(id); };
  function veMg(he) {
    if ((cur && !rows.has(cur)) || !(he === true || root.classList.contains("keo"))) return;
    const r = rows.get(cur), l = [...(loi.get(cur || "") || [])], tin = cur ? seen.filter((m) => m.from === "nhac") : nhom, hai = "Em là H·ai. ";
    const dau = cur && { text: `${api.hai ? hai : ""}${boss ? (r.owner ? `${r.owner}, anh/chị` : "Anh/chị") : "Anh/chị, manager"}${api.hai ? " và em" : ""} nhắn riêng về ${r.name} ở đây, ${r.name} không thấy ạ.` }, ds = cur ? [dau] : viecGap(); if (!cur) gap = JSON.stringify(ds);
    for (const m of tin) { while (l.length && (l[0].sau || 0) < m.n) ds.push(l.shift()); ds.push(m); }
    ds.push(...l);
    const cho0 = mgLog.scrollTop; mgLog.replaceChildren(...ds.map((m) => {
      if (m.khach) { const k = rows.get(m.khach), t = button("tb mo-khach", null, () => show(m.khach, t)), c = el("span", "chu"); if (!k) return ""; c.append(el("b", "", k.name), el("small", "", m.phu || "Mở đoạn chat")); t.append(avatar(k.name, k.hinh), c); return t; }
      const ai = m.via === "hai", toi = m.me && !ai, b = el("div", `tb${toi ? " toi" : ""}${m.wait ? " wait" : ""}`), p = el("p"), goi = m.tl && m.text.startsWith(`@${m.tl.ten} `) ? m.tl.ten.length + 1 : 0; if (m.tl) b.append(veTl(m.tl, mgLog)); if (m.n) { b.m = m; b.dataset.n = m.n; }
      if (goi) p.append(el("span", "goi", m.text.slice(0, goi))); p.append(m.n || m.me ? m.text.slice(goi) : xung(m.text)); b.append(p); if (m.ky && !m.cau) p.append("  ", el("span", "sig", `—${m.ky}`));
      if (m.n && !toi && !m.cau) p.append("  ", el("span", "sig", `—${m.sig}`)); // người khác nhắn: ký tên ở cuối như trong chat với khách
      if (m.cau) { const c = el("p", "cau", m.cau); c.append("  ", el("span", "sig", `—${m.ky}`)); b.append(c); if (!m.xong && m === tin.at(-1)) b.append(el("p", "duoi", xung("Anh/chị nhắn OK để em gửi, hoặc nhắn câu anh/chị muốn nói ạ."))); }
      if (m.kem) for (const k of [].concat(m.kem)) b.append(veKem(k, (i) => xemAnh(k.ds[i].src)));
      if (toi && m.den) b.append(el("small", "", `Gửi ${m.den}`));
      if (cur && m.rieng) b.append(el("small", "", xung("Chỉ mình anh/chị thấy")));
      return b;
    }));
    mgLog.scrollTop = mgLog.cuoi ? mgLog.scrollHeight : cho0;
    mgBox.oninput();
  }
  const cuoiNhom = () => (cur ? seen.findLast((m) => m.from === "nhac") : nhom.at(-1))?.n || 0;
  // một lời nhắn trong khung Magnet. treo: việc riêng đang chờ người này đồng ý (ok), chọn tên (doi) hoặc nhờ soạn (soan)
  function nghe(t) {
    mgLog.cuoi = true;
    const id = cur || "", tat = [...rows.values()].sort((a, b) => b.at - a.at), nmg = boss ? api.team() : [], cho1 = treo.get(id), o = { boss, khach: rows.get(cur)?.name, nmg, doi: ["nhan", "report"].includes(cho1?.doi) ? "" : cho1?.doi }, hoiDs = () => hieuDs(t, { ...o, khach: tat });
    // trả lời thẳng một tin của người trong nhóm: chỉ là nhắn cho người đó, không phải lời nhờ H·ai
    const tr = dangTl; if (tr && tr.via !== "hai") return void guiNhom(t, tr.me ? tr.to : tr.by).catch(() => {});
    let y = cur ? hieu(t, o) : hoiDs();
    if (["nhan", "report"].includes(cho1?.doi) && ["dan", "chua", "mot", "loc", "thieu", "tomtat"].includes(y.viec)) y = { viec: cho1.doi, ai: [], text: t, kh: cho1.kh }; // đang hỏi "nhắn gì ạ?"
    if (cur && y.viec === "dan" && HOI_DS.test(boDau(t))) { const z = hoiDs(); if (["loc", "tomtat"].includes(z.viec)) y = z; }
    const r = rows.get(cur || y.kh || cho1?.kh), ds = nmg.filter((a) => a.id !== r?.ownerId);
    const l = loi.get(id) || [], them = (x) => l.push({ sau: cuoiNhom(), ...x }), dap = (text, x) => { if (loi.get(id) !== l) return; [].concat(text).forEach((t, i, a) => them({ ...(t.khach ? t : { text: t }), rieng: i === a.length - 1, ...x })); if ((cur || "") === id) veMg(); };
    const lam = (viec, data, xong) => { const doi = { text: "Em đang làm…", cho: true, sau: cuoiNhom() }; l.push(doi); veMg(); return Promise.resolve().then(() => api.act(viec, { id: r?.id, ...data })).then(() => xong, (e) => `Em chưa làm được: ${e.message || "anh/chị thử lại nhé."}`).then((x) => { if (loi.get(id) !== l) return; l.splice(l.indexOf(doi), 1, { text: x, rieng: true, sau: doi.sau }); if ((cur || "") === id) veMg(); }); };
    const hoiLai = (text, ok) => { treo.set(id, { ok, lai: () => hoiLai(text, ok), sau: cuoiNhom() }); dap(`${text} Anh/chị nhắn OK để em làm, không thì nhắn Không ạ.`); };
    const chon = (text, doi, d) => { treo.set(id, { doi, kh: r?.id }); const ranh = d.filter((a) => !a.locked && !a.busy).sort((a, b) => a.holding - b.holding || b.score - a.score).slice(0, 2); dap(`${text} ${doi === "chuyen" && !/trùng/.test(text) && ranh[0] ? `${noiTen(ranh)} đang giữ ít khách nhất.` : d.length < 7 ? `${noiTen(d, "hay")}?` : "Anh/chị nhắn tên giúp em ạ."}`); };
    loi.set(id, l); treo.delete(id);
    if (cur) {
      const nhom = seen.filter((m) => m.from === "nhac"), cuoi = nhom.at(-1), nhap = nhom.findLast((m) => m.cau && !m.xong), k = boDau(t), rieng = cho1?.ok && ["ok", "khong"].includes(y.viec), noi = () => guiNhom(t).catch(() => {});
      if (rieng && y.viec === "ok" && cho1.sau !== cuoiNhom()) { them({ me: true, text: t }); return cho1.lai(); } // trong nhóm vừa có tin mới: OK có thể là trả lời đồng nghiệp
      if (!rieng) {
        if (y.viec === "ok" && cho1?.soan) return hoi(t, "");
        // OK và Không chỉ dành cho câu nháp khi nháp là tin cuối, hoặc nói rõ "gửi", "đừng gửi"
        if (["ok", "khong"].includes(y.viec)) {
          if (tr?.cau && tr.n !== nhap?.n) return noi().then(() => dap("Câu này đã gửi hoặc đã có câu mới hơn ạ."));
          if (nhap && (cuoi === nhap || tr || /gui|huy/.test(k))) return guiNhom(t).then(() => api.act(y.viec === "ok" ? "duyet" : "thoi", { id, n: nhap.n })).catch((e) => dap(e.message || "Em chưa làm được. Anh/chị thử lại nhé."));
          if (y.viec === "ok" && /gui/.test(k)) { them({ me: true, text: t }); return dap(`Dạ em chưa có câu nào để gửi ${r.name}. Anh/chị nhắn em câu muốn nói nhé.`); }
          return noi().then(() => nhap && y.viec === "ok" && dap(`Câu nháp gửi ${r.name} vẫn đang chờ. Anh/chị nhắn “Gửi đi” thì em gửi ạ.`));
        }
        if (y.viec === "sua" && nhap) return guiNhom(t).then(() => dung(nhap)).catch(() => {});
        if (api.hai && ["soan", "vietlai"].includes(y.viec)) return hoi(t, y.viec === "vietlai" ? box.value.trim() : "");
        const ten = [r.owner, ...nhom.filter((m) => !m.me && m.via !== "hai").map((m) => m.sig)].filter(Boolean);
        if (y.viec === "dan" && api.hai && noiVoiHai(t, { khach: r.name, ten, sau: cuoi?.via === "hai" && cuoi.me })) return hoi(t, boHai(t));
        const la = y.viec === "nhan" && y.ai.length && !y.ai.some((a) => a.id === r.ownerId);
        if (["dan", "sua", "soan", "vietlai"].includes(y.viec) || (y.viec === "nhan" && !la) || (!boss && ["chuyen", "visit", "deposit", "moi", "khoa"].includes(y.viec))) return noi();
        if (y.viec === "report" && y.text) return Promise.resolve().then(() => api.act("mark", { id, what: "report", text: y.text })).catch((e) => dap(e.message));
      }
    }
    if (!cur) {
      const chot = cho1?.ok && y.viec === "ok";
      if (chot && cho1.sau !== cuoiNhom()) { them({ me: true, text: t }); return cho1.lai(); }
      // ai đang nói với ai: gọi tên đồng nghiệp, trả lời tin vừa tới, hoặc câu H·ai không nhận ra
      const cuoi = nhom.at(-1), traLoi = cuoi && !cuoi.me && (l.at(-1)?.sau ?? 0) < cuoi.n, goi = boss && goiTen(t, nmg), hoiAi = /\?\s*$|(^| )(may|bao nhieu|the nao|sao roi|ra sao)( |$)/.test(boDau(t)) && !/(^| )oi([ ,]|$)/.test(boDau(t));
      const gui = (to) => guiNhom(t, to).catch(() => {});
      if (cho1?.nhanGi) { const g = goiTen(t, nmg); if (g && (g.all || g.ai.length === 1)) return guiNhom(cho1.nhanGi, g.all ? "*" : g.ai[0].id).catch(() => {}); }
      if (goi && !(hoiAi && ["loc", "diem"].includes(y.viec)) && !(y.viec === "nhan" && r) && !["moi", "khoa", "chuyen"].includes(y.viec)) {
        if (goi.all) return gui("*");
        if (goi.ai.length === 1) return gui(goi.ai[0].id);
        them({ me: true, text: t }); return chon("Có mấy người trùng tên. Anh/chị nhắn đủ họ tên giúp em:", "", goi.ai), void treo.set(id, { nhanGi: t });
      }
      const chuyen = !/^@?(h[·.-]ai|hai oi)/.test(boDau(t)) && (["chua", "dan"].includes(y.viec) || (y.viec === "mot" && !hoiAi && boDau(t).trim() !== boDau(r.name)) || (["ok", "khong"].includes(y.viec) && !cho1?.ok && traLoi) || (!boss && ["thieu", "chuyen", "visit", "deposit", "nhan"].includes(y.viec)));
      if (chuyen && !boss) return gui();
      if (chuyen) {
        const to = traLoi ? cuoi.by : y.viec === "mot" ? r.ownerId : null; if (to) return gui(to);
        them({ me: true, text: t }); treo.set(id, { nhanGi: t }); return dap("Anh/chị nhắn câu này cho ai ạ? Nhắn tên NMG, hoặc “Mọi người”.");
      }
    }
    them({ me: true, text: t }); if (cur) veMg();
    if (y.viec === "ok") return cho1?.ok ? cho1.ok() : dap("Dạ chưa có việc nào đang chờ anh/chị đồng ý ạ.");
    if (y.viec === "khong") return dap("Dạ em không làm nữa ạ.");
    if (["loc", "tomtat", "diem", "mot", "mo", "thieu", "trung", "chua"].includes(y.viec) || (!cur && ["giup", "soan"].includes(y.viec))) return danhMuc(y, r, tat, nmg, dap);
    if (y.viec === "report") return y.text ? lam("mark", { what: "report", text: y.text }, `Dạ em đã báo kết quả: “${y.text}”. ${r.name} không thấy câu này ạ.`) : (treo.set(id, { doi: "report", kh: r.id }), dap(`${r.name} cần gì, hẹn khi nào ạ?`));
    if (y.viec === "nhan") {
      if (!r.owner) return dap(`${r.name} chưa có NMG phụ trách. Anh/chị giao khách trước rồi em nhắn ạ.`);
      if (y.ai.length && !y.ai.some((a) => a.id === r.ownerId)) return dap(`${r.name} đang do ${r.owner || "chưa ai"} giữ, nên ở đây chỉ nhắn được với ${r.owner || "em"} thôi ạ.`);
      if (!y.text) { treo.set(id, { doi: "nhan", kh: r.id }); return dap(`Anh/chị muốn nhắn gì cho ${r.owner} ạ?`); }
      return lam("note", { text: y.text }, `Dạ em đã nhắn ${r.owner} trong nhóm của ${r.name}: “${y.text}”.`);
    }
    if (y.viec === "giup") return dap(["Anh/chị cứ nhắn như nói chuyện, cả nhóm cùng thấy ạ.", `Cần em soạn thì nhắn “Soạn câu trả lời”. Ưng rồi thì nhắn “OK” để em gửi ${r.name}.`, boss ? "Anh/chị cũng nhờ em được: “Chuyển khách cho Tuấn”, “Khách đã tham quan”, “Khách đã cọc”." : "Xong việc thì nhắn “Báo kết quả: khách cần 3 phòng ngủ” để manager biết ạ."]);
    if (y.viec === "kho") { const kem = seen.map((m) => m.from !== "nhac" && m.kem).filter((k) => ["anh", "tep", "link", "vitri"].includes(k?.loai)); return dap(kem.length ? `Dạ đây là ảnh, tệp và link trong đoạn chat với ${r.name}:` : `Đoạn chat với ${r.name} chưa có ảnh hay tệp nào ạ.`, { kem }); }
    if (!boss) return dap("Dạ việc này manager mới làm được ạ.");
    if (y.viec === "chuyen") {
      const a = y.ai.length === 1 && y.ai[0];
      if (a && a.id === r.ownerId) return dap(`Dạ ${a.name} đang giữ khách này rồi ạ.`);
      if (!a) return chon(y.ai.length ? "Có mấy người trùng tên. Anh/chị nhắn đủ họ tên giúp em:" : `${y.ten ? "Em không thấy NMG nào tên đó. " : ""}Anh/chị muốn ${r.owner ? "chuyển" : "giao"} ${r.name} cho ai ạ?`, "chuyen", y.ai.length ? y.ai : ds);
      return hoiLai(`${r.owner ? "Chuyển" : "Giao"} ${r.name} cho ${a.name}?${r.owner ? ` ${r.owner} sẽ không còn thấy khách này và đoạn chat.` : ""}`, () => lam("transfer", { to: a.id }, `Dạ em đã ${r.owner ? "chuyển" : "giao"} ${r.name} cho ${a.name} rồi ạ.`));
    }
    if (y.viec === "moi") {
      if (!api.link) return dap("Bản chạy thử không có link đăng nhập ạ.");
      if (y.ai.length !== 1) return chon("Anh/chị muốn mời ai ạ?", "moi", y.ai.length ? y.ai : nmg);
      return api.link(y.ai[0].id).then((x) => dap(`Anh/chị gửi link này cho ${y.ai[0].name}. Link dùng một lần, trong 24 giờ:\n${x.link.startsWith("/") ? location.origin + x.link : x.link}`), (e) => dap(e.message));
    }
    if (y.viec === "khoa") {
      if (!api.link) return dap("Bản chạy thử không có máy nào để khóa ạ.");
      if (y.ai.length !== 1) return chon("Anh/chị muốn khóa máy của ai ạ?", "khoa", y.ai.length ? y.ai : nmg);
      const a = y.ai[0]; return hoiLai(`Khóa mọi máy của ${a.name}? ${a.name} thoát ngay, H·ai ngừng nhắn và ${a.name} không nhận khách mới, tới khi anh/chị mời đăng nhập lại.`, () => lam("khoaMay", { agent: a.id }, `Dạ em đã khóa mọi máy của ${a.name}. Khi có máy mới, anh/chị nhắn em “Mời ${a.name} đăng nhập” ạ.`));
    }
    // tham quan, cọc: cộng điểm cho NMG và không gỡ được, nên hỏi lại
    const v = y.viec === "visit" ? "tham quan" : "cọc";
    if (!r.owner) return dap(`${r.name} chưa có NMG phụ trách, em chưa ghi được ạ.`);
    if (r[y.viec]) return dap(`Dạ ${r.name} đã được ghi ${v} rồi ạ.`);
    hoiLai(`Ghi ${r.name} đã ${v}? ${r.owner} được cộng điểm, ghi rồi không gỡ được.`, () => lam("mark", { what: y.viec }, `Dạ em đã ghi ${r.name} ${v} rồi ạ.`));
  }
  // trả lời về danh sách khách, chỉ từ những khách người này được xem
  function danhMuc(y, r, tat, nmg, dap) {
    const the = (l, chu = !0) => l.map((x) => ({ khach: x.id, phu: `${status(x)[0]}${boss && x.owner && chu ? ` · ${x.owner} giữ` : ""}` }));
    const ke = (ai, noi, l) => dap(l.length ? [`${ai || "Có"} ${ai ? `${noi} ` : ""}${l.length} khách${ai ? "" : ` ${noi}`}: ${noiTen(l.length > 6 ? [...l.slice(0, 5), `${l.length - 5} khách nữa`] : l)}.`, ...the(l.length > 6 ? l.slice(0, 5) : l, !ai)] : ai ? `${ai} chưa giữ khách nào ạ.` : `Không có khách nào ${noi} ạ.`);
    const loc = (k) => tat.filter((x) => (k === "wait" ? x.wait || x.need : x[k])), a = nmg.find((x) => x.id === y.n);
    if (y.viec === "mo" || y.viec === "soan") { const id = r.id; keo(false); return show(id).then(() => { if (y.viec === "soan" && cur === id) { keo(true); hoi("Soạn câu trả lời giúp", ""); } }); }
    if (y.viec === "mot") return dap([veKhach(r), { khach: r.id }]);
    if (y.viec === "trung") return dap(`Có mấy khách cùng tên ${y.ten}. Anh/chị mở đúng khách rồi nhắn em ở đó giúp em ạ.`);
    if (y.viec === "thieu") return dap("Anh/chị nhắn kèm tên khách giúp em ạ.");
    if (y.viec === "diem") return dap(!boss ? `Điểm CSKH của anh/chị là ${api.me.score} ạ.` : a ? `${a.name} có ${a.score} điểm CSKH, ${a.holding ? `đang giữ ${a.holding} khách` : "chưa giữ khách nào"} ạ.` : ((l, d) => (l.length > 6 ? [`Điểm CSKH cao nhất là ${noiTen(l.slice(0, 3).map(d))}.`, `Thấp nhất là ${noiTen(l.slice(-3).map(d))}.`] : `Điểm CSKH từ cao xuống: ${noiTen(l.map(d))}.`))([...nmg].sort((p, q) => q.score - p.score), (x) => `${x.name} ${x.score}`));
    if (y.viec === "loc") return y.loc === "nmg" ? ke(a.name, "đang giữ", tat.filter((x) => x.ownerId === a.id)) : ke("", { wait: "đang chờ trả lời", late: "chờ quá 2 giờ", need: "chưa giao cho ai", visit: "đã tham quan", deposit: "đã cọc" }[y.loc], loc(y.loc));
    if (y.viec === "tomtat") {
      const n = (k) => loc(k).length, y1 = [n("wait") && `${n("wait")} khách đang chờ trả lời${n("late") ? `, trong đó ${n("late")} khách chờ quá 2 giờ` : ""}`, boss && n("need") && `${n("need")} khách chưa giao cho ai`].filter(Boolean), y2 = [n("visit") && `${n("visit")} khách đã tham quan`, n("deposit") && `${n("deposit")} khách đã cọc`].filter(Boolean);
      return dap([`Mình đang có ${tat.length} khách ạ.`, y1.length ? `${y1.join(". ")}.` : "Không ai phải chờ ạ.", ...(y2.length ? [`${y2.join(", ")}.`] : [])]);
    }
    dap([`${y.viec === "chua" ? "Em chưa hiểu câu này. " : ""}Anh/chị nhắn ${boss ? "NMG thì gọi tên, như “Hương ơi…” hoặc “Mọi người ơi…”" : "manager ngay ở đây"}.`, "Muốn hỏi em thì nhắn “Ai đang chờ trả lời?” hoặc “Tình hình hôm nay”.", `Muốn vào chat thì nhắn “Mở Minh Anh”${boss ? ", chuyển khách thì nhắn “Chuyển Minh Anh cho Tuấn”" : ", cần soạn thì nhắn “Soạn cho Minh Anh”"}.`]);
  }
  // nhắn vào nhóm: hiện ngay, không chờ máy chủ; lỗi thì trả chữ về ô nhập
  async function guiNhom(text, to) {
    const id = cur || "", l = loi.get(id) || [], tr = dangTl, tl = tr?.n, b = { me: true, wait: true, text, sau: 1e15, tl: trichTin(tr) }; dangTl = null; loi.set(id, l); l.push(b); veMg();
    try { if (id) await api.act("note", { id, text, tl }); else { await api.act("nhanChung", { text, to, tl }); nChung = 0; nhom = await api.act("chung", {}); } } catch (e) { if ((cur || "") === id && !mgBox.value) { mgBox.value = text; tlMg.dat(tr); } say(e.message || "Chưa gửi được. Thử lại nhé.", true); throw e; } finally { l.splice(l.indexOf(b), 1); if ((cur || "") === id) veMg(); }
  }
  async function hoi(noi, dan) {
    const id = cur, go = box.value.trim(); try { await guiNhom(noi); } catch { return; }
    const l = loi.get(id), doi = { text: "Em đang soạn…", cho: true, sau: 1e15 }; if (!l) return;
    l.push(doi); if (cur === id) veMg();
    let loiBao;
    try { await api.act("soan", { id, dan, cu: dan && go !== dan ? go : "" }); } catch (e) { loiBao = e.message || "Em chưa soạn được. Anh/chị thử lại nhé."; }
    if (loi.get(id) !== l) return; // khách đã chuyển đi
    l.splice(l.indexOf(doi), 1, ...(loiBao ? [{ text: loiBao, rieng: true, sau: cur === id ? cuoiNhom() : 1e15 }] : [])); if (cur === id) veMg();
  }
  function dung(c) {
    const cu = box.value.trim(), id = cur; Promise.resolve().then(() => api.act("thoi", { id, n: c.n, sua: true })).catch(() => {});
    if (cu && cu !== c.cau) loi.get(id).push({ text: `Câu anh/chị gõ dở, em giữ lại ở đây: “${cu}”`, rieng: true, sau: cuoiNhom() });
    keo(false); box.value = c.cau; size(); box.focus();
  }

  // khách không nhắn gì từ 3 ngày trở lên: kéo tới thì tên hiện ra, lắc lư rồi chìm xuống nước, khoảng một phút sau mới nổi lên lại
  const imNgay = (r) => (r.khAt && !r.wait && !r.need && !r.queued ? Math.floor((now() - r.khAt) / 864e5) : 0);
  const thay = new IntersectionObserver((l) => { for (const x of l) x.target.classList.toggle("noi", x.isIntersecting); }, { root: ul, threshold: 0.6 });
  function chim(b, co) {
    if (b.classList.contains("im") === co) return; b.classList.toggle("im", co);
    if (co) { b.append(el("span", "nuoc"), el("span", "nuoc hai")); thay.observe(b); } else { thay.unobserve(b); b.classList.remove("noi"); for (const x of b.querySelectorAll(".nuoc")) x.remove(); }
  }
  // [chữ, kiểu]: "hot" là việc gấp
  function status(r) {
    if (r.need) return ["Chưa ai trả lời, cần giao", "hot"];
    if (r.late) return ["Chờ quá 2 giờ", "hot"];
    if (r.due) { const m = Math.ceil((r.due - now()) / 60000); return [m > 0 ? `Còn ${m} phút` : "Quá hạn trả lời", "hot"]; }
    if (r.queued) return ["Giao lúc 8:00", ""];
    if (r.wait) { const m = choPhut(r); return m < 15 ? ["Chờ trả lời", "warm"] : [`Chờ ${m < 60 ? `${m} phút` : `1 giờ${m > 60 ? ` ${m % 60} phút` : ""}`}`, m < 30 ? "warm" : "hot"]; }
    const im = imNgay(r), xong = r.deposit ? "Đã cọc" : r.visit ? "Đã tham quan" : "";
    return [im >= 3 ? `${xong ? `${xong} · im` : "Im"} lặng ${im} ngày` : xong || "Đã trả lời", ""];
  }
  // vòng bụi sao quanh avatar: khách nhắn mà chưa ai trả lời. Bậc 1 vừa nhắn, 2 quá 15 phút, 3 quá 30, 4 quá 60: càng lâu càng dày, nhanh và nóng màu
  const choPhut = (r) => (r.wait && !r.queued ? Math.max(0, Math.floor((now() - r.wait) / 60000)) : -1), bacCho = (r) => { const m = choPhut(r); return m < 0 ? 0 : m < 15 ? 1 : m < 30 ? 2 : m < 60 ? 3 : 4; };
  const SAO = [1, 2, 3, 4].map((bac) => {
    let s = bac * 7919; const nn = () => (s = (s * 16807) % 2147483647) / 2147483647, f = (x) => x.toFixed(1), lop = [24 + bac * 10, 5 + bac * 2];
    return lop.map((n, j) => `<svg class="bui s${j}" viewBox="-34 -34 68 68" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
      // lớp 0: hạt bụi, dày và sáng ở đầu, thưa và mờ dần về đuôi. lớp 1: ngôi sao bốn cánh lấp lánh
      const t = j ? (i + nn() * 0.6) / n : Math.pow((i + nn()) / n, 1.5), a = -t * Math.PI * 2, k = 28.6 + (nn() - 0.5) * (j ? 4 : 1.5 + t * 6), x = Math.cos(a) * k, y = Math.sin(a) * k, r = j ? 2.4 + nn() * 1.8 : (0.7 + nn() * 1.1) * (1.3 - t * 0.6);
      return j ? `<path d="M${f(x)} ${f(y - r)}q${f(r * 0.15)} ${f(r * 0.85)} ${f(r)} ${f(r)}q${f(-r * 0.85)} ${f(r * 0.15)} ${f(-r)} ${f(r)}q${f(-r * 0.15)} ${f(-r * 0.85)} ${f(-r)} ${f(-r)}q${f(r * 0.85)} ${f(-r * 0.15)} ${f(r)} ${f(-r)}"/>` : `<circle cx="${f(x)}" cy="${f(y)}" r="${r.toFixed(2)}" opacity="${(1 - t * 0.75).toFixed(2)}"/>`;
    }).join("")}</svg>`).join("");
  });
  function rac(av, bac) {
    if ((+av.dataset.cho || 0) === bac) return; for (const x of av.querySelectorAll(".bui")) x.remove();
    if (bac) { av.dataset.cho = bac; av.insertAdjacentHTML("beforeend", SAO[bac - 1]); } else delete av.dataset.cho;
  }
  function drawRow(r) {
    let b = nodes.get(r.id);
    if (!b) { b = button("row", null, () => show(r.id)); b.hinh = r.hinh; b.append(avatar(r.name, r.hinh), el("b"), el("time"), el("span", "last"), el("i")); nodes.set(r.id, b); }
    if (b.hinh !== r.hinh) { b.hinh = r.hinh; b.firstChild.replaceWith(avatar(r.name, r.hinh)); }
    const [av, n, t, l, s] = b.children, [text, cls] = status(r); rac(av, bacCho(r));
    n.textContent = r.name; t.textContent = !r.at ? "" : gon(r.at) === "Hôm nay" ? hm(r.at) : gon(r.at); l.textContent = r.last;
    s.textContent = boss && r.owner ? `${r.owner} · ${text}` : text; s.className = cls;
    b.classList.toggle("on", r.id === cur); chim(b, imNgay(r) >= 3 && !q.value.trim() && r.id !== cur); // đang tìm thì tên phải đứng yên
    if (r.id === cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    return b;
  }
  const vachMoi = el("p", "vach", "Tin nhắn mới"), vachCu = el("p", "vach cu", "Đã xem");
  // đoạn chat đang mở và đang nhìn thấy thì tin của khách là đã xem
  let xemN = 0; const khuat = () => document.hidden || root.classList.contains("keo");
  function xemTin() { const r = rows.get(cur); if (r?.tinMoi && !khuat() && xemN !== r.tinMoi) { xemN = r.tinMoi; Promise.resolve().then(() => api.act("xem", { id: r.id })).catch(() => (xemN = 0)); } }
  document.addEventListener("visibilitychange", xemTin);
  function draw() {
    const key = flat(q.value.trim()), all = [...rows.values()].filter((r) => !key || flat(`${r.name} ${r.owner || ""}`).includes(key));
    // như Zalo: chat có tin mới nhất ở trên. Khách có tin chưa xem đứng trước, dưới vạch "Tin nhắn mới"; đang tìm thì không chia
    all.sort((a, b) => b.at - a.at); const chuaXem = key ? [] : all.filter((r) => r.tinMoi), xemRoi = chuaXem.length ? all.filter((r) => !r.tinMoi) : all;
    const want = [...(chuaXem.length ? [vachMoi, ...chuaXem.map(drawRow)] : []), ...(chuaXem.length && xemRoi.length ? [vachCu] : []), ...xemRoi.map(drawRow)];
    // chỉ dời các dòng sai chỗ, không vẽ lại cả danh sách
    want.forEach((b, i) => { if (ul.children[i] !== b) ul.insertBefore(b, ul.children[i] || null); });
    while (ul.children.length > want.length) ul.lastChild.remove();
    for (const id of nodes.keys()) if (!rows.has(id)) nodes.delete(id);
    title.textContent = "Khách hàng";
    sub.textContent = [`${rows.size} khách`, api.me.score != null && `điểm CSKH ${api.me.score}`, api.me.locked && "đang ngưng nhận khách"].filter(Boolean).join(" · ");
    none.hidden = !!want.length;
    none.textContent = key ? `Không có khách nào khớp “${q.value.trim()}”.` : "Chưa có khách nào. Khách mới sẽ hiện ngay ở đây.";
    root.classList.toggle("chat", !!cur); quet(); if (log.querySelector(".msg")) xemTin();
    const r = rows.get(cur);
    if (!r) return;
    const [text, cls] = status(r), line = el("small");
    line.append(...(boss ? [`${r.owner ? `Khách của ${r.owner}` : "Chưa giao cho ai"} · `] : []), el("span", cls, text));
    if (r.phone) { const a = el("a", "", r.phone); a.href = `tel:${r.phone}`; line.append(" · ", a); }
    who.replaceChildren(el("h1", "", r.name), line);
  }

  // ---------- tin nhắn ----------
  function bubble(m) {
    const b = el("div", `msg ${m.from}${m.me ? " me" : ""}${m.wait ? " wait" : ""}`);
    if (m.from === "kh") b.prepend(avatar(rows.get(cur)?.name || "K", rows.get(cur)?.hinh));
    if (m.n) b.m = m; if (m.tl) b.append(veTl(m.tl, log));
    if (m.kem) { b.classList.add("kem", m.kem.loai); b.append(veKem(m.kem, (i) => xemAnh(m.kem.ds[i].src))); }
    const p = el("p"), t = el("time", "", m.wait ? "Đang gửi" : hm(m.at));
    // địa chỉ web trong tin bấm được
    p.append(...m.text.split(/(https:\/\/[^\s"<>]+)/).filter(Boolean).map((x) => { if (!/^https:\/\//.test(x)) return x; const a = el("a", "", x); a.href = x; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }));
    if (m.sig) p.append(m.text ? "  " : "", el("span", "sig", `—${m.sig}`));
    if (p.firstChild) b.append(p);
    b.append(t);
    if (m.cx) { const c = el("span", "cx", `${m.cx.hinh.join("")} ${m.cx.so}`); c.setAttribute("aria-label", `${m.cx.so} cảm xúc`); b.append(c); }
    if (m.from === "kh") { const h = button("tim", null, () => act("tha", { id: cur, n: m.n }).catch(() => {})); h.innerHTML = ic('<path d="M12 20S4 15 4 9.500A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.500C20 15 12 20 12 20z"/>', 14, 1.9); h.setAttribute("aria-label", "Thả tim"); h.setAttribute("aria-pressed", !!m.cx?.toi); b.append(h); }
    // ảnh, tệp, link, vị trí, ghi âm: có sẵn nút chuyển tiếp bên cạnh như Zalo
    if (m.n && (m.kem ? m.kem.loai !== "sticker" : /https:\/\//.test(m.text))) { const f = button("chuyen", null, () => chuyenTiep(m)); f.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M13 4.500v4.200C6.500 9 3.500 13 3 19.500c2.200-3.600 5.200-5 10-5v4.300L21.500 11.500z"/></svg>'; f.setAttribute("aria-label", "Chuyển tiếp"); b.append(f); }
    b.loai = m.from; b.dataset.n = m.n || ""; b.at = m.at || now(); b.title = hm(b.at);
    return b;
  }
  // các tin cách nhau dưới 5 phút là một cụm, chỉ tin cuối cụm mới hiện giờ
  new MutationObserver(() => { for (const b of log.querySelectorAll(".msg")) { const s = b.nextElementSibling; b.classList.toggle("giua", !!s?.at && s.at - b.at < 3e5 && !b.classList.contains("wait")); b.classList.toggle("noi", !!s && s.loai === b.loai); } }).observe(log, { childList: true });
  const bottom = () => { log.scrollTop = log.scrollHeight; fresh.hidden = true; };
  log.onscroll = () => { if (log.scrollHeight - log.scrollTop - log.clientHeight < 60) fresh.hidden = true; };
  let vach = 0; // số của tin đầu tiên chưa xem trong đoạn chat đang mở; vạch đứng yên tới khi mình trả lời hoặc mở lại
  function add(list, first) {
    // tin tới trong lúc đang mở đoạn chat: gộp lại rồi xếp đúng thứ tự
    if (first) { const early = seen; seen = []; lastAt = 0; log.replaceChildren(); list = [...list, ...early.filter((m) => !list.some((x) => x.n === m.n))].sort((a, b) => a.n - b.n); }
    // tin cũ có thay đổi (thả cảm xúc): vẽ lại đúng tin đó, không kéo màn hình
    else list = list.filter((m) => { const i = seen.findIndex((x) => x.n === m.n), b = log.querySelector(`[data-n="${m.n}"]`); if (i < 0) return true; seen[i] = m; if (m.from === "nhac") veMg(); if (b) { const f = b.contains(document.activeElement), x = bubble(m); b.replaceWith(x); if (f) x.querySelector(".tim")?.focus(); } return false; });
    seen.push(...list); veMg(); list = list.filter((m) => m.from !== "nhac"); // tin nội bộ chỉ hiện trong khung Magnet
    const near = first || log.scrollHeight - log.scrollTop - log.clientHeight < 60, f = document.createDocumentFragment();
    const mine = !first && list.some((m) => m.me); if (mine) { vach = 0; log.querySelector(".vach")?.remove(); } else if (!first && !vach && (!near || khuat())) vach = list[0]?.n || 0;
    for (const m of list) if (!log.querySelector(`[data-n="${m.n}"]`)) { if (m.at - lastAt > 36e5 || new Date(m.at).toDateString() !== new Date(lastAt).toDateString()) f.append(el("h2", "ngay", day(m.at))); lastAt = m.at; if (vach && m.n >= vach && !log.querySelector(".vach") && !f.querySelector(".vach")) f.append(el("p", "vach", "Tin nhắn mới")); f.append(bubble(m)); }
    if (!f.childNodes.length) return;
    log.append(f);
    // đang đọc đoạn cũ thì không kéo xuống, chỉ báo có tin mới
    if (first || (!tk && (near || mine))) bottom(); else fresh.hidden = false;
  }

  const keep = () => { if (cur) drafts.set(cur, box.value); };
  const size = () => { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60; box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 132)}px`; if (near) bottom(); form.classList.toggle("co", !!box.value.trim()); };
  // ---------- điện thoại: bấm một hàng thì hàng đó bung ra thành đoạn chat; lúc về thì thu nhỏ, rơi đúng vào hàng của khách ----------
  let bung = null, cuonDs = 0;
  const khung = (e) => { const z = root.getBoundingClientRect(), t = z.width / root.offsetWidth || 1, r = e.getBoundingClientRect(); return { x: (r.left - z.left) / t, y: (r.top - z.top) / t, w: r.width / t, h: r.height / t }; };
  const coBung = () => root.offsetWidth <= 640 && !matchMedia("(prefers-reduced-motion:reduce)").matches;
  function bungRa(e, o, mo) {
    // đang chạy dở mà đổi ý thì chạy tiếp từ đúng chỗ đang đứng
    const cu = bung && (({ transform, clipPath }) => ({ transform, clipPath }))(getComputedStyle(main)); bung?.xong();
    const nho = { transform: `translateY(${o.y}px)`, clipPath: `inset(0px ${root.offsetWidth - o.x - o.w}px ${root.offsetHeight - o.h}px ${o.x}px round 12px)` }, to = { transform: "translateY(0px)", clipPath: "inset(0px 0px 0px 0px round 0px)" };
    // lúc về: cả cửa sổ nhỏ lại giữa màn hình trước, rồi mới rơi vào hàng. Nhờ vậy hàng nằm sát trên cùng cũng thấy rõ
    const W = root.offsetWidth, H = root.offsetHeight, giua = { transform: `translate(${W * 0.08}px, ${H * 0.08}px) scale(.84)`, clipPath: "inset(0px 0px 0px 0px round 32px)", offset: 0.42, easing: "cubic-bezier(.5,0,.2,1)" };
    const bong = e.cloneNode(true), t = { duration: mo ? 340 : cu ? 300 : 520, easing: mo || cu ? "cubic-bezier(.32,.72,0,1)" : "linear", fill: "both" }, man = el("div", "man"); bong.classList.add("bong"); bong.classList.remove("on", "noi"); bong.inert = true; bong.style.cssText = `left:${o.x}px;width:${o.w}px;height:${o.h}px`;
    root.classList.add("bung"); main.append(bong); root.append(man);
    const a = main.animate(mo ? [cu || nho, to] : cu ? [cu, nho] : [{ ...to, easing: "cubic-bezier(.2,.6,.3,1)" }, giua, nho], t), b = bong.animate(mo ? [{ opacity: 1 }, { opacity: 0, offset: 0.28 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: cu ? 0.2 : 0.6 }, { opacity: 1, offset: cu ? 0.5 : 0.82 }, { opacity: 1 }], { ...t, easing: "linear" }), c = man.animate(mo ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { ...t, easing: "linear" });
    const x = (bung = { xong() { if (bung !== x) return; bung = null; a.cancel(); b.cancel(); c.cancel(); bong.remove(); man.remove(); root.classList.remove("bung"); } }); a.onfinish = () => { x.xong(); if (!mo) e.classList.add("roi"), setTimeout(() => e.classList.remove("roi"), 600); };
  }
  function leave(sanCo) {
    const id = cur; keep(); tkMo(false); tlChat.dat(null); keo(false); cur = null; pushed = false; panel?.close(); draw();
    const e = nodes.get(id); if (!id || sanCo === true || !e?.isConnected || !coBung()) return bung?.xong();
    root.classList.add("bung"); // hàng có thể đã lên đầu hoặc nằm ngoài màn hình: cuộn tới rồi mới thu về
    const y = e.offsetTop - ul.offsetTop; ul.scrollTop = Math.min(y, Math.max(cuonDs, y + e.offsetHeight - ul.clientHeight)); bungRa(e, khung(e), false);
  }
  // tu: thẻ hoặc hàng vừa bấm; null thì mở luôn, không có hiệu ứng
  async function show(id, tu = nodes.get(id)) {
    if (cur !== id) keep();
    const o = !cur && tu?.isConnected && coBung() && khung(tu); if (!cur) cuonDs = ul.scrollTop;
    if (!cur) keo(false); // mở từ thẻ trong Magnet: đo chỗ của thẻ xong mới đóng khung
    if (api.hist && !cur) { history.pushState({ khach: 1 }, ""); pushed = true; }
    if (cur !== id) { tlChat.dat(null); tkMo(false); } cur = id; log.textContent = ""; lastAt = 0; seen = []; fresh.hidden = true; vach = rows.get(id)?.tinMoi || 0;
    moEmo(false); moThem(false); box.value = drafts.get(id) || ""; draw(); if (o?.h) bungRa(tu, o, true); size(); mgBox.value = ""; veMg();
    const slow = setTimeout(() => cur === id && !log.firstChild && log.append(el("p", "tai", "Đang mở đoạn chat…")), 150);
    try { const list = await api.open(id); if (cur === id) { add(list, true); const x = log.querySelector(".vach"); if (x) log.scrollTop = Math.min(log.scrollTop, x.offsetTop - log.offsetTop - 60); fresh.hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 60; xemTin(); } } catch (e) { if (cur === id) leave(); say(e.message, true); } finally { clearTimeout(slow); }
  }
  // chỉ nhắn khách ở đây; nhắc riêng NMG và báo kết quả thì nhắn trong khung Magnet
  box.placeholder = "Tin nhắn"; box.setAttribute("aria-label", "Nhắn khách"); go.innerHTML = GUI; go.setAttribute("aria-label", "Gửi"); form.className = "send";
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = box.value.trim(), id = cur, tr = tlChat.m;
    if (!id) return;
    if (!text) return box.focus();
    box.value = ""; size(); drafts.delete(id); moEmo(false); tlChat.dat(null);
    const undo = () => { if (cur !== id) drafts.set(id, text); else if (!box.value) { box.value = text; tlChat.dat(tr); size(); } };
    // hiện tin ngay, không chờ máy chủ
    const b = bubble({ from: "nv", me: true, by: api.me.name, text, wait: true, tl: trichTin(tr) });
    log.append(b); bottom();
    act("send", { id, text, tl: tr?.n }).then(() => b.remove(), () => { b.remove(); undo(); });
  };
  box.oninput = size;
  box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };

  // ---------- bảng việc của manager: <dialog> tự giữ và trả tiêu điểm, Esc để đóng ----------
  function sheet(name) {
    const d = el("dialog", "sheet"), h = el("h1", "", name); h.id = "ten-bang";
    d.setAttribute("aria-labelledby", "ten-bang");
    // nhả tay sau khi nhấn giữ cũng sinh ra một cú bấm: chỉ nhận cú bấm đã đặt tay xuống trong bảng
    let ha = null; d.addEventListener("pointerdown", (e) => (ha = e.target), true); d.addEventListener("click", (e) => { if (e.detail && !ha) { e.preventDefault(); e.stopPropagation(); } }, true);
    d.onclick = (e) => { if (e.target === d && ha === d) d.close(); }; // không trả false: sẽ chặn cả việc chọn NMG
    d.onclose = () => { d.remove(); if (panel === d) panel = null; };
    const body = el("div", "body"); d.append(body); body.append(h);
    root.append(d); panel = d; d.showModal();
    return { d, body };
  }
  // ---------- gửi vị trí, danh thiếp: chọn, xem lại, rồi mới gửi ----------
  function xemLai(d, body, id, kem, hien, nhan) {
    const loi = el("p", "loi"), gui = button("go", nhan, async () => {
      gui.disabled = true; loi.textContent = "";
      try { await api.act("send", { id, text: "", kem }); d.close(); } catch (e) { gui.disabled = false; loi.textContent = e.message || "Chưa gửi được. Thử lại nhé."; }
    });
    loi.setAttribute("role", "alert"); body.replaceChildren(body.firstChild, veKem(hien), loi, gui, button("ghost", "Đóng", () => d.close())); gui.focus();
  }
  function guiViTri() {
    const id = cur, { d, body } = sheet(`Gửi vị trí cho ${rows.get(id).name}`), pick = el("div", "chon"), loi = el("p", "loi"), xem = (k) => { k.loai = "vitri"; xemLai(d, body, id, k, k, "Gửi vị trí"); };
    for (const n of api.me.noi || []) pick.append(button("dong", n.ten, () => xem({ ...n })));
    const day = button("dong", "Chỗ tôi đang đứng", () => {
      day.disabled = true; day.textContent = "Đang tìm vị trí…"; loi.textContent = "";
      const hong = (e) => { day.disabled = false; day.textContent = "Chỗ tôi đang đứng"; loi.textContent = e?.code === 1 ? "Máy chưa cho phép xem vị trí. Bật quyền vị trí cho trang này rồi thử lại nhé." : "Chưa tìm được vị trí. Thử lại nhé."; };
      navigator.geolocation ? navigator.geolocation.getCurrentPosition(({ coords: c }) => d.open && xem({ ten: "Vị trí hiện tại", lat: +c.latitude.toFixed(6), lng: +c.longitude.toFixed(6) }), hong, { enableHighAccuracy: true, timeout: 10000 }) : hong();
    });
    pick.append(day); loi.setAttribute("role", "alert"); body.append(pick, loi, button("ghost", "Đóng", () => d.close()));
  }
  function guiThiep() {
    const id = cur, { d, body } = sheet(`Gửi danh thiếp cho ${rows.get(id).name}`), xem = (a, vai) => xemLai(d, body, id, { loai: "danhthiep", ai: a.id }, { loai: "danhthiep", ten: a.name, vai, sdt: a.sdt }, "Gửi danh thiếp");
    if (!boss) return xem(api.me, "Tư vấn viên");
    const pick = el("div", "chon"); body.append(pick, button("ghost", "Đóng", () => d.close()));
    pick.append(button("dong", `${api.me.name} (bạn)`, () => xem(api.me, "Quản lý")), ...api.team().map((a) => button("dong", a.name, () => xem(a, "Tư vấn viên"))));
  }
  // ---------- gửi ảnh, tệp ----------
  // thu nhỏ ảnh ngay trên máy: gửi nhanh, và bỏ luôn vị trí chụp nằm trong ảnh
  async function thuNho(f) {
    const i = await createImageBitmap(f), r = Math.min(1, 1600 / Math.max(i.width, i.height)), c = el("canvas"); c.width = Math.round(i.width * r); c.height = Math.round(i.height * r);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); i.close();
    return { tep: await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82)), w: c.width, h: c.height };
  }
  // luôn cho xem lại trước khi gửi, để không gửi nhầm ảnh hoặc nhầm khách
  async function xemTruoc(l) {
    const id = cur, ten = rows.get(id)?.name, pdf = l[0].type === "application/pdf";
    let ds;
    try { if (pdf && l[0].size > 10485760) throw 0; ds = pdf ? [{ tep: l[0] }] : await Promise.all(l.slice(0, 9).map(thuNho)); } catch { return say(pdf ? "Tệp quá lớn, tối đa 10 MB" : "Không mở được ảnh này. Chọn ảnh khác nhé.", true); }
    if (cur !== id) return;
    const { d, body } = sheet(`Gửi ${ten}`), url = pdf ? [] : ds.map((a) => URL.createObjectURL(a.tep));
    d.addEventListener("close", () => url.forEach((u) => URL.revokeObjectURL(u)));
    const gui = button("go", pdf ? "Gửi tệp" : `Gửi ${ds.length} ảnh`, async () => {
      gui.disabled = true; gui.textContent = "Đang gửi…";
      try {
        const src = (await Promise.all(ds.map((a) => api.tai(id, a.tep)))).map((r) => r.src);
        await api.act("send", { id, text: "", kem: pdf ? { loai: "tep", ten: l[0].name, nang: l[0].size, src: src[0] } : { loai: "anh", ds: ds.map((a, i) => ({ src: src[i], w: a.w, h: a.h })) } });
        d.close();
      } catch (e) { gui.disabled = false; gui.textContent = "Gửi lại"; loi.textContent = e.message || "Chưa gửi được. Kiểm tra mạng rồi thử lại nhé."; }
    }), loi = el("p", "loi"); loi.setAttribute("role", "alert");
    body.append(veKem(pdf ? { loai: "tep", ten: l[0].name, nang: l[0].size } : { loai: "anh", ds: ds.map((a, i) => ({ src: url[i], w: a.w, h: a.h })) }));
    if (!pdf && l.length > 9) body.append(el("p", "", "Mỗi lần gửi tối đa 9 ảnh. Chỉ 9 ảnh đầu được gửi."));
    body.append(loi, gui, button("ghost", "Đóng", () => d.close())); gui.focus();
  }
  // ---------- xem ảnh toàn màn hình: vuốt, phím mũi tên, Esc ----------
  function xemAnh(src) {
    const ds = seen.flatMap((m) => (m.kem?.loai === "anh" ? m.kem.ds.map((a) => ({ ...a, m })) : [])); let i = Math.max(0, ds.findIndex((a) => a.src === src)), x0 = null;
    const d = el("dialog", "xem"), im = el("img"), ten = el("p"), nut = (c, t, p, fn) => { const b = button(c, null, fn); b.innerHTML = ic(p, 28, 2); b.setAttribute("aria-label", t); return b; };
    const di = (n) => { i = Math.min(ds.length - 1, Math.max(0, i + n)); const { m } = ds[i]; im.src = ds[i].src; im.alt = `Ảnh ${i + 1}`; ten.textContent = `${i + 1}/${ds.length} · ${m.from === "kh" ? rows.get(cur)?.name : m.sig} · ${day(m.at)}`; truoc.disabled = !i; sau.disabled = i === ds.length - 1; };
    const truoc = nut("truoc", "Ảnh trước", '<path d="M15 5l-7 7 7 7"/>', () => di(-1)), sau = nut("sau", "Ảnh sau", '<path d="M9 5l7 7-7 7"/>', () => di(1));
    d.setAttribute("aria-label", "Xem ảnh"); d.onkeydown = (e) => { if (e.key === "ArrowLeft") di(-1); if (e.key === "ArrowRight") di(1); };
    im.onpointerdown = (e) => { x0 = e.clientX; }; im.onpointerup = (e) => { if (x0 != null && Math.abs(e.clientX - x0) > 40) di(e.clientX < x0 ? 1 : -1); x0 = null; }; im.draggable = false;
    d.onclose = () => { d.remove(); if (panel === d) panel = null; };
    d.append(nut("dong-x", "Đóng ảnh", '<path d="M6 6l12 12M18 6L6 18"/>', () => d.close()), im, truoc, sau, ten); root.append(d); di(0); panel = d; d.showModal();
  }
  // ev = { me?, id?, row|null, msgs[] }; row = null nghĩa là không còn quyền xem: xoá ngay khỏi màn hình
  api.on((ev) => {
    if (stop) return;
    if (ev.me) api.me = ev.me;
    if (ev.reset) { rows.clear(); for (const r of ev.reset) rows.set(r.id, r); if (cur && rows.has(cur)) show(cur); }
    if (ev.id) {
      if (ev.row) rows.set(ev.id, ev.row); else { rows.delete(ev.id); drafts.delete(ev.id); quen(ev.id); }
      if (ev.id === cur && ev.row) { if (ev.msgs?.length) { add(ev.msgs); tkLoc(true); } }
    }
    if (cur && !rows.has(cur)) { const id = cur; log.textContent = ""; box.value = ""; if (pushed) history.back(); leave(); drafts.delete(id); say("Khách này đã được chuyển cho người khác."); }
    draw();
  });
  const pop = (e) => cur && leave(!!e.hasUAVisualTransition); // iPhone vuốt mép để về thì máy đã có hiệu ứng riêng
  if (api.hist) addEventListener("popstate", pop);
  for (const r of api.list()) rows.set(r.id, r);
  draw();
  if (api.start && rows.has(api.start)) show(api.start, null);
  const clock = setInterval(draw, 15000);
  return { draw, show: (id) => rows.has(id) && show(id), close() { stop = true; clearTimeout(henHe); thay.disconnect(); clearInterval(clock); panel?.close(); removeEventListener("popstate", pop); } };
}
