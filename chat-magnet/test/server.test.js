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

test("trang nhẹ: tổng tải về dưới 12 KB, việc lạ và trang web lạ bị từ chối", async (t) => {
  const { base, login, post } = await up(t);
  let bytes;
  for (const p of ["/", "/app.js", "/app.css"]) { const r = await fetch(base + p); await r.arrayBuffer(); const again = await fetch(base + p, { headers: { "if-none-match": r.headers.get("etag") } }); assert.equal(again.status, 304); }
  const { gzipSync } = await import("node:zlib"); const { readFileSync } = await import("node:fs");
  bytes = ["index.html", "app.js", "app.css"].reduce((s, f) => s + gzipSync(readFileSync(new URL(`../public/${f}`, import.meta.url)), { level: 9 }).length, 0);
  assert.ok(bytes < 12288, `${bytes} byte`);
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
