// Trang chat của NMG và manager. Không thư viện. Dùng chung cho máy chủ thật và bản bấm thử:
// api = { me, list(), open(id), act(việc, dữ liệu), team(), on(hàm), link?(id), hai?, hist?, start?, now? }
export function mount(root, api) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const button = (cls, text, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
  const hm = (t) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const flat = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  // ảnh đại diện: chữ cái đầu của hai từ cuối, màu cố định theo tên
  const MAU = ["#0b6bcb", "#7a4fc0", "#0b7a5b", "#b3472f", "#8a5a00", "#a83a78", "#36648b"];
  const avatar = (name) => { const a = el("span", "av", name.trim().split(/\s+/).slice(-2).map((x) => x[0]).join("").toUpperCase()); a.style.background = MAU[[...name].reduce((n, c) => n + c.codePointAt(0), 0) % MAU.length]; a.setAttribute("aria-hidden", "true"); return a; };
  const GUI = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21.5 12 3.4 3.6 3.3 10l12 2-12 2z"/></svg>';
  const MAT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5.2A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6.2 6.6A16.500 16.500 0 0 0 2.500 12S6 19 12 19a9.500 9.500 0 0 0 5-1.400M9.900 9.900a3 3 0 0 0 4.200 4.200M3 3l18 18"/></svg>';
  const now = api.now || Date.now;
  const day = (t) => { const d = new Date(t), n = new Date(now()); if (d.toDateString() === n.toDateString()) return "Hôm nay"; n.setDate(n.getDate() - 1); return d.toDateString() === n.toDateString() ? "Hôm qua" : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }); };
  const boss = api.me.role === "manager";
  const rows = new Map(), nodes = new Map(), drafts = new Map();
  let cur = null, mode = "send", stop = false, lastDay = "", seen = [], pushed = false, panel = null, timer;
  root.textContent = "";
  root.className = boss ? "app boss" : "app"; // trang manager có màu riêng để không nhầm với trang NMG

  // ---------- danh sách ----------
  const side = el("section", "side"), head = el("header"), title = el("h1"), sub = el("small"), ul = el("div", "list"), none = el("p", "none");
  const find = el("label", "find"), q = el("input");
  q.type = "search"; q.id = "tim"; q.placeholder = boss ? "Tên khách hoặc NMG" : "Tên khách"; q.autocomplete = "off"; q.oninput = () => draw();
  find.append(el("span", "", "Tìm"), q);
  const ten = el("div", "who"); ten.append(title, sub); head.append(ten);
  side.append(head, find, ul, none);
  const heads = [boss ? "Cần xử lý ngay" : "Cần trả lời ngay", "Khách đang chờ", "Đã trả lời"].map((t) => el("h2", "", t));

  // ---------- khung chat ----------
  const main = el("section", "main"), bar = el("header"), who = el("div", "who"), log = el("div", "log"), tabs = el("div", "tabs"), form = el("form"), box = el("textarea"), go = el("button", "go", "Gửi");
  const back = button("back", null, () => (pushed ? history.back() : leave())), fresh = button("fresh", "Xem tin mới", () => bottom());
  const toast = el("p", "toast");
  back.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';
  back.setAttribute("aria-label", "Về danh sách khách");
  box.rows = 1; box.id = "tin"; box.enterKeyHint = "send";
  toast.setAttribute("role", "status"); log.setAttribute("aria-live", "polite"); fresh.hidden = true;
  form.append(box, go); bar.append(back, who);
  main.append(bar, log, fresh, tabs, form); root.append(side, main, toast);
  menu();

  let cu = ""; // câu đang có trong ô nhập lúc bắt đầu dặn H·ai
  const say = (text, bad, ms = 5000) => { toast.textContent = text; toast.className = bad ? "toast bad" : "toast"; clearTimeout(timer); timer = setTimeout(() => (toast.textContent = ""), ms); };
  const act = (name, data) => Promise.resolve().then(() => api.act(name, data)).catch((e) => { say(e.message || "Chưa gửi được. Thử lại nhé.", true); throw e; });

  // ---------- góc phải: logo Magnet, bấm mở menu nói chuyện với H·ai ----------
  function menu() {
    const w = el("div", "menu"), b = button("logo", null, () => (l.hidden ? open() : shut())), l = el("div", "ds"); l.hidden = true; l.id = "menu-magnet";
    // logo tạm: thay hình nam châm này khi có logo thật
    b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="5" aria-hidden="true"><path d="M6 3v9a6 6 0 0 0 12 0V3"/><path d="M3.5 6.5h5M15.5 6.5h5" stroke="var(--cat)" stroke-width="1.6"/></svg><svg class="mui" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    b.setAttribute("aria-label", "Menu Magnet"); b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", l.id);
    const shut = () => { l.hidden = true; b.setAttribute("aria-expanded", "false"); };
    const item = (name, sub, fn) => { const i = button("muc", null, () => { shut(); b.focus(); fn(); }); i.append(el("span", "", name)); if (sub) i.append(el("small", "", sub)); return i; };
    function open() {
      const r = rows.get(cur), go = !!box.value.trim() && mode === "send", ds = [el("h2", "", "H·ai, trợ lý ảo")];
      if (!api.hai) ds.push(el("p", "", "H·ai chưa được bật."));
      else if (!r) ds.push(el("p", "", "Mở một khách để nhờ H·ai soạn câu trả lời."));
      else ds.push(go ? item("Viết lại câu đang gõ", "Giữ ý, viết lại cho dễ nghe", () => ask(box.value.trim()).catch(() => {})) : item("Soạn câu trả lời", `Xem trước rồi mới gửi ${r.name}`, () => ask("").catch(() => {})), item("Dặn H·ai viết theo ý", "Ví dụ: thêm lô này là căn góc", () => { cu = mode === "send" ? box.value.trim() : ""; setMode("hai"); box.value = ""; size(); box.focus(); }));
      if (boss && (r || api.link)) ds.push(el("h2", "", "Quản lý"));
      if (boss && r) ds.push(item(r.owner ? "Chuyển khách, ghi nhận" : "Giao khách", r.owner ? `Khách của ${r.owner}` : "Chưa giao cho ai", manage));
      if (boss && api.link) ds.push(item("Mời NMG đăng nhập", "", invite));
      l.replaceChildren(...ds); l.hidden = false; b.setAttribute("aria-expanded", "true"); l.querySelector("button")?.focus();
    }
    w.onkeydown = (e) => { if (e.key === "Escape" && !l.hidden) { e.stopPropagation(); shut(); b.focus(); } };
    w.addEventListener("focusout", (e) => { if (e.relatedTarget && !w.contains(e.relatedTarget)) shut(); });
    root.addEventListener("pointerdown", (e) => { if (!w.contains(e.target)) shut(); });
    w.append(b, l); root.append(w);
  }
  // nhờ H·ai: kết quả chỉ vào ô nhập, người dùng xem rồi tự bấm Gửi
  function ask(dan) {
    const id = cur, truoc = box.value, c = dan && dan !== truoc.trim() ? cu : "";
    say("H·ai đang soạn…", false, 30000);
    return act("soan", { id, dan, cu: c }).then(({ text }) => {
      if (!text || text === dan) return say(text ? "H·ai giữ nguyên câu này" : "H·ai chưa có thông tin này, cần người trả lời", false), !!text && put(text);
      if (put(text)) say("H·ai soạn xong. Xem lại rồi bấm Gửi");
    });
    function put(text) {
      if (cur !== id) { if (rows.has(id) && !drafts.get(id)?.text) drafts.set(id, { mode: "send", text }); return false; }
      if (box.value !== truoc && box.value) { say("Ô nhập đang có chữ nên H·ai không ghi đè"); return false; }
      setMode("send"); box.value = text; size(); box.focus(); return true;
    }
  }

  // [chữ, kiểu, nhóm]: nhóm 0 là việc gấp
  function status(r) {
    if (r.need) return ["Chưa ai trả lời, cần giao", "hot", 0];
    if (r.late) return ["Chờ quá 2 giờ", "hot", 0];
    if (r.due) { const m = Math.ceil((r.due - now()) / 60000); return [m > 0 ? `Còn ${m} phút` : "Quá hạn trả lời", "hot", 0]; }
    if (r.queued) return ["Giao lúc 8:00", "", 1];
    if (r.wait) return ["Chờ trả lời", "warm", 1];
    return [r.deposit ? "Đã cọc" : r.visit ? "Đã tham quan" : "Đã trả lời", "", 2];
  }
  const rank = (r) => (r.need ? 0 : r.late ? 1 : 2);
  function drawRow(r) {
    let b = nodes.get(r.id);
    if (!b) { b = button("row", null, () => show(r.id)); b.append(avatar(r.name), el("b"), el("time"), el("span", "last"), el("i")); nodes.set(r.id, b); }
    const [, n, t, l, s] = b.children, [text, cls] = status(r);
    n.textContent = r.name; t.textContent = !r.at ? "" : day(r.at) === "Hôm nay" ? hm(r.at) : day(r.at); l.textContent = r.last;
    s.textContent = boss && r.owner ? `${r.owner} · ${text}` : text; s.className = cls;
    b.classList.toggle("on", r.id === cur);
    if (r.id === cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    return b;
  }
  function draw() {
    const key = flat(q.value.trim()), all = [...rows.values()].filter((r) => !key || flat(`${r.name} ${r.owner || ""}`).includes(key));
    const want = [];
    heads.forEach((h, g) => {
      const l = all.filter((r) => status(r)[2] === g).sort((a, b) => (g ? b.at - a.at : rank(a) - rank(b) || (a.due || a.wait || 0) - (b.due || b.wait || 0)));
      if (l.length) { h.dataset.so = l.length; h.className = g ? "" : "hot"; want.push(h, ...l.map(drawRow)); }
    });
    // chỉ dời các dòng sai chỗ, không vẽ lại cả danh sách
    want.forEach((b, i) => { if (ul.children[i] !== b) ul.insertBefore(b, ul.children[i] || null); });
    while (ul.children.length > want.length) ul.lastChild.remove();
    for (const id of nodes.keys()) if (!rows.has(id)) nodes.delete(id);
    title.textContent = boss ? `Manager ${api.me.name}` : "Khách của tôi";
    sub.textContent = [boss ? `Tất cả ${rows.size} khách` : `${rows.size} khách`, api.me.score != null && `điểm CSKH ${api.me.score}`, api.me.locked && "đang ngưng nhận khách"].filter(Boolean).join(" · ");
    none.hidden = !!want.length;
    none.textContent = key ? `Không có khách nào khớp “${q.value.trim()}”.` : "Chưa có khách nào. Khách mới sẽ hiện ngay ở đây.";
    root.classList.toggle("chat", !!cur);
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
    if (m.from === "kh") b.prepend(avatar(rows.get(cur)?.name || "K"));
    const p = el("p", "", m.text), t = el("time", "", m.wait ? "Đang gửi" : hm(m.at));
    if (m.sig) p.append("  ", el("span", "sig", `—${m.sig}`));
    // lời nhắc nội bộ: con mắt gạch chéo sau chữ ký = khách không thấy
    if (m.from === "nhac") { const i = el("span", "an"); i.innerHTML = MAT; i.title = "Khách không thấy"; i.setAttribute("role", "img"); i.setAttribute("aria-label", "Nội bộ, khách không thấy"); (p.querySelector(".sig") || p).append(" ", i); }
    b.append(p, t); b.dataset.n = m.n || ""; b.at = m.at || now(); b.title = hm(b.at);
    return b;
  }
  // các tin cách nhau dưới 5 phút là một cụm, chỉ tin cuối cụm mới hiện giờ
  new MutationObserver(() => { for (const b of log.querySelectorAll(".msg")) { const s = b.nextElementSibling; b.classList.toggle("giua", !!s?.at && s.at - b.at < 3e5 && !b.classList.contains("wait")); } }).observe(log, { childList: true });
  const bottom = () => { log.scrollTop = log.scrollHeight; fresh.hidden = true; };
  log.onscroll = () => { if (log.scrollHeight - log.scrollTop - log.clientHeight < 60) fresh.hidden = true; };
  function add(list, first) {
    // tin tới trong lúc đang mở đoạn chat: gộp lại rồi xếp đúng thứ tự
    if (first) { const early = seen; seen = []; lastDay = ""; log.replaceChildren(); list = [...list, ...early.filter((m) => !list.some((x) => x.n === m.n))].sort((a, b) => a.n - b.n); }
    seen.push(...list);
    const near = first || log.scrollHeight - log.scrollTop - log.clientHeight < 60, f = document.createDocumentFragment();
    let mine = false;
    for (const m of list) if (!log.querySelector(`[data-n="${m.n}"]`)) { const d = day(m.at); if (d !== lastDay) f.append(el("h2", "ngay", (lastDay = d))); f.append(bubble(m)); mine ||= m.me; }
    if (!f.childNodes.length) return;
    log.append(f);
    // đang đọc đoạn cũ thì không kéo xuống, chỉ báo có tin mới
    if (near || mine) bottom(); else fresh.hidden = false;
  }

  const keep = () => { if (cur) drafts.set(cur, { mode, text: box.value }); };
  const size = () => { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60; box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight + 2, 132)}px`; if (near) bottom(); };
  function leave() { keep(); cur = null; pushed = false; panel?.close(); draw(); }
  async function show(id) {
    if (cur !== id) keep();
    if (api.hist && !cur) { history.pushState({ khach: 1 }, ""); pushed = true; }
    cur = id; log.textContent = ""; lastDay = ""; seen = []; fresh.hidden = true;
    const d = drafts.get(id);
    setMode(d?.mode || "send"); box.value = d?.text || ""; draw(); size();
    const slow = setTimeout(() => cur === id && !log.firstChild && log.append(el("p", "tai", "Đang mở đoạn chat…")), 150);
    try { const list = await api.open(id); if (cur === id) { add(list, true); } } catch (e) { if (cur === id) leave(); say(e.message, true); } finally { clearTimeout(slow); }
  }
  function setMode(m) {
    mode = m;
    const owner = rows.get(cur)?.owner;
    const label = { send: "Nhắn khách", note: owner ? `Nhắc riêng ${owner}` : "", report: "Báo kết quả", hai: "Dặn H·ai" };
    box.placeholder = { send: "Tin nhắn", note: `Chỉ ${owner} thấy, khách không thấy`, report: "Khách cần gì, hẹn khi nào", hai: "Muốn nói gì với khách?" }[m];
    box.setAttribute("aria-label", label[m]);
    const nut = { send: "Gửi", note: "Nhắc", report: "Lưu", hai: "Nhờ" }[m];
    if (m === "send") go.innerHTML = GUI; else go.textContent = nut;
    go.setAttribute("aria-label", nut);
    form.className = m;
    tabs.replaceChildren(...["send", boss ? "note" : "report", m === "hai" && "hai"].filter((k) => label[k]).map((k) => { const b = button("", label[k], () => { setMode(k); box.focus(); }); b.setAttribute("aria-pressed", k === m); return b; }));
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = box.value.trim(), id = cur, m = mode;
    if (!id) return;
    if (!text) return box.focus();
    box.value = ""; size(); drafts.delete(id);
    if (m === "hai") return ask(text).catch(() => { if (cur === id && !box.value) { box.value = text; size(); } });
    const undo = () => { if (cur !== id) drafts.set(id, { mode: m, text }); else if (!box.value) { setMode(m); box.value = text; size(); } };
    if (m !== "send") return act(m === "note" ? "note" : "mark", { id, text, what: "report" }).then(() => { if (cur === id) setMode("send"); say(m === "note" ? "Đã nhắc riêng" : "Đã lưu kết quả"); }, undo);
    // hiện tin ngay, không chờ máy chủ
    const b = bubble({ from: "nv", me: true, by: api.me.name, text, wait: true });
    log.append(b); bottom();
    act("send", { id, text }).then(() => b.remove(), () => { b.remove(); undo(); });
  };
  box.oninput = size;
  box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };

  // ---------- bảng việc của manager: <dialog> tự giữ và trả tiêu điểm, Esc để đóng ----------
  function sheet(name) {
    const d = el("dialog", "sheet"), h = el("h1", "", name); h.id = "ten-bang";
    d.setAttribute("aria-labelledby", "ten-bang");
    d.onclick = (e) => { if (e.target === d) d.close(); }; // không trả false: sẽ chặn cả việc chọn NMG
    d.onclose = () => { d.remove(); if (panel === d) panel = null; };
    const body = el("div", "body"); d.append(body); body.append(h);
    root.append(d); panel = d; d.showModal();
    return { d, body };
  }
  function invite() {
    const { d, body } = sheet("Mời NMG đăng nhập"), out = el("input"), copy = button("go", "Chép link", () => { out.select(); (navigator.clipboard?.writeText(out.value) || Promise.reject()).then(() => { d.close(); say("Đã chép link"); }, () => (copy.textContent = "Giữ để chép link")); });
    const pick = el("div", "chon"), done = el("div", "ra"); done.hidden = true; out.readOnly = true; out.setAttribute("aria-label", "Link đăng nhập");
    const note = el("p"); done.append(note, out, copy);
    for (const a of api.team()) pick.append(button("dong", a.name, () => api.link(a.id).then((r) => { out.value = r.link.startsWith("/") ? location.origin + r.link : r.link; note.textContent = `Gửi link này cho ${a.name}. Link dùng một lần, trong 24 giờ.`; pick.hidden = true; done.hidden = false; copy.focus(); }, (e) => { d.close(); say(e.message, true); })));
    body.append(pick, done, button("ghost", "Đóng", () => d.close()));
  }
  function manage() {
    const r = rows.get(cur);
    if (!r) return;
    const { d, body } = sheet(r.name), f = el("form"), set = el("fieldset"), ok = el("button", "go", r.owner ? "Chọn NMG để chuyển" : "Chọn NMG để giao");
    const run = (name, data, text) => act(name, { id: r.id, ...data }).then(() => { d.close(); say(text); }, () => d.close());
    let to = null;
    set.append(el("legend", "", r.owner ? "Chuyển cho NMG khác" : "Giao cho NMG"));
    for (const a of api.team()) if (a.id !== r.ownerId) {
      const l = el("label", "dong"), i = el("input"); i.type = "radio"; i.name = "nmg"; i.value = a.id;
      i.onchange = () => { to = a; ok.textContent = `${r.owner ? "Chuyển" : "Giao"} cho ${a.name}`; };
      l.append(i, el("span", "", a.name), el("small", "", [`điểm ${a.score}`, `${a.holding} khách`, a.locked ? "đang ngưng nhận" : a.busy && "đang bận"].filter(Boolean).join(" · "))); set.append(l);
    }
    f.append(set);
    if (r.owner) f.append(el("p", "", `${r.owner} sẽ không còn thấy khách này và đoạn chat.`));
    f.append(ok);
    f.onsubmit = (e) => { e.preventDefault(); if (to) run("transfer", { to: to.id }, `Đã ${r.owner ? "chuyển" : "giao"} ${r.name} cho ${to.name}`); else set.querySelector("input")?.focus(); };
    body.append(f);
    if (r.owner) {
      const g = el("div", "ghi"); g.append(el("h2", "", "Ghi nhận"));
      for (const [what, has, name, text] of [["visit", r.visit, "tham quan", "Ghi đã tham quan"], ["deposit", r.deposit, "cọc", "Ghi đã cọc"]]) {
        if (has) { g.append(el("p", "", `Đã ghi khách ${name}.`)); continue; }
        // cộng điểm cho NMG và không gỡ được, nên hỏi lại
        const b = button("ghost", text, () => { const a = el("div", "hoi"), no = button("ghost", "Quay lại", () => { a.replaceWith(b); b.focus(); }); a.append(el("p", "", `${r.name} đã ${name}? ${r.owner} được cộng điểm, ghi rồi không gỡ được.`), no, button("go", text, () => run("mark", { what }, `Đã ghi ${r.name} ${name}`))); b.replaceWith(a); no.focus(); });
        g.append(b);
      }
      body.append(g);
    }
    body.append(button("ghost", "Đóng", () => d.close()));
  }

  // ev = { me?, id?, row|null, msgs[] }; row = null nghĩa là không còn quyền xem: xoá ngay khỏi màn hình
  api.on((ev) => {
    if (stop) return;
    if (ev.me) api.me = ev.me;
    if (ev.reset) { rows.clear(); for (const r of ev.reset) rows.set(r.id, r); if (cur && rows.has(cur)) show(cur); }
    if (ev.id) {
      const old = rows.get(ev.id)?.owner;
      if (ev.row) rows.set(ev.id, ev.row); else { rows.delete(ev.id); drafts.delete(ev.id); }
      if (ev.id === cur && ev.row) { if (ev.msgs?.length) add(ev.msgs); if (old !== ev.row.owner) setMode(mode === "note" && !ev.row.owner ? "send" : mode); }
    }
    if (cur && !rows.has(cur)) { const id = cur; log.textContent = ""; box.value = ""; if (pushed) history.back(); leave(); drafts.delete(id); say("Khách này đã được chuyển cho người khác."); }
    draw();
  });
  const pop = () => cur && leave();
  if (api.hist) addEventListener("popstate", pop);
  for (const r of api.list()) rows.set(r.id, r);
  setMode("send"); draw();
  if (api.start && rows.has(api.start)) show(api.start);
  const clock = setInterval(draw, 15000);
  return { draw, show: (id) => rows.has(id) && show(id), close() { stop = true; clearInterval(clock); panel?.close(); removeEventListener("popstate", pop); } };
}
