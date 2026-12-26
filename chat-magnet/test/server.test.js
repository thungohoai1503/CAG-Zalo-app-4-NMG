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

test("trang nhẹ: tổng tải về dưới 10 KB, việc lạ và trang web lạ bị từ chối", async (t) => {
  const { base, login, post } = await up(t);
  let bytes;
  for (const p of ["/", "/app.js", "/app.css"]) { const r = await fetch(base + p); await r.arrayBuffer(); const again = await fetch(base + p, { headers: { "if-none-match": r.headers.get("etag") } }); assert.equal(again.status, 304); }
  const { gzipSync } = await import("node:zlib"); const { readFileSync } = await import("node:fs");
  bytes = ["index.html", "app.js", "app.css"].reduce((s, f) => s + gzipSync(readFileSync(new URL(`../public/${f}`, import.meta.url)), { level: 9 }).length, 0);
  assert.ok(bytes < 10240, `${bytes} byte`);
  const { cookie } = await login("m");
  assert.equal((await post("/lam", { viec: "constructor" }, cookie)).status, 400);
  assert.equal((await fetch(base + "/lam", { method: "POST", headers: { cookie, "content-type": "text/plain" }, body: "{}" })).status, 400);
});
