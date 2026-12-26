// TRỢ LÝ NHẮN NMG QUA ZALO: khách hỏi, trợ lý soạn sẵn câu trả lời, NMG nhắn OK hoặc nói lại, trợ lý mới gửi cho khách.
// Mỗi lúc chỉ hỏi về MỘT khách, luôn kèm tên khách; khách khác xếp hàng. Không có gì được gửi khi NMG chưa đồng ý.
// Chữ ký với khách: câu trợ lý soạn ký —H·ai, lời của chính NMG ký tên NMG.
// soan({ hoi, ten, truoc, cu, dan }) trả về câu trả lời, hoặc null khi không có thông tin. Bản AI ở ai-draft.js.
export const BOT = { remindMin: 5, directMin: 30, readMs: 2500 };
const MIN = 60000;
const flat = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toUpperCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim();
const MO = /^(MO|MO (MAGNET|CHAT MAGNET|LINK)|LINK|LINK MOI|((EM|ANH|CHI) )?(XIN|CHO|GUI|LAY)( (EM|ANH|CHI))?( XIN)? LINK( MOI| DANG NHAP)?|DANG NHAP)( EM| NHE| NHA| A| DI)*$/;
// không nhận "đúng" và "dạ": bỏ dấu thì trùng với "dừng", "đã"
const OK = /^(OK|OKE|OKAY|OKIE|YES|DONG Y|DUOC|GUI|GUI DI|GUI LUON)( EM| NHE| NHA| A)*$/;
const LATER = /^(DE SAU|BO QUA|KHACH KHAC)( EM| NHE| NHA| A)*$/;
const NO = /^(KHONG|KO|NO|HUY|DUNG|DUNG GUI|KHONG GUI|KHOAN)( EM| NHE| NHA| A)*$/;

// H·ai ngay trên trang chat (menu góc phải): soạn câu trả lời, hoặc viết theo ý người dùng dặn. Chỉ đưa vào ô nhập, không tự gửi.
export function createDraft({ core, soan }) {
  const nho = new Map(); // câu H·ai vừa soạn cho từng người, từng khách: gửi y nguyên thì ký —H·ai, sửa rồi thì ký tên người gửi
  async function draft(v, cid, dan = "", cu = "") {
    dan = String(dan || "").trim().slice(0, 2000); cu = String(cu || "").trim().slice(0, 2000);
    const l = core.open(v, cid).filter((m) => m.from !== "nhac"), sau = l.findLastIndex((m) => m.from === "nv") + 1, i = sau < l.length ? sau : l.findLastIndex((m) => m.from === "kh");
    // manager đọc được SĐT khách, nhưng AI thì không cần
    const chu = (m) => core.hidePhone([core.moTa(m.kem), m.text].filter(Boolean).join(" "));
    const hoi = i < 0 ? "" : l.slice(i).filter((m) => m.from === "kh").slice(-3).map(chu).join("\n");
    const truoc = l.slice(0, Math.max(i, 0)).slice(-8).map((m) => `${m.from === "kh" ? "Khách" : "Magnet"}: ${chu(m)}`).join("\n");
    const text = await soan({ hoi, truoc, ten: core.row(v, cid)?.name || "", cu, dan });
    core.open(v, cid); // khách có thể đã bị chuyển trong lúc soạn: hết quyền thì báo lỗi
    if (text && text !== dan) nho.set(`${v.id} ${cid}`, text);
    return { text: text || null };
  }
  function send(v, cid, text, tl) {
    const k = `${v.id} ${cid}`, ai = nho.get(k) === String(text ?? "").trim();
    const r = core.send(v, cid, text, ai ? "troly" : undefined, undefined, undefined, tl);
    nho.delete(k);
    return r;
  }
  // ---------- trong nhóm Magnet: H·ai soạn, manager hoặc NMG đồng ý thì mới gửi cho khách. Lời nội bộ trong nhóm không đưa cho AI ----------
  const cuoi = (v, cid) => core.open(v, cid).findLast((m) => m.from !== "nhac"), noi = (v, cid, text, them) => core.note(v, cid, text, { via: "hai", ...them });
  async function soanNhom(v, cid, dan = "", cu = "") {
    const toi = cuoi(v, cid)?.n || 0, ten = core.row(v, cid).name;
    dan = String(dan || "").trim().slice(0, 1900);
    const { text } = await draft(v, cid, dan, dan ? core.nhap(v, cid)?.cau || cu : "");
    if (!text) return void noi(v, cid, `Em chưa có thông tin này. Anh/chị muốn trả lời ${ten} thế nào ạ?`);
    const truoc = core.nhap(v, cid); if (truoc) core.xongNhap(truoc, cid); // chỉ câu mới nhất mới gửi được
    noi(v, cid, `Em sẽ gửi cho ${ten}:`, { cau: text, ky: text === dan ? core.signOf(v) : core.BOT_SIGN, toi });
  }
  function lay(v, cid, n) { const m = core.nhap(v, cid); if (!m || m.n !== n) throw new Error("Câu này đã gửi hoặc đã có câu mới hơn."); return m; }
  function duyet(v, cid, n) {
    const m = lay(v, cid, n), c = cuoi(v, cid), ten = core.row(v, cid).name;
    // đoạn chat đã khác lúc soạn: hỏi lại rồi mới gửi
    if ((c?.n || 0) !== m.toi) { core.xongNhap(m, cid); return void noi(v, cid, `Đoạn chat vừa có tin mới${c.text ? ` của ${c.from === "kh" ? ten : c.sig}: “${core.hidePhone(c.text)}”` : ""}. Anh/chị vẫn muốn gửi câu này ạ?`, { cau: m.cau, ky: m.ky, by: m.by, toi: c.n }); }
    core.send(v, cid, m.cau, m.ky === core.BOT_SIGN ? "troly" : undefined, undefined, core.agent(m.by));
    core.xongNhap(m, cid); noi(v, cid, `Dạ em đã gửi ${ten} rồi ạ.`);
  }
  function thoi(v, cid, n, sua) {
    const m = lay(v, cid, n); core.xongNhap(m, cid);
    if (!sua) noi(v, cid, "Dạ em không gửi câu này ạ."); else if (m.ky === core.BOT_SIGN) nho.set(`${v.id} ${cid}`, m.cau);
  }
  return { draft, send, soanNhom, duyet, thoi };
}

export function createAssistant({ core, soan, sign = "H·ai", now = () => Date.now(), onSay = () => {} }) {
  const S = (core.db.bot ||= { log: {}, q: {}, direct: {}, token: 0 });
  const queue = (aid) => (S.q[aid] ||= []);
  const cust = (cid) => core.db.customers.find((c) => c.id === cid);
  const put = (aid, m) => { const l = (S.log[aid] ||= []); l.push({ at: now(), ...m }); if (l.length > 100) l.shift(); onSay(aid); };
  const say = (aid, text, cid) => put(aid, { text, ...(cid ? { cid } : {}) });

  const chu = (m) => [core.moTa(m.kem), m.text].filter(Boolean).join(" ");
  // các câu khách nhắn mà chưa ai trả lời (đã che SĐT vì đọc bằng quyền của NMG)
  function pending(a, cid) {
    const l = core.open(a, cid).filter((m) => m.from !== "nhac"), i = l.findLastIndex((m) => m.from === "nv");
    const kh = l.slice(i + 1);
    const truoc = l.slice(0, i + 1).slice(-8).map((m) => `${m.from === "kh" ? "Khách" : "Magnet"}: ${chu(m)}`).join("\n");
    return { truoc, hoi: kh.slice(-3).map(chu).join("\n"), n: kh.at(-1)?.n || 0 };
  }
  // NMG vừa mở link hoặc vừa tự nhắn trên trang chat: trợ lý không soạn cho khách này nữa
  function isDirect(aid, cid) {
    const own = (core.db.msgs[cid] || []).findLast((m) => m.from === "nv" && m.by === aid && !m.via)?.at || 0;
    return now() - Math.max(own, S.direct[`${aid} ${cid}`] || 0) < BOT.directMin * MIN;
  }
  function direct(aid, cid) { if (cust(cid)?.owner !== aid) return; S.direct[`${aid} ${cid}`] = now(); sync(cid); }

  // gọi mỗi khi khách có thay đổi: thêm vào hàng, cập nhật hoặc gỡ ra
  function sync(cid) {
    const c = cust(cid);
    if (!c) return;
    for (const aid of Object.keys(S.q)) {
      const q = queue(aid), i = q.findIndex((x) => x.cid === cid);
      if (i < 0) continue;
      const gone = c.owner !== aid ? `Khách ${c.name} đã chuyển cho người khác, anh/chị không cần trả lời nữa ạ.` : !c.wait ? `Khách ${c.name} đã được trả lời rồi ạ.` : isDirect(aid, cid) ? `Dạ anh/chị chat trực tiếp với ${c.name}, em không soạn cho khách này nữa ạ.` : "";
      if (!gone) continue;
      const [x] = q.splice(i, 1);
      if (x.shown) say(aid, gone);
      pump(aid);
    }
    if (!c.owner || !c.wait || core.agent(c.owner)?.khoa || isDirect(c.owner, cid)) return;
    const q = queue(c.owner), x = q.find((y) => y.cid === cid), { n } = pending(core.agent(c.owner), cid);
    if (!x) q.push({ cid, n, text: null, shown: 0, token: 0 });
    else if (x.n !== n) { x.n = n; x.shown = 0; x.text = null; }
    pump(c.owner);
  }
  const pump = (aid) => { const x = queue(aid)[0]; if (x && !x.shown && !x.token) present(aid, x); };
  // sau khi chờ soạn xong, phải chắc vẫn là khách đó, câu hỏi đó
  const still = (aid, x, t, n) => queue(aid)[0] === x && x.token === t && x.n === n;

  async function present(aid, x) {
    const a = core.agent(aid), c = cust(x.cid), t = (x.token = ++S.token), { hoi, truoc, n } = pending(a, x.cid);
    x.n = n;
    let text = null;
    try { text = await soan({ hoi, truoc, ten: c.name }); } catch {}
    if (x.token === t) x.token = 0;
    if (queue(aid)[0] !== x || x.n !== n) return pump(aid);
    x.text = text || null; x.ai = true; x.shown = now();
    const more = queue(aid).length - 1;
    say(aid, `Khách ${c.name} hỏi:\n“${hoi}”\n\n` + (text ? `Em định trả lời:\n“${text}  —${sign}”\n\nAnh/chị nhắn OK để em gửi, hoặc nhắn câu anh/chị muốn nói ạ.` : `Em chưa có thông tin này. Anh/chị muốn trả lời ${c.name} thế nào ạ?`) + (more ? `\n(Còn ${more} khách khác đang chờ.)` : ""), x.cid);
  }

  // NMG nhắn cho trợ lý
  async function hear(aid, raw) {
    const a = core.agent(aid), text = String(raw ?? "").trim().slice(0, 2000);
    if (!a || a.off || a.khoa || !text) return; // máy bị khóa thì người cầm điện thoại không gửi được gì cho khách
    if (MO.test(flat(text))) { put(aid, { me: true, text }); return put(aid, { text: "Dạ link mới đây ạ. Link chỉ dành cho anh/chị, dùng một lần trong 24 giờ, đừng chuyển cho ai nhé.", vao: true }); }
    if (a.role !== "nmg") return;
    put(aid, { me: true, text });
    const q = queue(aid), x = q[0], k = flat(text);
    if (!x) return say(aid, "Dạ hiện chưa có khách nào đang chờ anh/chị ạ.");
    const c = cust(x.cid);
    if (!x.shown || x.token) return say(aid, "Dạ anh/chị chờ em soạn xong một chút ạ.");
    if (OK.test(k)) {
      if (!x.text) return say(aid, `Dạ em chưa có câu nào để gửi ${c.name}. Anh/chị nhắn em câu muốn nói nhé.`);
      // OK tới quá sát lúc câu hỏi vừa đổi: có thể NMG đang đồng ý cho khách trước
      if (now() - x.shown < BOT.readMs) return say(aid, `Em vừa hỏi sang khách ${c.name}. Anh/chị đọc lại rồi nhắn OK lần nữa giúp em ạ.`);
      const sent = x.text;
      q.shift();
      try { core.send(a, x.cid, sent, x.ai ? "troly" : "ho"); say(aid, `Dạ em đã gửi ${c.name} rồi ạ.`); } catch (e) { say(aid, `Em chưa gửi được cho ${c.name}: ${e.message}`); }
      return pump(aid);
    }
    if (NO.test(k)) { x.text = null; return say(aid, `Dạ em không gửi. Anh/chị muốn nói gì với ${c.name} ạ?`); }
    if (LATER.test(k)) {
      if (q.length < 2) return say(aid, `Dạ, em để đó. ${c.name} vẫn đang chờ anh/chị ạ.`);
      q.push(q.shift()); x.shown = 0; x.text = null;
      return pump(aid);
    }
    const t = (x.token = ++S.token), n = x.n;
    let out = null;
    const { hoi, truoc } = pending(a, x.cid);
    try { out = await soan({ hoi, truoc, ten: c.name, cu: x.text, dan: text }); } catch {}
    const ok = still(aid, x, t, n);
    if (x.token === t) x.token = 0;
    if (!ok) return pump(aid);
    x.text = out || text; x.ai = x.text !== text; x.shown = now();
    say(aid, `Em sẽ gửi cho ${c.name}:\n“${x.text}  —${x.ai ? sign : core.signOf(a)}”\n\nĐúng ý thì anh/chị nhắn OK, chưa thì nhắn lại câu khác ạ.`, x.cid);
  }

  function tick() {
    for (const c of core.db.customers) if (c.owner && c.wait && !core.agent(c.owner)?.khoa) {
      sync(c.id);
      const left = c.due && Math.ceil((c.due - now()) / MIN);
      if (left > 0 && left <= BOT.remindMin && c.reminded !== c.due && !isDirect(c.owner, c.id)) { c.reminded = c.due; say(c.owner, `Khách ${c.name} còn ${left} phút là chuyển cho người khác. Anh/chị trả lời giúp em nhé.`, c.id); }
    }
  }
  const khoa = (aid) => { S.q[aid] = []; };
  return { sync, hear, direct, tick, khoa, log: (aid) => S.log[aid] || [] };
}

// ---------- soạn mẫu cho bản chạy thử: dữ liệu lô là BỊA, chỉ để bấm thử. Bản thật thay bằng AI đọc giỏ hàng thật. ----------
export const LO_MAU = { 29: "nằm mặt sông, cạnh công viên", 12: "là căn góc, gần cổng chính", 7: "nằm trên trục đường chính, đối diện hồ" };
export function soanMau({ hoi, ten, cu, dan }) {
  if (dan) {
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const them = dan.match(/^(?:nói thêm|thêm|kèm)(?: là| rằng)?\s+(.+)$/is);
    if (them && cu) return `${cu.replace(/[.\s]+$/, "")}. ${cap(them[1])}.`.replace(/\.\.$/, ".");
    const la = dan.match(/^(?:nói|bảo|nhắn|trả lời)(?: với)?(?: (?:chị|anh|cô|chú|khách|em ấy|chị ấy|anh ấy))?(?: ấy)?(?: là| rằng)\s+(.+)$/is);
    return la ? `Dạ ${la[1].replace(/(\s+ạ)?[.\s]*$/i, "")} ạ.` : dan; // còn lại: gửi nguyên văn
  }
  const lo = hoi.match(/(?:lô|căn|lot)\s*(?:đất\s*)?(?:số\s*|number\s*)?(\d{1,3})/i)?.[1];
  if (/giá|bao nhiêu|price/i.test(hoi)) return null;
  if (lo) return LO_MAU[lo] ? `Dạ ${ten} ơi, lô ${lo} ${LO_MAU[lo]} ạ.` : null;
  return /^(dạ |em |chị |anh )*(chào|alo|hello|hi)\b[^?]{0,25}$/i.test(hoi) ? `Dạ em chào ${ten}, em có thể hỗ trợ mình thông tin gì về dự án ạ?` : null;
}
