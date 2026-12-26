import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../server.js";

const agents = () => [{ id: "n1", name: "Lan", role: "nmg" }, { id: "n2", name: "Tuấn", role: "nmg" }, { id: "m", name: "QL", role: "manager" }];
async function up(t) {
  const s = await start({ port: 0, agents: agents(), rule: { hours: null } });
  t.after(() => s.close());
  const base = `http://127.0.0.1:${s.port}`;
  const login = async (id) => { const link = s.loginLink(id); const r = await fetch(base + link, { redirect: "manual" }); return { link, cookie: r.headers.get("set-cookie").split(";")[0] }; };
  const post = (p, d, cookie = "") => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(d) });
  // đọc luồng sự kiện cho tới khi điều kiện đúng
  async function listen(cookie) {
    const ac = new AbortController(); t.after(() => ac.abort());
    const got = [], r = await fetch(base + "/su-kien", { headers: { cookie }, signal: ac.signal });
    (async () => { let b = ""; try { for await (const x of r.body.pipeThrough(new TextDecoderStream())) { b += x; const p = b.split("\n\n"); b = p.pop(); for (const l of p) if (l.startsWith("data: ")) got.push(JSON.parse(l.slice(6))); } } catch {} })();
    return { got, until: async (f) => { for (let i = 0; i < 100; i++) { const e = got.find(f); if (e) return e; await new Promise((k) => setTimeout(k, 10)); } assert.fail("không nhận được sự kiện"); } };
  }
  return { s, base, login, post, listen };
}

test("không đăng nhập thì không đọc được gì; link chỉ dùng một lần", async (t) => {
  const { base, login, post } = await up(t);
  assert.equal((await fetch(base + "/su-kien")).status, 401);
  assert.equal((await post("/mo", { id: "K1" })).status, 401);
  const { link } = await login("n1");
  assert.equal((await fetch(base + link, { redirect: "manual" })).status, 403);
});

test("qua mạng: NMG khác bị từ chối, và không nhận sự kiện của khách không phải của mình", async (t) => {
  const { login, post, listen } = await up(t);
  const [lan, tuan, ql] = [await login("n1"), await login("n2"), await login("m")];
  const [eLan, eTuan, eQl] = [await listen(lan.cookie), await listen(tuan.cookie), await listen(ql.cookie)];
  await post("/gia/nhan", { zid: "z1", name: "Minh Anh", text: "bí mật ABC" });
  await eLan.until((e) => e.row?.id === "K1" && e.msgs.length === 1);
  assert.equal((await post("/mo", { id: "K1" }, tuan.cookie)).status, 403);
  assert.equal((await post("/lam", { viec: "send", id: "K1", text: "x" }, tuan.cookie)).status, 403);
  assert.equal((await post("/lam", { viec: "transfer", id: "K1", to: "n2" }, tuan.cookie)).status, 403);
  await eQl.until((e) => e.row?.id === "K1");
  assert.doesNotMatch(JSON.stringify(eTuan.got), /ABC|Minh Anh|K1/);
  // chuyển: Lan nhận lệnh gỡ ngay, Tuấn nhận đủ đoạn cũ
  await post("/lam", { viec: "transfer", id: "K1", to: "n2" }, ql.cookie);
  await eLan.until((e) => e.id === "K1" && e.row === null && e.msgs.length === 0);
  await eTuan.until((e) => e.row?.id === "K1" && e.msgs[0].text === "bí mật ABC");
  assert.equal((await post("/mo", { id: "K1" }, lan.cookie)).status, 403);
});

test("vị trí và danh thiếp: gửi được cho khách mình giữ; NMG chỉ gửi danh thiếp của mình, số lấy từ danh sách nhân sự", async (t) => {
  const { s, login, post } = await up(t);
  const [lan, ql] = [await login("n1"), await login("m")];
  s.core.agent("n1").phone = "0900 000 001"; s.core.incoming("z1", "Hoa", "alo");
  const gui = async (cookie, kem) => (await post("/lam", { viec: "send", id: "K1", text: "", kem }, cookie)).status;
  assert.equal(await gui(lan.cookie, { loai: "vitri", ten: "Nhà mẫu", lat: 10.7, lng: 106.7 }), 200);
  assert.notEqual(await gui(lan.cookie, { loai: "vitri", ten: "Nhà mẫu", lat: "x", lng: 106.7 }), 200);
  assert.equal(await gui(lan.cookie, { loai: "danhthiep", ai: "n1", ten: "Giả", sdt: "0999" }), 200);
  assert.notEqual(await gui(lan.cookie, { loai: "danhthiep", ai: "n2" }), 200);
  assert.equal(await gui(ql.cookie, { loai: "danhthiep", ai: "n2" }), 200);
  const kem = s.core.customerView("z1").map((m) => m.kem).filter(Boolean);
  assert.deepEqual(kem.map((k) => k.loai), ["vitri", "danhthiep", "danhthiep"]);
  assert.equal(kem[1].sdt, "0900 000 001"); assert.notEqual(kem[1].ten, "Giả"); assert.equal(kem[2].sdt, "");
});

test("trang nhẹ: tổng tải về dưới 36 KB, việc lạ và trang web lạ bị từ chối", async (t) => {
  const { base, login, post } = await up(t);
  let bytes;
  for (const p of ["/", "/app.js", "/app.css"]) { const r = await fetch(base + p); await r.arrayBuffer(); const again = await fetch(base + p, { headers: { "if-none-match": r.headers.get("etag") } }); assert.equal(again.status, 304); }
  const { gzipSync } = await import("node:zlib"); const { readFileSync } = await import("node:fs");
  bytes = ["index.html", "app.js", "app.css"].reduce((s, f) => s + gzipSync(readFileSync(new URL(`../public/${f}`, import.meta.url)), { level: 9 }).length, 0);
  assert.ok(bytes < 36864, `${bytes} byte`);
  const { cookie } = await login("m");
  assert.equal((await post("/lam", { viec: "constructor" }, cookie)).status, 400);
  assert.equal((await fetch(base + "/lam", { method: "POST", headers: { cookie, "content-type": "text/plain" }, body: "{}" })).status, 400);
});

test("chạy thật: tắt Zalo giả, cookie chỉ qua HTTPS, manager tạo link, tắt máy không mất dữ liệu, có sao lưu", async (t) => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-")), file = path.join(dir, "d", "chat.json");
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const opt = { port: 0, file, publicUrl: "https://chat.example.com", rule: { hours: null } };
  let s = await start({ ...opt, agents: agents() });
  const B = `http://127.0.0.1:${s.port}`;
  assert.equal((await fetch(B + "/gia-zalo")).status, 404);
  assert.equal((await fetch(B + "/gia/nhan", { method: "POST", headers: { "content-type": "application/json" }, body: '{"zid":"z","text":"x"}' })).status, 404);
  assert.equal((await fetch(B + "/gia/su-kien?zid=z")).status, 404);
  const vao = async (link) => (await fetch(B + new URL(link).pathname, { redirect: "manual" })).headers.get("set-cookie");
  const lam = (cookie, d) => fetch(B + "/lam", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(d) });
  const ql = await vao(s.loginLink("m"));
  assert.match(ql, /^__Host-mg=.*HttpOnly; Secure; SameSite=Lax; Path=\//);
  const { link } = await (await lam(ql.split(";")[0], { viec: "link", agent: "n1" })).json();
  assert.match(link, /^https:\/\/chat\.example\.com\/vao\//);
  const lan = (await vao(link)).split(";")[0];
  assert.equal((await lam(lan, { viec: "link", agent: "n2" })).status, 403);
  s.core.incoming("z1", "Hoa", "alo");
  assert.equal((await lam(ql.split(";")[0], { viec: "soan", id: "K1" })).status, 400, "chạy thật không bao giờ dùng câu mẫu bịa");
  s.close(); // tắt ngay, chưa tới lượt ghi định kỳ
  assert.equal(JSON.parse(fs.readFileSync(file)).customers.length, 1);
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  assert.equal(fs.readdirSync(path.join(dir, "d", "sao-luu-chat")).length, 1);
  // bỏ Lan khỏi danh sách: mất quyền, khách báo manager
  s = await start({ ...opt, agents: agents().slice(1) });
  t.after(() => s.close());
  assert.equal((await fetch(`http://127.0.0.1:${s.port}/su-kien`, { headers: { cookie: lan } })).status, 401);
  assert.equal(s.core.row(s.core.agent("m"), "K1").need, true);
  await assert.rejects(start({ ...opt, publicUrl: "http://chat.example.com", agents: agents() }), /https/);
});

test("ảnh và tệp: chỉ người đang giữ khách tải được; sai loại, sai khách, link lạ đều bị từ chối", async (t) => {
  const { s, base, login, post } = await up(t);
  const [lan, tuan, ql] = [await login("n1"), await login("n2"), await login("m")];
  s.core.incoming("z1", "Hoa", "alo"); s.core.incoming("z2", "Mai", "alo"); // K1 của Lan, K2 của Tuấn
  const jpg = Buffer.from("ffd8ffe000104a464946", "hex"), tai = (id, cookie, type = "image/jpeg", body = jpg) => fetch(`${base}/tep?id=${id}`, { method: "POST", headers: { "content-type": type, cookie }, body });
  const lay = async (src, cookie) => (await fetch(base + src, { headers: { cookie } })).status, gui = async (id, src, cookie) => (await post("/lam", { viec: "send", id, kem: { loai: "anh", ds: [{ src, w: 4, h: 3 }] } }, cookie)).status;
  assert.equal((await tai("K1", tuan.cookie)).status, 403);
  assert.equal((await tai("K1", lan.cookie, "text/html")).status, 400);
  assert.equal((await tai("K1", lan.cookie, "image/png")).status, 400, "đuôi png nhưng ruột không phải png");
  const { src } = await (await tai("K1", lan.cookie)).json();
  assert.deepEqual([await lay(src, lan.cookie), await lay(src, ql.cookie), await lay(src, tuan.cookie), await lay(src, ""), await lay("/tep/../server.js", lan.cookie), await lay("/tep/constructor", lan.cookie)], [200, 200, 403, 401, 404, 403]);
  assert.equal(await gui("K2", src, tuan.cookie), 400, "không gửi được tệp của khách khác");
  assert.equal(await gui("K1", "https://la.example/a.jpg", lan.cookie), 400);
  assert.equal(await gui("K1", src, lan.cookie), 200);
  assert.equal(s.core.customerView("z1").at(-1).text, "—Lan", "ảnh cũng có chữ ký");
  await post("/lam", { viec: "transfer", id: "K1", to: "n2" }, ql.cookie);
  assert.deepEqual([await lay(src, lan.cookie), await lay(src, tuan.cookie)], [403, 200], "chuyển khách thì quyền xem ảnh đi theo");
});

test("ảnh đại diện của khách: chỉ nhận nguồn an toàn, đi theo dòng khách", async () => {
  const { createCore } = await import("../core.js");
  const c = createCore({ rule: { hours: null } }); c.db.agents.push({ id: "n1", name: "Hương", role: "nmg" });
  const id = c.incoming("z", "Minh Anh", "Chào em"), v = c.agent("n1");
  c.datHinh("z", "javascript:alert(1)"); c.datHinh("z", "https://la.example/x.png"); assert.equal(c.row(v, id).hinh, null);
  c.datHinh("z", "data:image/png;base64,AAAA"); assert.equal(c.row(v, id).hinh, "data:image/png;base64,AAAA");
});

test("chuyển tiếp ảnh sang khách khác: NMG giữ khách đó tải được, người ngoài thì không", async (t) => {
  const { s, base, login, post } = await up(t), c = s.core, m = c.agent("m");
  const [k1, k2] = ["x", "y"].map((z) => c.incoming(z, z, "chào")); for (const [k, to] of [[k1, "n1"], [k2, "n2"]]) if (c.db.customers.find((x) => x.id === k).owner !== to) c.transfer(m, k, to);
  const ql = await login("m"), lan = await login("n1"), tuan = await login("n2"), lay = async (src, ck) => (await fetch(base + src, { headers: { cookie: ck } })).status;
  const { src } = await (await fetch(`${base}/tep?id=${k1}`, { method: "POST", headers: { "content-type": "image/jpeg", cookie: ql.cookie }, body: Buffer.from("ffd8ffe000104a464946", "hex") })).json();
  await post("/lam", { viec: "send", id: k1, text: "", kem: { loai: "anh", ds: [{ src, w: 4, h: 3 }] } }, ql.cookie);
  const n = c.open(m, k1).at(-1).n; assert.equal(await lay(src, tuan.cookie), 403);
  assert.equal((await post("/lam", { viec: "chuyen", id: k1, n, toi: [{ id: k2 }] }, lan.cookie)).status, 403);
  assert.equal((await post("/lam", { viec: "chuyen", id: k1, n, toi: [{ id: k2 }] }, ql.cookie)).status, 200);
  assert.equal(c.open(c.agent("n2"), k2).at(-1).kem.ds[0].src, src); assert.equal(await lay(src, tuan.cookie), 200); assert.equal(await lay(src, ""), 401);
  await post("/lam", { viec: "send", id: k2, text: "dạ", tl: n + 1 }, tuan.cookie); assert.ok(c.open(m, k2).at(-1).tl);
});

test("tìm tin: tải cả đoạn chat, chỉ cho người được xem khách; NMG vẫn không thấy SĐT", async (t) => {
  const { s, login, post } = await up(t), c = s.core, m = c.agent("m"), k = c.incoming("x", "Khách", "gọi 0901234567"); if (c.db.customers[0].owner !== "n1") c.transfer(m, k, "n1");
  for (let i = 0; i < 70; i++) c.incoming("x", "Khách", `câu ${i}`);
  const lan = await login("n1"), tuan = await login("n2"), l = await (await post("/lam", { viec: "het", id: k }, lan.cookie)).json();
  assert.equal(l.length, 71); assert.equal(l[0].text, "gọi [SĐT lưu ở NHD]"); assert.equal(c.open(m, k).length, 50);
  assert.equal((await post("/lam", { viec: "het", id: k }, tuan.cookie)).status, 403);
});
