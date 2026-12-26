import { test } from "node:test";
import assert from "node:assert/strict";
import { createCore } from "../core.js";
import { createAssistant, createDraft, soanMau } from "../assistant.js";

const nap = () => new Promise((k) => setImmediate(k));
function setup(soan = soanMau, n = 1) {
  const t = { now: Date.UTC(2026, 11, 26, 3) };
  let bot;
  const core = createCore({ now: () => t.now, onChange: (id) => id && bot?.sync(id) });
  for (let i = 1; i <= n; i++) core.db.agents.push({ id: `n${i}`, name: `NMG ${i}`, role: "nmg" });
  core.db.agents.push({ id: "m", name: "QL", role: "manager" });
  bot = createAssistant({ core, soan, now: () => t.now });
  const kh = async (z, text, name = z) => { core.incoming(z, name, text); await nap(); };
  const nmg = async (text, id = "n1") => { t.now += 5000; await bot.hear(id, text); await nap(); };
  const last = (id = "n1") => bot.log(id).filter((m) => !m.me).at(-1)?.text || "";
  const got = (z) => core.customerView(z).filter((m) => !m.me).map((m) => m.text);
  return { t, core, bot, kh, nmg, last, got, m: core.agent("m") };
}

test("khách hỏi lô 29: trợ lý soạn sẵn, NMG nhắn OK mới gửi, manager thấy ai duyệt", async () => {
  const s = setup();
  await s.kh("Miss A", "Lô số 29 nằm ở đâu em?");
  assert.match(s.last(), /Miss A hỏi:\n“Lô số 29 nằm ở đâu em\?”[\s\S]*mặt sông/);
  assert.deepEqual(s.got("Miss A"), [], "chưa OK thì khách chưa nhận gì");
  await s.nmg("Ok em");
  assert.match(s.got("Miss A")[0], /lô 29 nằm mặt sông/);
  const x = s.core.open(s.m, "K1").at(-1);
  assert.deepEqual([x.by, x.via], ["NMG 1", "troly"]);
  assert.equal(s.core.db.turns[0].points, 80, "duyệt cho trợ lý gửi cũng tính là trả lời đúng hạn");
});

test("NMG nói lại: trợ lý đưa xem trước, OK mới gửi đúng câu đó", async () => {
  const s = setup();
  await s.kh("Miss A", "lô 29 ở đâu");
  await s.nmg("thêm lô này là căn góc nữa");
  assert.match(s.last(), /Em sẽ gửi cho Miss A:[\s\S]*mặt sông[\s\S]*căn góc/);
  assert.deepEqual(s.got("Miss A"), []);
  await s.nmg("Chào chị, em gọi chị lúc 3 giờ nhé");
  await s.nmg("gửi đi");
  assert.deepEqual(s.got("Miss A"), ["Chào chị, em gọi chị lúc 3 giờ nhé  —1"]);
});

test("không có thông tin thì không bịa; OK lúc đó không gửi gì", async () => {
  const s = setup();
  for (const [z, q] of [["A", "lô 88 ở đâu"], ["B", "lô 29 giá bao nhiêu"]]) {
    await s.kh(z, q);
    assert.match(s.last(), /chưa có thông tin/);
    await s.nmg("ok");
    assert.deepEqual(s.got(z), []);
    await s.nmg("để em hỏi rồi báo mình ngay ạ"); await s.nmg("ok");
    assert.equal(s.got(z).length, 1);
  }
});

test("hai khách cùng lúc: hỏi từng người, OK liền tay không lọt sang khách sau", async () => {
  const s = setup();
  await s.kh("A", "lô 29 ở đâu"); await s.kh("B", "lô 12 ở đâu");
  assert.match(s.last(), /Khách A hỏi/);
  await s.nmg("ok");
  assert.match(s.last(), /Khách B hỏi/);
  await s.bot.hear("n1", "ok"); // bấm tiếp ngay, chưa kịp đọc
  assert.deepEqual(s.got("B"), []);
  assert.match(s.last(), /đọc lại/);
  await s.nmg("ok");
  assert.match(s.got("B")[0], /lô 12/);
  assert.equal(s.got("A").length, 1);
});

test("khách nhắn thêm khi NMG chưa duyệt: soạn lại, câu cũ không gửi", async () => {
  const s = setup();
  await s.kh("A", "lô 29 ở đâu"); s.t.now += 60000;
  await s.kh("A", "à không, lô 12 cơ");
  assert.match(s.last(), /lô 12 cơ/);
  await s.bot.hear("n1", "ok");
  assert.deepEqual(s.got("A"), []);
});

test("soạn chậm (AI): câu trả lời về trễ sau khi khách đã chuyển thì bỏ", async () => {
  const wait = [];
  const s = setup(() => new Promise((k) => wait.push(k)), 2);
  await s.kh("A", "lô 29 ở đâu");
  s.core.transfer(s.m, "K1", "n2");
  wait[0]("câu cũ"); await nap();
  assert.equal(s.bot.log("n1").length, 0);
  wait[1]("câu mới"); await nap();
  assert.match(s.last("n2"), /câu mới/);
});

test("khách bị chuyển: NMG cũ nhắn OK không gửi được; đọc trực tiếp thì trợ lý thôi soạn", async () => {
  const s = setup(soanMau, 2);
  await s.kh("A", "lô 29 ở đâu");
  s.core.transfer(s.m, "K1", "n2"); await nap();
  assert.match(s.last("n1"), /đã chuyển cho người khác/);
  await s.nmg("ok", "n1");
  assert.deepEqual(s.got("A"), []);
  s.bot.direct("n1", "K1"); // không giữ khách thì vô hiệu
  s.bot.direct("n2", "K1");
  assert.match(s.last("n2"), /chat trực tiếp/);
  await s.kh("A", "lô 12 ở đâu");
  assert.match(s.last("n2"), /chat trực tiếp/);
  s.t.now += 31 * 60000; s.bot.tick(); await nap();
  assert.match(s.last("n2"), /Khách A hỏi/, "NMG bỏ dở quá 30 phút thì trợ lý hỏi lại");
});

test("từ chối, để sau, nhắc trước hạn, và che SĐT", async () => {
  const s = setup();
  await s.kh("A", "lô 29 ở đâu, số chị 0911 222 333"); await s.kh("B", "lô 12 ở đâu");
  assert.doesNotMatch(s.last(), /222/);
  await s.nmg("dừng"); await s.nmg("ok");
  assert.deepEqual(s.got("A"), []);
  await s.nmg("để sau");
  assert.match(s.last(), /Khách B hỏi/);
  s.t.now += 10.5 * 60000; s.bot.tick(); s.bot.tick(); await nap();
  assert.equal(s.bot.log("n1").filter((m) => /Khách A còn \d phút/.test(m.text)).length, 1);
});

test("chữ ký: H·ai cho câu trợ lý soạn, tên NMG cho lời NMG, tên manager khi can thiệp", async () => {
  const s = setup();
  s.core.sync([{ id: "n1", name: "Trần Thị Hương", role: "nmg" }, { id: "n9", name: "Lê Dung", role: "manager" }]);
  const huong = s.core.agent("n1"), dung = s.core.agent("n9");
  await s.kh("A", "lô 29 ở đâu");
  assert.match(s.last(), /công viên ạ\.  —H·ai”/, "NMG xem trước đúng chữ ký khách sẽ thấy");
  await s.nmg("ok");
  assert.match(s.got("A")[0], /  —H·ai$/);
  await s.kh("A", "giá bao nhiêu"); await s.nmg("Để em hỏi rồi báo chị nhé"); 
  assert.match(s.last(), /báo chị nhé  —Hương”/);
  await s.nmg("ok");
  s.core.send(huong, "K1", "Em gửi chị ạ"); s.core.send(dung, "K1", "Chào chị");
  assert.deepEqual(s.got("A").slice(1), ["Để em hỏi rồi báo chị nhé  —Hương", "Em gửi chị ạ  —Hương", "Chào chị  —Dung"]);
  // gõ sẵn chữ ký thì không ký đôi; không ký được tên người khác
  s.core.send(huong, "K1", "Dạ vâng - Hương"); s.core.send(huong, "K1", "Dạ vâng\n-Dung"); s.core.send(huong, "K1", "Dạ vâng  —Hương"); s.core.send(huong, "K1", "Căn view sông Hương");
  assert.deepEqual(s.got("A").slice(4), ["Dạ vâng  —Hương", "Dạ vâng  —Hương", "Dạ vâng  —Hương", "Căn view sông Hương  —Hương"]);
  assert.throws(() => s.core.send(huong, "K1", "-Hương"), /trống/);
});

test("trùng tên: ký cả họ tên; có sign thì dùng sign", () => {
  const { core } = setup();
  core.sync([{ id: "a", name: "Trần Hương", role: "nmg" }, { id: "b", name: "Lê Hương", role: "nmg" }, { id: "c", name: "Vũ Dung", role: "manager", sign: "Dung NHD" }]);
  assert.deepEqual(["a", "b", "c"].map((i) => core.signOf(core.agent(i))), ["Trần Hương", "Lê Hương", "Dung NHD"]);
});

test("H·ai trên trang chat: chỉ soạn, không tự gửi; gửi y nguyên ký H·ai, sửa rồi ký tên người gửi", async () => {
  const s = setup(soanMau, 2);
  await s.kh("A", "lô 29 ở đâu");
  const a = s.core.agent("n1"), h = createDraft({ core: s.core, soan: soanMau });
  const { text } = await h.draft(a, "K1");
  assert.match(text, /mặt sông/);
  assert.deepEqual(s.got("A"), []);
  h.send(a, "K1", text); h.send(a, "K1", text);
  const l = await h.draft(a, "K1", "thêm lô này là căn góc", text);
  h.send(a, "K1", l.text + " Chị xem nhé.");
  assert.deepEqual(s.got("A").map((x) => x.split("  —")[1]), ["H·ai", "1", "1"]);
  await assert.rejects(h.draft(s.core.agent("n2"), "K1"), /Không tìm thấy/);
});

test("H·ai trên trang chat: không đưa SĐT khách cho AI kể cả khi manager nhờ; mất quyền giữa chừng thì không trả câu", async () => {
  let nhan, xong;
  const s = setup(soanMau, 2);
  await s.kh("A", "lô 29 ở đâu, gọi 0911 222 333");
  const h = createDraft({ core: s.core, soan: (x) => { nhan = x; return new Promise((k) => (xong = k)); } });
  const p = h.draft(s.m, "K1"); xong("x"); await p;
  assert.doesNotMatch(JSON.stringify(nhan), /222/);
  const q = h.draft(s.core.agent("n1"), "K1");
  s.core.transfer(s.m, "K1", "n2"); xong("x");
  await assert.rejects(q, /Không tìm thấy/);
});

test("ảnh, vị trí, sticker: chỉ giữ trường đã biết, che SĐT trong tên với NMG và AI; thả tim không tính là trả lời", async () => {
  const s = setup(soanMau, 1), a = s.core.agent("n1");
  s.core.incoming("z", "Hoa", "", { loai: "vitri", ten: "Nhà em 0911 222 333", diachi: "gọi 0911222333", lat: 1, lng: 2, la: "x" });
  const [m] = s.core.open(a, "K1");
  assert.deepEqual(m.kem, { loai: "vitri", ten: "Nhà em [SĐT lưu ở NHD]", diachi: "gọi [SĐT lưu ở NHD]", lat: 1, lng: 2 });
  assert.match(s.core.open(s.m, "K1")[0].kem.ten, /0911/);
  assert.match(s.core.row(a, "K1").last, /^\[Vị trí\] Nhà em \[SĐT/);
  assert.equal(s.core.incoming("z", "Hoa", "", { loai: "link", ten: "x", url: "javascript:alert(1)" }), null);
  assert.equal(s.core.incoming("z", "Hoa", "", { loai: "anh", ds: [{ src: "https://theo-doi.example/a.png" }] }), null);
  const cho = s.core.row(a, "K1").due, seq = s.core.db.seq;
  s.core.react(a, "K1", m.n);
  assert.equal(s.core.row(a, "K1").due, cho);
  assert.deepEqual(s.core.fresh(a, "K1", seq)[0].cx, { hinh: ["❤️"], so: 1, toi: true });
  s.core.react(a, "K1", m.n);
  assert.equal(s.core.open(a, "K1")[0].cx, undefined);
  assert.throws(() => s.core.react(a, "K1", m.n, "<b>"), /Không thả/);
});

test("nhóm Magnet: H·ai soạn, người kia đồng ý được; có tin mới thì hỏi lại; không gửi hai lần; nội bộ không tới AI", async () => {
  const s = setup(soanMau, 2); await s.kh("A", "lô 29 ở đâu");
  let nhan; const h = createDraft({ core: s.core, soan: (x) => { nhan = x; return soanMau(x); } }), a = s.core.agent("n1"), nhom = (v) => s.core.open(v, "K1").filter((m) => m.from === "nhac");
  s.core.note(s.m, "K1", "khách này nội bộ giảm 5%");
  await h.soanNhom(a, "K1"); assert.doesNotMatch(JSON.stringify(nhan), /giảm 5%/);
  const n1 = nhom(s.m).at(-1); assert.match(n1.cau, /mặt sông/); assert.deepEqual([n1.sig, n1.ky, n1.xong], ["H·ai", "H·ai", false]);
  assert.deepEqual(s.got("A"), [], "chưa đồng ý thì chưa gửi");
  await s.kh("A", "có gần trường không"); h.duyet(s.m, "K1", n1.n);
  assert.deepEqual(s.got("A"), []); const n2 = nhom(a).at(-1); assert.match(n2.text, /gần trường/); assert.equal(n2.cau, n1.cau);
  h.duyet(s.m, "K1", n2.n); assert.match(s.got("A").at(-1), /  —H·ai$/); assert.throws(() => h.duyet(a, "K1", n2.n), /đã gửi/); assert.equal(s.got("A").length, 1);
  await h.soanNhom(a, "K1", "Dạ em gọi anh sau ạ"); assert.equal(nhom(a).at(-1).ky, "1", "giữ nguyên lời thì ký tên người đó"); h.thoi(s.m, "K1", nhom(a).at(-1).n); assert.throws(() => h.duyet(a, "K1", nhom(a).at(-2).n), /đã gửi/); assert.equal(s.got("A").length, 1);
  s.core.transfer(s.m, "K1", "n2"); assert.equal(nhom(s.core.agent("n2")).length, 0, "NMG nhận khách sau không đọc được nhóm cũ");
  await assert.rejects(h.soanNhom(a, "K1"), /Không tìm thấy/);
});

test("nhắn “mở” thì có link mới, không lẫn với câu muốn nói với khách", async () => {
  const s = setup(); await s.kh("A", "lô 29 ở đâu?");
  for (const t of ["Mở", "mở link nhé", "cho em xin link", "Gửi link mới", "đăng nhập"]) { await s.nmg(t); assert.equal(s.bot.log("n1").at(-1).vao, true, t); }
  await s.nmg("mở bán tháng 3 ạ"); assert.ok(!s.bot.log("n1").at(-1).vao); await s.nmg("gửi link dự án cho khách"); assert.ok(!s.bot.log("n1").at(-1).vao);
});
