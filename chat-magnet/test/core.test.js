import { test } from "node:test";
import assert from "node:assert/strict";
import { createCore, Denied } from "../core.js";

const MIN = 60000;
function setup(n = 4, rule = {}) {
  const t = { now: Date.UTC(2026, 11, 26, 3) }; // 10:00 giờ VN
  const core = createCore({ now: () => t.now, rule });
  for (let i = 1; i <= n; i++) core.db.agents.push({ id: `n${i}`, name: `NMG ${i}`, role: "nmg" });
  core.db.agents.push({ id: "m", name: "Manager", role: "manager" });
  const a = (id) => core.agent(id);
  const owner = (cid) => core.db.customers.find((c) => c.id === cid).owner;
  return { core, t, a, owner, m: a("m") };
}

test("24 NMG điểm bằng nhau: ai cũng được số khách như nhau, lần lượt theo thứ tự đầu", () => {
  const { core, owner } = setup(24);
  const got = [];
  for (let i = 0; i < 48; i++) got.push(owner(core.incoming(`z${i}`, "K", "chào")));
  assert.equal(new Set(got.slice(0, 24)).size, 24);
  assert.equal(got[0], "n1");
  for (let i = 1; i <= 24; i++) assert.equal(got.filter((x) => x === `n${i}`).length, 2);
});

test("điểm cao nhận nhiều hơn, điểm thấp vẫn có khách", () => {
  const { core } = setup(2);
  for (let i = 0; i < 20; i++) core.db.turns.push({ cid: "x", agent: "n1", points: 200 }, { cid: "x", agent: "n2", points: 0 });
  assert.ok(core.score("n1") > 160 && core.score("n2") < 40);
  for (let i = 0; i < 40; i++) core.incoming(`z${i}`, "K", "chào");
  const n = (id) => core.db.customers.filter((c) => c.owner === id).length;
  assert.ok(n("n1") > 2 * n("n2") && n("n2") >= 8, `${n("n1")}/${n("n2")}`);
});

test("NMG không đọc, không nhắn, không thấy được khách của NMG khác", () => {
  const { core, a, owner } = setup();
  const k1 = core.incoming("z1", "Minh Anh", "căn ven sông"), k2 = core.incoming("z2", "Hoa", "giá sao em");
  const [x, y] = [a(owner(k1)), a(owner(k2))];
  assert.notEqual(x.id, y.id);
  assert.deepEqual(core.list(x).map((r) => r.id), [k1]);
  assert.throws(() => core.open(x, k2), Denied);
  assert.throws(() => core.send(x, k2, "chào chị"), Denied);
  assert.throws(() => core.mark(x, k2, "report", "x"), Denied);
  assert.equal(core.row(x, k2), null);
  assert.deepEqual(core.fresh(x, k2, 0), []);
  for (const f of [() => core.note(x, k2, "x"), () => core.docNhom(x, k2), () => core.nhap(x, k2), () => core.transfer(x, k1, y.id), () => core.team(x), () => core.unlock(x, x.id)]) assert.throws(f, Denied);
  let same; try { core.open(x, "K999"); } catch (e) { same = e.message; }
  assert.throws(() => core.open(x, k2), { message: same }); // không dò được khách có tồn tại hay không
});

test("chuyển đi là mất quyền ngay cả đoạn cũ; được giao lại thì xem lại toàn bộ", () => {
  const { core, a, m } = setup();
  const k = core.incoming("z1", "Minh Anh", "chào em");
  core.send(a("n1"), k, "Dạ chào chị");
  core.transfer(m, k, "n2", "n1 nghỉ phép");
  assert.throws(() => core.open(a("n1"), k), Denied);
  assert.deepEqual(core.list(a("n1")), []);
  assert.equal(core.open(a("n2"), k).length, 2);
  core.send(a("n2"), k, "Em là NMG 2");
  core.transfer(m, k, "n1", "giao lại");
  assert.equal(core.open(a("n1"), k).length, 3);
  assert.throws(() => core.open(a("n2"), k), Denied);
  assert.deepEqual(core.db.log.map((l) => l.to), ["n1", "n2", "n1"]);
});

test("quá 15 phút tự chuyển, không quay lại người cũ; qua 3 người thì báo manager", () => {
  const { core, t, a, owner, m } = setup(5);
  const k = core.incoming("z1", "K", "alo");
  const seen = [owner(k)];
  t.now += 15 * MIN; core.tick();
  assert.equal(owner(k), seen[0], "đúng 15 phút vẫn còn hạn");
  for (let i = 0; i < 3; i++) { t.now += 16 * MIN; core.tick(); seen.push(owner(k)); }
  assert.equal(seen[3], null);
  assert.equal(new Set(seen.slice(0, 3)).size, 3);
  assert.equal(core.row(m, k).need, true);
  for (const id of seen.slice(0, 3)) { assert.throws(() => core.open(a(id), k), Denied); assert.ok(core.score(id) < 100); }
});

test("đã trả lời thì không tự chuyển; khách chờ quá 2 giờ chỉ báo manager", () => {
  const { core, t, a, owner, m } = setup();
  const k = core.incoming("z1", "K", "alo");
  core.send(a("n1"), k, "Dạ em nghe");
  core.incoming("z1", "K", "giá bao nhiêu");
  t.now += 121 * MIN; core.tick();
  assert.equal(owner(k), "n1");
  assert.equal(core.row(m, k).late, true);
  core.send(m, k, "Dạ em phụ bạn NMG ạ");
  core.tick();
  assert.equal(core.row(m, k).late, false);
  assert.equal(owner(k), "n1");
});

test("nhóm Magnet: manager và NMG nhắn hai chiều, báo tin chưa xem, không lẫn vào danh sách và chat khách", () => {
  const { core, a, m } = setup(), k = core.incoming("z1", "K", "alo"), h = a("n1");
  core.note(m, k, "hỏi ngân sách nhé"); core.note(h, k, "dạ chị, 10 tỷ ạ");
  assert.deepEqual(core.open(m, k).filter((x) => x.from === "nhac").map((x) => [x.sig, x.me]), core.open(h, k).filter((x) => x.from === "nhac").map((x) => [x.sig, !x.me]));
  assert.equal(core.row(h, k).moi, undefined); assert.equal(core.row(m, k).moi.text, "dạ chị, 10 tỷ ạ");
  core.docNhom(m, k); assert.equal(core.row(m, k).moi, undefined);
  assert.equal(core.row(m, k).last, "alo"); assert.equal(core.customerView("z1").length, 1);
  for (let i = 0; i < 60; i++) core.note(h, k, `n${i}`);
  assert.ok(core.open(h, k).some((x) => x.text === "alo"), "nhắn nội bộ nhiều không đẩy mất tin của khách");
});

test("lời nhắc riêng: khách không thấy, NMG nhận khách sau cũng không thấy", () => {
  const { core, a, m } = setup();
  const k = core.incoming("z1", "K", "alo");
  core.note(m, k, "mời khách xuống nhà mẫu");
  assert.ok(core.open(a("n1"), k).some((x) => x.from === "nhac"));
  assert.ok(core.customerView("z1").every((x) => !/nhà mẫu/.test(x.text)));
  core.transfer(m, k, "n2");
  assert.ok(core.open(a("n2"), k).every((x) => x.from !== "nhac"));
  assert.doesNotMatch(core.row(a("n2"), k).last, /nhà mẫu/);
});

test("SĐT khách: NMG không thấy, manager thấy", () => {
  const { core, a, m } = setup();
  for (const [i, s] of ["0911222333", "0911 222 333", "+84 911.222.333", "0911-222-333"].entries()) {
    const k = core.incoming(`z${i}`, "K", `số em ${s} nhé, căn A02 giá 5 tỷ`);
    const v = a(core.db.customers.at(-1).owner);
    const text = JSON.stringify([core.open(v, k), core.row(v, k), core.fresh(v, k, 0)]);
    assert.doesNotMatch(text.replace(/"(n|at|due|wait)":\d+/g, ""), /222/, s);
    assert.match(text, /A02 giá 5 tỷ/);
    assert.equal(core.row(m, k).phone, "0911222333");
  }
});

test("lỡ 3 lần liên tiếp thì ngưng nhận khách tới khi manager mở", () => {
  const { core, t, a, m } = setup(1);
  for (let i = 0; i < 3; i++) { core.incoming(`z${i}`, "K", "alo"); t.now += 16 * MIN; core.tick(); }
  assert.equal(a("n1").locked, true);
  const k = core.incoming("z9", "K", "alo");
  assert.equal(core.row(m, k).need, true);
  core.unlock(m, "n1");
  core.incoming("z10", "K", "alo");
  assert.equal(core.list(a("n1")).length, 1);
});

test("điểm: đúng hạn 80, báo kết quả +20, tham quan +100, cọc +300; manager trả lời hộ không tính", () => {
  const { core, a, m, owner } = setup(2);
  const k = core.incoming("z1", "K", "alo");
  core.send(a("n1"), k, "dạ");
  core.mark(a("n1"), k, "report", "hẹn thứ 7");
  core.mark(a("n1"), k, "report", "lần 2 không cộng nữa");
  assert.equal(core.db.turns[0].points, 100);
  core.mark(m, k, "visit"); core.mark(m, k, "deposit");
  assert.throws(() => core.mark(m, k, "visit"), /Đã ghi/);
  assert.equal(core.db.turns[0].points, 500);
  const k2 = core.incoming("z2", "K", "alo");
  assert.equal(owner(k2), "n2");
  core.send(m, k2, "em phụ ạ");
  assert.equal(core.score("n2"), 100);
});

test("khách nhắn ban đêm: xếp hàng, 8 giờ sáng mới giao và tính 15 phút", () => {
  const { core, t, a, owner, m } = setup();
  t.now = Date.UTC(2026, 11, 26, 16); // 23:00 giờ VN
  const k = core.incoming("z1", "K", "alo");
  assert.equal(owner(k), null);
  assert.equal(core.row(m, k).queued, true);
  t.now = Date.UTC(2026, 11, 27, 1, 0, 30); core.tick();
  assert.equal(owner(k), "n1");
  assert.equal(core.row(a("n1"), k).due, t.now + 15 * MIN);
});

test("giao sát giờ nghỉ: hạn dời sang 8:15 sáng hôm sau", () => {
  const { core, t, a, owner } = setup();
  t.now = Date.UTC(2026, 11, 26, 13, 55); // 20:55 giờ VN
  const k = core.incoming("z1", "K", "alo");
  assert.equal(core.row(a("n1"), k).due, Date.UTC(2026, 11, 27, 1, 15));
  t.now = Date.UTC(2026, 11, 27, 1, 1); core.tick();
  assert.equal(owner(k), "n1");
});

test("nhóm ở trang danh sách: NMG chỉ thấy lời mình và manager, không thấy NMG khác; nhắn chung thì ai cũng thấy", () => {
  const { core, a, m } = setup(), [x, y] = [a("n1"), a("n2")], tin = (v) => core.chung(v).map((t) => t.text);
  core.nhanChung(x, "em đang gọi khách", "n2"); core.nhanChung(m, "gọi ngay nhé", "n1"); core.nhanChung(m, "mọi người ơi họp 5 giờ", "*");
  assert.deepEqual(tin(x), ["em đang gọi khách", "gọi ngay nhé", "mọi người ơi họp 5 giờ"]); assert.deepEqual(tin(y), ["mọi người ơi họp 5 giờ"]); assert.equal(tin(m).length, 3);
  assert.doesNotMatch(JSON.stringify(core.chung(x)), /"(to|by|den)"/);
  assert.equal(core.me(y).chungMoi, true); core.docChung(y); assert.equal(core.me(y).chungMoi, false); assert.equal(core.me(m).chungMoi, false);
  assert.throws(() => core.nhanChung(m, "alo"), /nhắn cho ai/); assert.throws(() => core.nhanChung({ id: "la" }, "x"));
});

test("trả lời một tin: câu trích theo quyền người xem, tin nội bộ không bao giờ lộ cho khách", () => {
  const { core, a, m, owner } = setup(2);
  const k = core.incoming("z", "Minh Anh", "gọi chị 0901234567 nhé"), v = a(owner(k)), kh = core.open(v, k)[0].n;
  const nb = core.note(m, k, "khách này khó tính").n;
  core.send(v, k, "Dạ vâng", undefined, undefined, undefined, kh);
  assert.deepEqual(core.open(v, k).at(-1).tl, { n: kh, ten: "Minh Anh", text: "gọi chị [SĐT lưu ở NHD] nhé" });
  assert.match(core.open(m, k).at(-1).tl.text, /0901234567/);
  assert.equal(core.customerView("z").at(-1).tl.ten, "Minh Anh");
  core.send(v, k, "trích nhầm", undefined, undefined, undefined, nb);
  assert.equal(core.open(v, k).at(-1).tl, undefined);
  assert.ok(!JSON.stringify(core.customerView("z")).includes("khó tính"));
  core.note(v, k, "Dạ", { tl: nb }); assert.equal(core.open(m, k).findLast((x) => x.from === "nhac").tl.text, "khách này khó tính");
  // nhóm ở trang danh sách: trích lời NMG này trong tin gửi NMG kia thì người kia không đọc được câu trích
  core.nhanChung(a("n1"), "chuyện riêng của n1"); const n = core.chung(m).at(-1).n;
  core.nhanChung(m, "xem nhé", "n2", n); assert.equal(core.chung(a("n2")).at(-1).tl, undefined); assert.equal(core.chung(m).at(-1).tl.n, n);
});

test("chuyển tiếp: chỉ tới khách mình được xem, che SĐT, tin nội bộ không tới khách", () => {
  const { core, a, m } = setup(2);
  const [k1, k2, k3] = ["x", "y", "z"].map((z) => core.incoming(z, `Khách ${z}`, "số chị 0901234567")), n1 = a("n1");
  for (const [k, to] of [[k1, "n1"], [k2, "n2"], [k3, "n1"]]) if (core.db.customers.find((c) => c.id === k).owner !== to) core.transfer(m, k, to);
  const goc = core.open(m, k1)[0].n, dem = () => Object.values(core.db.msgs).flat().length, truoc = dem();
  assert.throws(() => core.chuyenTin(n1, k1, goc, [{ id: k3 }, { id: k2 }]), Denied);
  assert.throws(() => core.chuyenTin(n1, k2, core.db.msgs[k2][0].n, [{ id: k1 }]), Denied);
  assert.throws(() => core.chuyenTin(n1, k1, goc, []), /nơi nhận/);
  assert.equal(dem(), truoc); // sai một nơi thì không gửi nơi nào
  core.chuyenTin(m, k1, goc, [{ id: k3 }, { id: k1, nhom: true }]);
  assert.equal(core.customerView("z").at(-1).text, "số chị [SĐT lưu ở NHD]  —Manager");
  assert.equal(core.open(n1, k1).at(-1).text, "Khách x: “số chị [SĐT lưu ở NHD]”");
  const nb = core.note(m, k1, "nội bộ").n;
  assert.throws(() => core.chuyenTin(m, k1, nb, [{ id: k3 }]), Denied);
  core.nhanChung(m, "riêng n2", "n2"); assert.throws(() => core.chuyenTin(n1, "", core.db.chung.at(-1).n, [{ id: k1, nhom: true }]), Denied);
  core.send(m, k1, "", undefined, { loai: "danhthiep", ai: "m" }); assert.throws(() => core.chuyenTin(n1, k1, core.db.msgs[k1].at(-1).n, [{ id: k3 }]), Denied);
});

test("hàng của khách có giờ khách nhắn lần cuối, tin của mình không làm mới giờ này", () => {
  let t = 1e12; const c = createCore({ now: () => t, rule: { hours: null } }); c.db.agents.push({ id: "n1", name: "Lan", role: "nmg" });
  const k = c.incoming("z", "Hoa", "alo"), a = c.agent("n1"); t += 4 * 864e5; c.send(a, k, "Dạ em chào chị"); assert.equal(c.row(a, k).khAt, 1e12); assert.equal(c.row(a, k).at, t);
});

test("tin chưa xem: tính riêng từng người, mở xem hoặc tự trả lời thì hết", () => {
  const { core, a, m, owner } = setup(2), k = core.incoming("z", "K", "một"), x = a(owner(k)), y = a(x.id === "n1" ? "n2" : "n1");
  const dau = core.row(x, k).tinMoi; assert.ok(dau); core.incoming("z", "K", "hai"); assert.equal(core.row(x, k).tinMoi, dau);
  core.daXem(x, k); assert.equal(core.row(x, k).tinMoi, undefined); assert.equal(core.row(m, k).tinMoi, dau);
  core.note(m, k, "nhắc riêng"); assert.equal(core.row(x, k).tinMoi, undefined); // tin nội bộ không tính
  core.incoming("z", "K", "ba"); const ba = core.row(x, k).tinMoi; assert.ok(ba > dau);
  core.send(x, k, "dạ"); assert.equal(core.row(x, k).tinMoi, undefined); assert.ok(core.row(m, k).tinMoi);
  assert.throws(() => core.daXem(y, k), Denied);
});

test("đã xem không phải là đã trả lời: xem rồi thì khách vẫn đang chờ", () => {
  const { core, a, owner } = setup(1), k = core.incoming("z", "K", "một"), x = a(owner(k)), cho = core.row(x, k).wait;
  core.daXem(x, k); const r = core.row(x, k); assert.equal(r.tinMoi, undefined); assert.ok(cho); assert.equal(r.wait, cho); assert.ok(r.due);
  core.send(x, k, "dạ"); assert.equal(core.row(x, k).wait, null);
});
