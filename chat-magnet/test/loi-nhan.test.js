import test from "node:test";
import assert from "node:assert/strict";
import { hieu } from "../public/app.js";
const nmg = ["Hương", "Tuấn", "Trần Hà", "Lê Hà"].map((name, i) => ({ id: `n${i + 1}`, name })), o = { boss: true, khach: "Minh Anh", nmg };
const v = (t, x) => hieu(t, { ...o, ...x }).viec;

test("đồng ý và không: chỉ nhận khi cả câu là vậy", () => {
  for (const t of ["OK", "ok em", "Gửi đi em", "Đồng ý", "được", "Gửi giúp anh nhé"]) assert.equal(v(t), "ok", t);
  for (const t of ["Không", "đừng gửi", "Khoan", "thôi em", "không gửi nhé", "đúng", "dừng"]) assert.equal(v(t), "khong", t);
  for (const t of ["ok?", "gửi chưa?", "không có hồ bơi em nhé, có sân vườn", "gửi khách bảng giá nhé", "ok nhưng thêm giá", "được giảm 5% nếu cọc sớm"]) assert.equal(v(t), "dan", t);
});
test("nhờ soạn, sửa, xem ảnh", () => {
  for (const t of ["Soạn câu trả lời", "soạn giúp em", "Soạn câu trả lời giúp", "Trả lời Minh Anh giúp chị", "viết câu khác"]) assert.equal(v(t), "soan", t);
  assert.equal(v("Viết lại câu đang gõ"), "vietlai");
  for (const t of ["Để tôi sửa", "sửa", "đưa vào ô nhập"]) assert.equal(v(t), "sua", t);
  for (const t of ["Xem ảnh, tệp, link", "cho em xem hình khách gửi", "mở file"]) assert.equal(v(t), "kho", t);
  assert.equal(v("Em làm được gì?".replace("?", "")), "giup");
  for (const t of ["nói thêm là cuối tuần có xe đón", "Trả lời là lô 12 còn", "Mời anh qua xem nhà mẫu", "xem nhà cuối tuần được ạ"]) assert.equal(v(t), "dan", t);
});
test("manager: chuyển khách, ghi nhận, mời", () => {
  assert.deepEqual(hieu("Chuyển khách cho Tuấn nhé", o).ai.map((a) => a.id), ["n2"]);
  assert.deepEqual(hieu("giao Minh Anh cho Tuấn", o).ai.map((a) => a.id), ["n2"]);
  assert.deepEqual(hieu("chuyển cho Hương", o).ai.map((a) => a.id), ["n1"]);
  assert.equal(hieu("chuyển khách cho Hà", o).ai.length, 2, "trùng tên thì hỏi lại");
  assert.equal(hieu("chuyển khách cho Lê Hà", o).ai.length, 1);
  assert.deepEqual(hieu("chuyển khách", o).ai, []);
  assert.deepEqual(hieu("Tuấn", { ...o, doi: "chuyen" }), { viec: "chuyen", ai: [nmg[1]] });
  assert.equal(v("Tuấn"), "dan");
  assert.equal(v("chuyển cho khách bảng giá"), "dan"); assert.equal(v("chuyển khoản cọc 50 triệu nhé"), "dan");
  for (const t of ["Khách đã cọc", "ghi đã cọc", "Minh Anh đã cọc rồi"]) assert.equal(v(t), "deposit", t);
  assert.equal(v("khách đã tham quan"), "visit"); assert.equal(v("lô này đã cọc"), "dan"); assert.equal(v("lô 12 đã cọc rồi"), "dan");
  assert.deepEqual(hieu("Mời Tuấn đăng nhập", o).ai, [nmg[1]]); assert.equal(v("mời Tuấn đăng nhập", { boss: false }), "dan");
});
