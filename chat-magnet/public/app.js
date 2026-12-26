// Trang chat của NMG và manager. Không thư viện. Dùng chung cho máy chủ thật và bản bấm thử:
// api = { me, list(), open(id), act(việc, dữ liệu), team(), on(hàm) }
export function mount(root, api) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const hm = (t) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const now = api.now || Date.now;
  const boss = api.me.role === "manager";
  const rows = new Map(), nodes = new Map();
  let cur = null, mode = "send", stop = false;
  root.textContent = "";
  root.className = boss ? "app boss" : "app"; // trang manager có màu riêng để không nhầm với trang NMG
  const side = el("section", "side"), main = el("section", "main");
  const head = el("header"), title = el("b"), sub = el("small"), ul = el("div", "list");
  head.append(title, sub); side.append(head);
  if (boss && api.link) { // manager tạo link đăng nhập cho NMG
    const s = el("select", "link"), o = el("input", "link"); s.id = "tao-link"; s.setAttribute("aria-label", "Tạo link đăng nhập cho NMG"); o.readOnly = true; o.hidden = true; o.setAttribute("aria-label", "Link đăng nhập"); o.onfocus = () => o.select();
    const fill = () => { s.replaceChildren(new Option("Tạo link đăng nhập cho…", "")); for (const a of api.team()) s.append(new Option(a.name, a.id)); };
    fill(); s.onfocus = fill;
    s.onchange = () => s.value && api.link(s.value).then((r) => { o.value = r.link.startsWith("/") ? location.origin + r.link : r.link; o.hidden = false; o.focus(); }, (e) => { o.value = e.message; o.hidden = false; });
    side.append(s, o);
  }
  side.append(ul); root.append(side, main);
  const bar = el("header"), back = el("button", "back", "‹"), who = el("div", "who"), log = el("div", "log"), tools = el("div", "tools"), err = el("p", "err"), form = el("form"), box = el("textarea"), go = el("button", "go", "Gửi");
  back.type = "button"; back.setAttribute("aria-label", "Về danh sách khách"); back.onclick = () => { cur = null; draw(); };
  box.rows = 1; box.id = "tin"; box.placeholder = "Nhập tin nhắn"; box.setAttribute("aria-label", "Tin nhắn"); box.enterKeyHint = "send";
  err.setAttribute("role", "alert"); log.setAttribute("aria-live", "polite");
  form.append(box, go); bar.append(back, who); if (boss) bar.append(el("span", "vaitro", `Manager ${api.me.name}`)); main.append(bar, log, tools, err, form);

  const fail = (e) => { err.textContent = e.message || "Chưa gửi được, thử lại nhé."; setTimeout(() => (err.textContent = ""), 5000); };
  const act = (name, data) => Promise.resolve().then(() => api.act(name, data)).catch((e) => { fail(e); throw e; });

  function status(r) {
    if (r.due) { const m = Math.ceil((r.due - now()) / 60000); return [m > 0 ? `còn ${m} phút` : "quá hạn", "hot"]; }
    if (r.need) return ["cần giao", "hot"];
    if (r.queued) return ["chờ 8:00", ""];
    if (r.late) return ["chờ quá 2 giờ", "hot"];
    if (r.wait) return ["chờ trả lời", "warm"];
    return [r.deposit ? "đã cọc" : r.visit ? "đã tham quan" : "đã trả lời", ""];
  }
  function drawRow(r) {
    let b = nodes.get(r.id);
    if (!b) { b = el("button", "row"); b.type = "button"; b.append(el("b"), el("i"), el("span")); b.onclick = () => show(r.id); nodes.set(r.id, b); }
    const [n, s, t] = b.children, [text, cls] = status(r);
    n.textContent = r.name; s.textContent = text; s.className = cls;
    t.textContent = (boss ? `${r.owner || "Chưa giao"} · ` : "") + r.last;
    b.classList.toggle("on", r.id === cur);
    return b;
  }
  function draw() {
    const all = [...rows.values()].sort((a, b) => !!b.need - !!a.need || !!b.due - !!a.due || b.at - a.at);
    // chỉ dời các dòng sai chỗ, không vẽ lại cả danh sách
    all.forEach((r, i) => { const b = drawRow(r); if (ul.children[i] !== b) ul.insertBefore(b, ul.children[i] || null); });
    for (const [id, b] of nodes) if (!rows.has(id)) { b.remove(); nodes.delete(id); }
    title.textContent = boss ? `Manager ${api.me.name}` : "Khách của tôi";
    sub.textContent = (boss ? "Tất cả " : "") + `${rows.size} khách` + (api.me.score != null ? ` · điểm CSKH ${api.me.score}` : "") + (api.me.locked ? " · đang ngưng nhận khách" : "");
    ul.classList.toggle("none", !rows.size);
    root.classList.toggle("chat", !!cur);
    if (cur) { const r = rows.get(cur); who.textContent = ""; who.append(el("b", "", r.name), el("small", "", [boss && (r.owner ? `Khách của ${r.owner}` : "Chưa giao cho ai"), status(r)[0], boss && r.phone].filter(Boolean).join(" · "))); }
  }
  function bubble(m) {
    const b = el("div", `msg ${m.from}${m.me ? " me" : ""}${m.wait ? " wait" : ""}`);
    if (m.from !== "kh") b.append(el("small", "", m.from === "nhac" ? `Nội bộ · ${m.by}` : m.via === "troly" ? `${m.sig} soạn · ${m.by} duyệt` : m.by + (m.via ? " · nhắn qua trợ lý" : "")));
    b.append(el("p", "", m.sig ? `${m.text}\n-${m.sig}` : m.text), el("time", "", m.wait ? "đang gửi" : hm(m.at)));
    b.dataset.n = m.n || "";
    return b;
  }
  const add = (list) => { const f = document.createDocumentFragment(); for (const m of list) if (!log.querySelector(`[data-n="${m.n}"]`)) f.append(bubble(m)); log.append(f); log.scrollTop = log.scrollHeight; };

  async function show(id) {
    cur = id; log.textContent = ""; err.textContent = ""; setMode("send"); draw();
    try { const list = await api.open(id); if (cur === id) add(list); } catch (e) { if (cur === id) { cur = null; draw(); } fail(e); }
  }
  function setMode(m) {
    mode = m;
    box.placeholder = { send: boss ? "Vào phụ: khách sẽ thấy tin này" : "Nhập tin nhắn", note: "Nhắc riêng NMG, khách không thấy", report: "Kết quả: khách cần gì, hẹn khi nào" }[m];
    go.textContent = { send: "Gửi", note: "Nhắc", report: "Lưu" }[m];
    form.className = m;
    drawTools();
  }
  function drawTools() {
    tools.textContent = "";
    const btn = (text, fn, on) => { const b = el("button", on ? "on" : "", text); b.type = "button"; b.onclick = fn; tools.append(b); };
    if (!boss) return btn("Báo kết quả", () => { setMode(mode === "report" ? "send" : "report"); box.focus(); }, mode === "report");
    btn("Nhắc riêng", () => { setMode(mode === "note" ? "send" : "note"); box.focus(); }, mode === "note");
    const sel = el("select"); sel.id = "chuyen"; sel.setAttribute("aria-label", "Chuyển khách cho NMG");
    sel.append(new Option("Chuyển cho…", ""));
    for (const a of api.team()) sel.append(new Option(`${a.name} (điểm ${a.score}, ${a.holding} khách)`, a.id));
    sel.onchange = () => sel.value && act("transfer", { id: cur, to: sel.value }).then(drawTools, drawTools);
    tools.append(sel);
    btn("Đã tham quan", () => act("mark", { id: cur, what: "visit" }).catch(() => {}));
    btn("Đã cọc", () => act("mark", { id: cur, what: "deposit" }).catch(() => {}));
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = box.value.trim(), id = cur, m = mode;
    if (!text || !id) return;
    box.value = ""; box.style.height = "";
    if (m !== "send") return act(m === "note" ? "note" : "mark", { id, text, what: "report" }).then(() => setMode("send"), () => { box.value ||= text; });
    // hiện tin ngay, không chờ máy chủ
    const b = bubble({ from: "nv", me: true, by: api.me.name, text, wait: true });
    log.append(b); log.scrollTop = log.scrollHeight;
    act("send", { id, text }).then(() => b.remove(), () => { b.remove(); if (cur === id) box.value ||= text; });
  };
  box.oninput = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 120)}px`; };
  box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };

  // ev = { me?, id?, row|null, msgs[] }; row = null nghĩa là không còn quyền xem: xoá ngay khỏi màn hình
  api.on((ev) => {
    if (stop) return;
    if (ev.me) api.me = ev.me;
    if (ev.reset) { rows.clear(); for (const r of ev.reset) rows.set(r.id, r); if (cur && rows.has(cur)) show(cur); }
    if (ev.id) {
      if (ev.row) rows.set(ev.id, ev.row); else rows.delete(ev.id);
      if (ev.id === cur && ev.row && ev.msgs?.length) add(ev.msgs);
    }
    if (cur && !rows.has(cur)) { cur = null; log.textContent = ""; box.value = ""; draw(); fail(new Error("Khách này đã được chuyển cho người khác.")); side.prepend(err); setTimeout(() => main.insertBefore(err, form), 5000); }
    draw();
  });
  for (const r of api.list()) rows.set(r.id, r);
  setMode("send"); draw();
  if (api.start && rows.has(api.start)) show(api.start);
  const clock = setInterval(draw, 15000);
  return { draw, show: (id) => rows.has(id) && show(id), close() { stop = true; clearInterval(clock); } };
}
