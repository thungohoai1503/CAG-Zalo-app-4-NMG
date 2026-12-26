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
test("trang danh sách: hỏi về cả danh sách, nhờ việc theo tên khách", async () => {
  const { hieuDs } = await import("../public/app.js"), khach = ["Minh Anh", "Anh Nam", "Chú Bình"].map((name, i) => ({ id: `k${i + 1}`, name })), d = (t, x) => hieuDs(t, { boss: true, nmg, khach, ...x });
  for (const [t, loc] of [["Ai đang chờ trả lời?", "wait"], ["khách nào quá 2 giờ", "late"], ["Khách nào chưa giao?", "need"], ["khách nào đã cọc?", "deposit"], ["Ai đã tham quan rồi", "visit"], ["Tuấn đang giữ mấy khách?", "nmg"]]) assert.equal(d(t).loc, loc, t);
  for (const t of ["Tình hình hôm nay", "Có bao nhiêu khách?", "danh mục"]) assert.equal(d(t).viec, "tomtat", t);
  assert.equal(d("điểm của Tuấn").n, "n2"); assert.equal(d("Điểm của tôi", { boss: false }).viec, "diem");
  assert.deepEqual([d("Mở Minh Anh").viec, d("Mở Minh Anh").kh], ["mo", "k1"]); assert.equal(d("Soạn cho Anh Nam").kh, "k2");
  const c = d("giao Chú Bình cho Tuấn"); assert.deepEqual([c.viec, c.kh, c.ai[0].id], ["chuyen", "k3", "n2"]);
  assert.equal(d("Minh Anh đã cọc").viec, "deposit"); assert.equal(d("khách đã cọc").viec, "thieu"); assert.equal(d("Minh Anh thế nào rồi").viec, "mot");
  assert.equal(d("Tuấn", { doi: "chuyen" }).viec, "chuyen"); assert.equal(d("thời tiết đẹp quá").viec, "chua");
  assert.equal(d("mở Minh Anh", { khach: [...khach, { id: "k9", name: "Minh Anh" }] }).viec, "trung");
});
test("nhắn riêng NMG và báo kết quả: giữ nguyên văn, không lẫn với lời gửi khách", async () => {
  const n = (t, x) => { const y = hieu(t, { ...o, ...x }); return [y.viec, y.ai?.[0]?.id, y.text]; };
  assert.deepEqual(n("Nhắc Hương hỏi ngân sách nhé"), ["nhan", "n1", "Hỏi ngân sách nhé"]);
  assert.deepEqual(n("nhắn riêng Hương: Gọi khách trước 5 giờ"), ["nhan", "n1", "Gọi khách trước 5 giờ"]);
  assert.deepEqual(n("Nhắn em Hương là khách thích lô góc"), ["nhan", "n1", "Khách thích lô góc"]);
  assert.deepEqual(n("Nhắc Lê Hà gửi bảng giá"), ["nhan", "n4", "Gửi bảng giá"]);
  assert.deepEqual(n("nhắn riêng: gọi sớm nhé"), ["nhan", undefined, "Gọi sớm nhé"]);
  assert.deepEqual(n("Nhắc Hương"), ["nhan", "n1", ""]);
  for (const t of ["Nhắn khách là mai em gọi", "nhắc Minh Anh mang giấy tờ", "nói thêm là có xe đón", "báo giá sau ạ", "Nhắc lại giờ hẹn 9 giờ"]) assert.equal(v(t), "dan", t);
  const h = { boss: false, nmg: [] };
  assert.deepEqual(n("Báo kết quả: chị cần 3 phòng ngủ", h), ["report", undefined, "Chị cần 3 phòng ngủ"]);
  assert.equal(v("báo kết quả", h), "report");
  for (const t of ["báo khách mai em gọi", "Nhắc Hương hỏi ngân sách", "kết quả thẩm định có rồi ạ"]) assert.equal(v(t, h), "dan", t);
  const { hieuDs } = await import("../public/app.js"), khach = [{ id: "k1", name: "Minh Anh" }], d = hieuDs("Nhắc Hương về Minh Anh: gọi lại nhé", { boss: true, nmg, khach });
  assert.deepEqual([d.viec, d.kh, d.text], ["nhan", "k1", "Gọi lại nhé"]);
  assert.equal(hieuDs("Nhắc Hương gọi lại nhé", { boss: true, nmg, khach }).viec, "thieu");
});

test("trong nhóm: phân biệt nói với H·ai và đồng nghiệp nói với nhau", async () => {
  const { noiVoiHai } = await import("../public/app.js"), g = (t, sau) => noiVoiHai(t, { khach: "Minh Anh", ten: ["Hương", "Dung"], sau });
  for (const t of ["H·ai thêm giá giúp", "Trả lời là lô 12 còn", "nói thêm có xe đón", "nhắn khách mai em gọi", "báo Minh Anh giá sau", "Thêm giá em báo sau ạ"]) assert.equal(g(t), true, t);
  for (const t of ["Hỏi chị ấy ngân sách chưa", "Hương ơi gọi khách nhé", "Khách này khó tính lắm", "hai vợ chồng khách thích lô góc", "nhắn chị Dung rồi ạ"]) assert.equal(g(t), false, t);
  assert.equal(g("cuối tuần có xe đón ạ", true), true, "ngay sau câu nháp thì là sửa nháp");
  for (const t of ["chị Dung ơi giá này đúng không", "Hương gọi khách nhé", "Giá này đúng chưa?"]) assert.equal(g(t, true), false, t);
});

test("trang danh sách: manager gọi tên ai thì nhắn người đó", async () => {
  const { goiTen } = await import("../public/app.js"), g = (t) => { const x = goiTen(t, nmg); return x && (x.all ? "*" : x.ai.map((a) => a.id).join()); };
  for (const [t, id] of [["Hương ơi gọi Anh Khánh ngay nhé", "n1"], ["Nhắc em Tuấn gọi khách", "n2"], ["Mọi người ơi họp nhé", "*"], ["Hà ơi", "n3,n4"], ["Lê Hà ơi", "n4"], ["Khách này gấp", null], ["Hươngg ơi", null]]) assert.equal(g(t), id, t);
});

test("manager khóa máy", () => {
  for (const t of ["Khóa máy của Hương", "khoá máy Hương nhé", "Khóa điện thoại của chị Hương"]) { const y = hieu(t, o); assert.equal(y.viec, "khoa", t); assert.deepEqual(y.ai.map((a) => a.name), ["Hương"], t); }
  assert.equal(v("Khóa máy của Hương", { boss: false }), "dan");
});
