import { test } from "node:test";
import assert from "node:assert/strict";
import { createSoanAI, MODEL } from "../ai-draft.js";

const log = { log() {}, error() {} };
function gia(tra, stop_reason = "end_turn") {
  const goi = [];
  return { goi, beta: { messages: { create: async (p, o) => { goi.push([p, o]); if (tra instanceof Error) throw tra; return { stop_reason, content: [{ type: "thinking", thinking: "" }, { type: "text", text: typeof tra === "string" ? tra : JSON.stringify(tra) }], usage: {} }; } } } };
}
const soan = (client, taiLieu = "Lô 29: mặt sông, 250 m2") => createSoanAI({ client, taiLieu, logger: log });
const hoi = { ten: "Miss A", hoi: "Lô 29 ở đâu?" };

test("H·ai dùng chung Sonnet với bot, không lấy tài liệu nội bộ của NMG", async () => {
  const c = gia({ co_thong_tin: true, tin_nhan: "Dạ lô 29 mặt sông, 250 m2 ạ." });
  assert.equal(await soan(c)(hoi), "Dạ lô 29 mặt sông, 250 m2 ạ.");
  const [p] = c.goi[0];
  assert.equal(p.model, "claude-sonnet-5-6");
  assert.equal(MODEL, (await import("node:fs")).readFileSync(new URL("../../.env.example", import.meta.url), "utf8").match(/^CLAUDE_MODEL=(.+)$/m)[1]);
  assert.match(p.system[0].text, /250 m2/);
  assert.doesNotMatch(p.system[0].text, /hoa hồng/i);
});

test("không chắc thì trả null để hỏi NMG: thiếu thông tin, số lạ, bị từ chối, JSON hỏng, lỗi mạng", async () => {
  assert.equal(await soan(gia({ co_thong_tin: false, tin_nhan: "Chắc là 5 tỷ" }))(hoi), null);
  assert.equal(await soan(gia({ co_thong_tin: true, tin_nhan: "Lô 29 giá 5 tỷ ạ" }))(hoi), null);
  assert.equal(await soan(gia({ co_thong_tin: true, tin_nhan: "Dạ" }, "refusal"))(hoi), null);
  assert.equal(await soan(gia("{hỏng"))(hoi), null);
  assert.equal(await soan(gia(new Error("mất mạng")))(hoi), null);
});

test("NMG dặn con số thì con số đó được dùng và không được rơi mất", async () => {
  const d = { ...hoi, cu: "Dạ lô 29 mặt sông ạ.", dan: "nói với chị giá 7,5 tỷ" };
  assert.equal(await soan(gia({ co_thong_tin: true, tin_nhan: "Dạ lô 29 giá 7,5 tỷ ạ." }))(d), "Dạ lô 29 giá 7,5 tỷ ạ.");
  assert.equal(await soan(gia({ co_thong_tin: true, tin_nhan: "Dạ lô 29 mặt sông ạ." }))(d), null);
});
