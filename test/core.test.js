// Kiểm tra luồng lõi với AI offline: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "../src/store.js";
import { createCore } from "../src/core.js";
import { createAI } from "../src/ai.js";
import { createChatLog } from "../src/chatlog.js";
import { createInvites, startInviteServer } from "../src/invite.js";
import { createQuiz } from "../src/quiz.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function setup(nowRef = { t: Date.now() }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aizalo-"));
  const store = new Store(path.join(dir, "db.json"));
  const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const chatlog = createChatLog({ dir: path.join(dir, "chatlog"), now: () => nowRef.t, logger: { error() {} } });
  const invites = createInvites({ file: path.join(dir, "invites.jsonl"), store, now: () => nowRef.t });
  // ngân hàng câu hỏi chưa có -> tắt bài kiểm tra (luồng đội trưởng duyệt cũ); test bài kiểm tra tự ghi file này
  const quiz = createQuiz({ file: path.join(dir, "quiz.json"), store, logger: { error() {} } });
  const core = createCore({ store, ai, adapters, chatlog, invites, quiz, publicUrl: "https://moi.test", adminCode: "secret", now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} } });
  const say = (userId, text, name) => core.handle({ channel: "t", userId, displayName: name || userId, text, reply: (t) => adapters.t.sendUser(userId, t) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  const sayG = (userId, text) => core.handle({ channel: "t", userId, text, isGroup: true, reply: (t) => adapters.t.sendUser(userId, t) });
  return { store, core, say, sayG, inbox, last, nowRef, chatlog, dir, invites };
}

test("đăng ký: admin -> đội trưởng -> CTV, đúng đội", async () => {
  const { store, say, last } = setup();
  await say("ad", "ADMIN secret", "Admin");
  await say("ad", "MOI");
  const invite = last("ad").match(/M\d{6}/)[0];
  await say("l1", `DT ${invite} Đội Sao Mai`, "Lan");
  const code = last("l1").match(/D\d+-\d{3}/)[0];
  assert.match(last("ad"), /Lan đã nhận đội/);

  await say("c1", `dk ${code} Trần Minh 0901234567`);
  assert.match(last("c1"), /chờ đội trưởng duyệt/);
  const no = last("l1").match(/DUYET (\d+)/)[1];
  await say("c1", "giá bao nhiêu");
  assert.match(last("c1"), /chờ đội trưởng duyệt/);

  await say("l1", `DUYET ${no}`);
  assert.match(last("c1"), /Chào mừng Trần Minh/);
  const ctv = store.member("t:c1");
  assert.equal(ctv.status, "active");
  assert.equal(ctv.teamId, store.teamOfLeader("t:l1").id);
  assert.equal(ctv.phone, "0901234567");
});

test("CTV chỉ đến đúng đội trưởng của mình; đội trưởng khác không trả lời được", async () => {
  const { core, say, inbox, last } = setup();
  core.seedDemo("t");
  await say("ctv3", "khách xin chiết khấu thêm 2% ngoài chính sách được không");
  assert.match(last("ctv3"), /chuyển câu hỏi cho đội trưởng Lê Văn Hùng/);
  assert.match(last("dt2"), /\[Q1\] CTV Hoàng Minh Đức/);
  assert.equal(inbox.dt1, undefined, "đội trưởng 1 không được nhận câu hỏi của đội 2");

  await say("dt1", "TL Q1 được");
  assert.match(last("dt1"), /không có quyền/);
  await say("dt2", "TL Q1 Không được em, chỉ áp dụng chính sách chung");
  assert.match(last("ctv3"), /Đội trưởng Lê Văn Hùng trả lời câu hỏi \[Q1\]/);
});

test("AI offline trả lời từ tài liệu, có ghi nguồn", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "hoa hồng CTV được chi mấy đợt");
  assert.match(last("ctv1"), /1,5%/);
  assert.match(last("ctv1"), /theo du-an-mau\.md/);
});

test("thông báo đội chỉ tới CTV của đội đó", async () => {
  const { core, say, inbox, last } = setup();
  core.seedDemo("t");
  await say("dt2", "TB Họp đội 8h sáng mai");
  assert.match(last("ctv2"), /Họp đội/);
  assert.match(last("ctv3"), /Họp đội/);
  assert.equal(inbox.ctv1, undefined);
  await say("dt2", "DS");
  assert.match(last("dt2"), /3 CTV/);
});

test("câu đội trưởng đã trả lời được AI dùng lại cho cả đội", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv2", "GAP block C có view công viên không");
  await say("dt2", "TL Q1 Block C có view công viên nội khu");
  await say("ctv3", "block C có view công viên không");
  assert.match(last("ctv3"), /view công viên nội khu/);
});

test("người lạ nhận hướng dẫn đăng ký; mã đội sai bị từ chối", async () => {
  const { say, last } = setup();
  await say("x", "xin chào");
  assert.match(last("x"), /DK <mã đội>/);
  await say("x", "DK D9-999 Ai Đó 0909000000");
  assert.match(last("x"), /Không tìm thấy mã đội/);
});

test("dữ liệu thử: 4 đội, CTV 1 ở đội 1, CTV 2 và 3 ở đội 2, có giỏ hàng", () => {
  const { store, core } = setup();
  core.seedDemo("t");
  assert.equal(store.db.teams.length, 4);
  assert.equal(store.member("t:ctv1").teamId, "T1");
  assert.equal(store.member("t:ctv2").teamId, "T2");
  assert.equal(store.member("t:ctv3").teamId, "T2");
  assert.equal(store.db.units.length, 36);
  assert.equal(store.unit("A03").status, "held");
  assert.equal(store.unit("B08").status, "deposited");
  assert.equal(store.unit("C11").status, "available", "booking đã huỷ thì căn trở lại giỏ");
  assert.equal(store.unit("A12").status, "locked");
});

test("giữ chỗ -> báo cọc -> xác nhận cọc -> chốt bán -> chi hoa hồng", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "GIO B");
  assert.match(last("ctv1"), /block B: còn \d+\/12/);
  await say("ctv1", "GIU A03 Khách X 0933000111");
  assert.match(last("ctv1"), /Căn A03 hiện đang giữ, không giữ được/);
  await say("ctv1", "GIU B02 Nguyễn Khách 0933000111");
  const bk = last("ctv1").match(/BK\d+/)[0];
  assert.match(last("dt1"), new RegExp(`giữ căn B02.*${bk}`));
  assert.equal(store.unit("B02").status, "held");

  await say("ctv2", `COC ${bk}`);
  assert.match(last("ctv2"), /Không tìm thấy booking/, "CTV khác đội không đụng được booking");
  await say("ctv1", `COC ${bk}`);
  assert.match(last("admin"), new RegExp(`XNCOC ${bk}`));
  await say("admin", `XNCOC ${bk}`);
  assert.match(last("ctv1"), /Đã xác nhận cọc/);
  assert.equal(store.unit("B02").status, "deposited");
  await say("ctv1", `HUY ${bk}`);
  assert.match(last("ctv1"), /chỉ phòng kinh doanh huỷ được/);
  await say("admin", `BAN ${bk}`);
  assert.match(last("ctv1"), /Hoa hồng 1.5% = [\d.]+ triệu/);
  await say("ctv1", "HH");
  assert.match(last("ctv1"), /Chờ chi: [1-9]/);
  await say("admin", `TRAHH ${bk}`);
  assert.match(last("ctv1"), /đã chi hoa hồng/);
});

test("mỗi khách tối đa giữ 2 căn; giữ chỗ tự hết hạn", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv4", "GIU B01 Khách Y 0944000222");
  await say("ctv4", "GIU B03 Khách Y 0944000222");
  await say("ctv4", "GIU B04 Khách Y 0944000222");
  assert.match(last("ctv4"), /tối đa 2 căn/);
  nowRef.t += 23 * 3600 * 1000;
  await core.expireHolds();
  assert.match(last("ctv4"), /hết hạn giữ lúc/);
  nowRef.t += 2 * 3600 * 1000;
  await core.expireHolds();
  assert.match(last("ctv4"), /đã hết hạn giữ chỗ/);
  assert.equal(store.unit("B01").status, "available");
  assert.equal(store.booking("BK1").status, "expired", "giữ chỗ mẫu 20 giờ cũng hết hạn");
  assert.equal(store.booking("BK4").status, "holding", "đã báo cọc, chờ xác nhận thì không tự huỷ");
});

test("câu tự nhiên trùng chữ đầu với lệnh vẫn được chuyển cho AI", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  // các câu này trước đây bị hiểu nhầm là lệnh TOI / CHO / CAN / COC / GIU / MOI
  await say("ctv1", "tôi muốn hỏi hoa hồng CTV được chi mấy đợt");
  assert.match(last("ctv1"), /1,5%/);
  await say("dt1", "cho anh hỏi hoa hồng CTV chi mấy đợt");
  assert.doesNotMatch(last("dt1"), /chờ duyệt/);
  await say("ctv1", "căn góc block B giá bao nhiêu");
  assert.doesNotMatch(last("ctv1"), /^Không có căn/);
  await say("ctv1", "cọc giữ chỗ bao nhiêu tiền");
  assert.doesNotMatch(last("ctv1"), /Không tìm thấy booking/);
  await say("admin", "mới có ai đăng ký không");
  assert.doesNotMatch(last("admin"), /Mã mời/);
  assert.equal(store.db.invites.length, 0);
});

test("trong nhóm Zalo: không chạy lệnh có dữ liệu riêng, GIO vẫn dùng được", async () => {
  const { core, sayG, last } = setup();
  core.seedDemo("t");
  await sayG("ctv1", "BK");
  assert.match(last("ctv1"), /nhắn riêng/);
  await sayG("dt1", "DS");
  assert.match(last("dt1"), /nhắn riêng/);
  await sayG("ctv1", "ADMIN secret");
  assert.match(last("ctv1"), /nhắn riêng/);
  await sayG("ctv1", "GIO");
  assert.match(last("ctv1"), /Giỏ hàng/);
});

test("đặt chỗ bằng câu tự nhiên: AI đề xuất, chỉ thực hiện khi trả lời CÓ", async () => {
  const { store, core, say, sayG, last } = setup();
  core.seedDemo("t");
  // câu hỏi cách làm: không đề xuất gì
  await say("ctv1", "tôi muốn giữ căn B04 cho khách thì làm sao");
  assert.doesNotMatch(last("ctv1"), /Em xác nhận lại/);

  await say("ctv1", "giữ căn B04 cho khách Nguyễn Văn Khách 0909 123 456");
  assert.match(last("ctv1"), /Em xác nhận lại:\nGiữ căn B04 .* cho khách Nguyễn Văn Khách – 0909123456/);
  assert.equal(store.unit("B04").status, "available", "chưa xác nhận thì chưa giữ");
  await say("ctv1", "Có");
  assert.match(last("ctv1"), /Đã giữ căn B04 cho khách Nguyễn Văn Khách\. Mã booking (BK\d+)/);
  const bk = last("ctv1").match(/BK\d+/)[0];
  assert.equal(store.unit("B04").status, "held");
  assert.match(last("dt1"), /giữ căn B04/, "đội trưởng vẫn nhận thông báo như khi gõ lệnh");

  // báo cọc bằng câu tự nhiên, từ chối thì không làm gì
  await say("ctv1", `khách chuyển cọc ${bk} rồi em`);
  assert.match(last("ctv1"), /Báo khách Nguyễn Văn Khách đã chuyển cọc/);
  await say("ctv1", "không");
  assert.match(last("ctv1"), /chưa thực hiện/);
  assert.equal(store.booking(bk).depositReported, false);

  // đề xuất bị bỏ khi nhắn chuyện khác; "ok" sau đó không chạy nhầm
  await say("ctv1", `huỷ ${bk} giúp em`);
  assert.match(last("ctv1"), /Huỷ BK\d+/);
  await say("ctv1", "hoa hồng CTV được chi mấy đợt");
  await say("ctv1", "ok");
  assert.equal(store.booking(bk).status, "holding");

  // căn không trống thì báo luôn, không hỏi xác nhận
  await say("ctv1", "giữ A03 cho khách Lê B 0911222333");
  assert.match(last("ctv1"), /Căn A03 hiện đang giữ/);
  // không đụng được booking của đội khác
  await say("ctv1", "huỷ BK2 giúp em");
  assert.match(last("ctv1"), /Không tìm thấy booking/);
  // trong nhóm: AI không đặt chỗ
  await sayG("ctv1", "giữ căn B06 cho khách Trần C 0911444555");
  assert.doesNotMatch(last("ctv1"), /Em xác nhận lại/);
  assert.equal(store.unit("B06").status, "available");
});

test("đề xuất quá 10 phút thì CÓ không còn hiệu lực", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv4", "giữ căn C05 cho khách Phạm D 0922333444");
  assert.match(last("ctv4"), /Em xác nhận lại/);
  nowRef.t += 11 * 60 * 1000;
  await say("ctv4", "có");
  assert.match(last("ctv4"), /quá 10 phút/);
  assert.equal(store.unit("C05").status, "available");
});

const sms = (bk, amount = "100,000,000") => `TK 1903xxxx So tien GD:+${amount} So du:350,000,000 ND: ${bk} Tran Van Tam chuyen coc`;

test("tin ngân hàng: CTV báo cọc trước, tiền về sau -> tự xác nhận cọc", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "GIU B02 Trần Văn Tâm 0933000111");
  assert.match(last("ctv1"), /nội dung chuyển khoản ghi: (BK\d+) Trần Văn Tâm/);
  const bk = last("ctv1").match(/BK\d+/)[0];
  await say("ctv1", `COC ${bk}`);
  assert.equal(store.booking(bk).status, "holding");
  const r = await core.bankMessage({ text: sms(bk), from: "Techcombank" });
  assert.equal(r.tx.status, "matched");
  assert.equal(store.booking(bk).status, "deposited");
  assert.equal(store.unit("B02").status, "deposited");
  assert.match(last("ctv1"), /Đã xác nhận cọc .*tiền đã về tài khoản công ty/);
  assert.match(last("dt1"), /Đã xác nhận cọc/);
  assert.match(last("admin"), /Tự xác nhận cọc/);
  // tin lặp lại (điện thoại gửi 2 lần) không làm gì thêm
  const r2 = await core.bankMessage({ text: sms(bk), from: "Techcombank" });
  assert.equal(r2.tx.status, "duplicate");
  assert.equal(store.db.bankTx.length, 1);
});

test("tin ngân hàng: tiền về trước thì chờ CTV báo cọc rồi mới xác nhận", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  // BK1: căn A03 của ctv1, đang giữ, chưa báo cọc
  const r = await core.bankMessage({ text: sms("BK1") });
  assert.equal(r.tx.status, "waiting");
  assert.equal(store.booking("BK1").status, "holding", "chưa có CTV báo thì chưa xác nhận");
  assert.match(last("ctv1"), /đã nhận 100 triệu ghi mã BK1.*COC BK1/s);
  // trong lúc chờ, giữ chỗ không tự hết hạn
  nowRef.t += 30 * 3600 * 1000;
  await core.expireHolds();
  assert.equal(store.booking("BK1").status, "holding");
  await say("ctv1", "COC BK1");
  assert.match(last("ctv1"), /xác nhận cọc luôn/);
  assert.equal(store.booking("BK1").status, "deposited");
});

test("tin ngân hàng: thiếu tiền, không có mã, booking đã huỷ -> không tự xác nhận, báo admin", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  // BK4 (C07) đã báo cọc, nhưng tiền về thiếu
  let r = await core.bankMessage({ text: sms("BK4", "50,000,000") });
  assert.equal(r.tx.status, "short");
  assert.equal(store.booking("BK4").status, "holding");
  assert.match(last("admin"), /thiếu so với cọc/);
  assert.match(last("ctv6"), /chưa đủ cọc/);
  r = await core.bankMessage({ text: "TK 0123 GD: +100,000,000VND ND: chuyen tien mua nha" });
  assert.equal(r.tx.status, "unmatched");
  assert.match(last("admin"), /không có mã booking/);
  r = await core.bankMessage({ text: sms("BK7") });
  assert.equal(r.tx.status, "late");
  assert.match(last("admin"), /hoàn tiền/);
  // tiền ra, tin không phải ngân hàng: bỏ qua
  assert.equal((await core.bankMessage({ text: "TK 0123 GD: -5,000,000VND ND: BK4" })).ok, false);
  assert.equal((await core.bankMessage({ text: sms("BK4"), from: "0909123456" }, { senders: ["Techcombank"] })).ok, false, "người gửi lạ (SMS giả) bị bỏ qua");
  assert.equal(store.booking("BK4").status, "holding");
  // admin vẫn xác nhận tay được như cũ
  await say("admin", "XNCOC BK4");
  assert.equal(store.booking("BK4").status, "deposited");
});

test("tin VPBank: tài khoản thì đọc được, thẻ tín dụng thì bỏ qua", async () => {
  const { store, core } = setup();
  core.seedDemo("t");
  // mẫu thật (thẻ tín dụng) do người dùng gửi
  const card = await core.bankMessage({ text: "The VPBank 5203...8553 tang +2,000,000VND ND:GD qua NHDT vao luc 15:13 04/11. Han muc con lai la 19,253,475VND." });
  assert.equal(card.ok, false);
  assert.match(card.reason, /thẻ tín dụng/);
  assert.equal(store.db.bankTx.length, 0);
  // cùng kiểu tin nhưng là tài khoản thanh toán, ghi mã BK4 (đã báo cọc trong dữ liệu mẫu)
  const r = await core.bankMessage({ text: "TK VPBank 1234...5678 tang +100,000,000VND ND:BK4 DO THI THU vao luc 15:13 04/11. So du 250,000,000VND." });
  assert.equal(r.tx.status, "matched");
  assert.equal(r.tx.content, "BK4 DO THI THU");
  assert.equal(store.booking("BK4").status, "deposited");
});

test("tin BIDV thật: không mã BK thì báo admin, có mã BK (kể cả dính chữ) thì tự xác nhận", async () => {
  const { store, core } = setup();
  core.seedDemo("t");
  // mẫu thật do người dùng gửi (đã che số tài khoản): chuyển nhanh liên ngân hàng, không ghi mã booking
  const real = "TK 310xxx2876 tai BIDV +150,000VND vao 20:39 17/11/2026. So du:5,296,594VND. ND: TKThe :086xxx0994, tai LPBank. Trang Huyen chuyen khoan nhanh qua Zalo -CTLNHID";
  const a = await core.bankMessage({ text: real });
  assert.equal(a.tx.amount, 150000);
  assert.equal(a.tx.bookingId, null);
  assert.equal(a.tx.status, "unmatched");
  // cùng dạng tin, khách ghi mã BK4 dính liền tên (BK4 đã báo cọc trong dữ liệu mẫu)
  const b = await core.bankMessage({ text: "TK 310xxx2876 tai BIDV +100,000,000VND vao 09:10 18/11/2026. So du:105,296,594VND. ND: TKThe :086xxx0994, tai LPBank. BK4DOTHITHU chuyen khoan -CTLNHID" });
  assert.equal(b.tx.bookingId, "BK4");
  assert.equal(b.tx.status, "matched");
  assert.equal(store.booking("BK4").status, "deposited");
});

test("thông báo app BIDV thật (nhiều dòng): đọc số tiền, nội dung, mã BK", async () => {
  const { store, core } = setup();
  core.seedDemo("t");
  // mẫu thật do người dùng gửi (đã che số tài khoản), MacroDroid gửi "[notification_title] [notification]"
  const text = `Thông báo BIDV Thời gian giao dịch: 15:44 23/11/2026
Tài khoản thanh toán: 310xxx2876
Số tiền GD: +10,000 VND
Số dư cuối: 3,806,389 VND
Nội dung giao dịch: TKThe :151xxx3077, tai MSCBVNVX. BK1 test-0200970422112 3154410202670GN243778
Mã giao dịch: 8681D4fs-8DpR4gin1`;
  const r = await core.bankMessage({ text, from: "BIDV" });
  assert.equal(r.tx.amount, 10000);
  assert.equal(r.tx.bookingId, "BK1");
  assert.equal(r.tx.content, "TKThe :151xxx3077, tai MSCBVNVX. BK1 test-0200970422112 3154410202670GN243778");
  // 10.000đ < tiền cọc -> không tự xác nhận
  assert.equal(r.tx.status, "short");
  assert.equal(store.booking("BK1").status, "holding");
  // chữ tiếng Việt dạng NFD (một số máy) vẫn đọc như nhau
  const again = await core.bankMessage({ text: text.normalize("NFD").replace("15:44", "15:45"), from: "BIDV" });
  assert.equal(again.tx.content, r.tx.content);
});

test("lịch sử chat: đội trưởng xem CTV trong đội (LS), không xem được đội khác", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1"); // đội 1
  const dung = store.member("t:ctv2"); // đội 2
  await say("ctv1", "Căn góc block B giá bao nhiêu vậy?");
  await say("ctv1", "GIO B");
  await say("ctv2", "Chính sách vay ngân hàng thế nào?");

  await say("dt1", `LS ${an.no}`);
  const ls = last("dt1");
  assert.match(ls, /Lịch sử Nguyễn Văn An/);
  assert.match(ls, /👤 Căn góc block B giá bao nhiêu vậy\?/);
  assert.match(ls, /👤 GIO B/);
  assert.match(ls, /🤖 /); // có cả câu trợ lý trả lời
  assert.doesNotMatch(ls, /vay ngân hàng/);

  await say("dt1", `LS ${dung.no}`);
  assert.match(last("dt1"), /Không tìm thấy CTV này trong đội/);
  await say("dt1", `LS ${store.member("t:dt2").no}`); // đội trưởng không xem đội trưởng khác
  assert.match(last("dt1"), /Không tìm thấy CTV này trong đội/);

  // admin xem được bất kỳ ai
  await say("admin", `LS ${dung.no}`);
  assert.match(last("admin"), /👤 Chính sách vay ngân hàng/);

  // CTV gõ LS thì không phải lệnh, chuyển cho AI như câu thường
  const before = store.db.history["t:ctv2"]?.length || 0;
  await say("ctv2", `LS ${an.no}`);
  assert.doesNotMatch(last("ctv2"), /Lịch sử/);
  assert.ok((store.db.history["t:ctv2"]?.length || 0) > before);
});

test("lịch sử chat: ghi cả thông báo hệ thống và luồng xác nhận CÓ", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("ctv1", "GAP khách hỏi có chiết khấu thêm không");
  const qid = last("dt1").match(/Q\d+/)[0];
  await say("dt1", `TL ${qid} Tối đa thêm 1% nếu khách cọc trong tuần`);
  await say("ctv1", "giữ căn B06 cho khách Trần Quốc Bảo 0938555777");
  assert.match(last("ctv1"), /trả lời CÓ/);
  await say("ctv1", "có");

  await say("dt1", `LS ${an.no}`);
  const ls = last("dt1");
  assert.match(ls, /👤 GAP khách hỏi có chiết khấu/);
  assert.match(ls, /🔔 💬 Đội trưởng Trần Thị Lan trả lời/);
  assert.match(ls, /🤖 Em xác nhận lại/);
  assert.match(ls, /👤 có/);
  assert.match(ls, /🤖 .*BK\d+/); // kết quả giữ chỗ sau khi trả lời CÓ
});

test("lịch sử chat: LSDOI tóm tắt hôm nay của đội, không lẫn đội khác và hôm qua", async () => {
  const day = 86400000;
  const nowRef = { t: Date.parse("2026-11-23T03:00:00Z") }; // 10:00 giờ VN
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv1", "hôm qua hỏi giá block A");
  nowRef.t += day;
  await say("dt1", "LSDOI");
  assert.match(last("dt1"), /Hôm nay chưa CTV nào/);

  await say("ctv1", "Căn A05 hướng gì?");
  await say("ctv4", "Phí quản lý bao nhiêu một tháng?");
  await say("ctv2", "câu của đội khác");
  await say("dt1", "LSDOI");
  const s = last("dt1");
  assert.match(s, /Hôm nay "Đội Quận 7": 2 CTV nhắn 2 tin/);
  assert.match(s, /Nguyễn Văn An: Căn A05 hướng gì\?/); // AI offline: liệt kê câu hỏi
  assert.match(s, /Võ Thị Bích: Phí quản lý/);
  assert.doesNotMatch(s, /đội khác|hôm qua/);
  assert.match(s, new RegExp(`#${store.member("t:ctv1").no} Nguyễn Văn An \\(1\\)`));

  // admin xem theo mã đội
  await say("admin", "LSDOI D2-222");
  assert.match(last("admin"), /Hôm nay "Đội Thủ Đức": 1 CTV nhắn 1 tin/);
});

test("lịch sử chat: tự xoá nhật ký quá hạn, CTV được báo khi đăng ký", async () => {
  const day = 86400000;
  const nowRef = { t: Date.parse("2026-11-23T03:00:00Z") };
  const { store, core, say, last, chatlog, dir } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv1", "tin cũ");
  nowRef.t += 91 * day;
  await say("ctv1", "tin mới");
  chatlog.prune();
  const files = fs.readdirSync(path.join(dir, "chatlog"));
  assert.equal(files.length, 1);
  await say("dt1", `LS ${store.member("t:ctv1").no}`);
  assert.doesNotMatch(last("dt1"), /tin cũ/);
  assert.match(last("dt1"), /tin mới/);

  await say("moi", "DK D1-111 Lê Văn Mới 0901999888");
  assert.match(last("moi"), /đội trưởng xem được/);
});

async function inviteServer(invites, store, opts = {}) {
  const server = startInviteServer({ invites, store, port: 0, logger: { log() {} }, ...opts });
  await new Promise((r) => server.once("listening", r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test("link mời: trang /moi ghi lượt quét theo máy, chỉ mở trang mời và ảnh QR", async () => {
  const { store, core, invites } = setup();
  core.seedDemo("t");
  const { server, base } = await inviteServer(invites, store, { botPhone: "0909 123 456" });
  try {
    const r1 = await fetch(`${base}/moi/d1-111`);
    assert.equal(r1.status, 200);
    const html = await r1.text();
    assert.match(html, /Đội Quận 7/);
    assert.match(html, /Đội trưởng <b>Trần Thị Lan<\/b>/);
    assert.match(html, /DK D1-111 QR\d{5}/);
    assert.match(html, /https:\/\/zalo\.me\/0909123456/);
    const cookie = r1.headers.get("set-cookie").split(";")[0];
    await fetch(`${base}/moi/D1-111`, { headers: { cookie } }); // cùng máy mở lại
    await fetch(`${base}/moi/0908000001`); // SĐT đội trưởng thay cho mã, máy khác
    const s = invites.stats("T1");
    assert.equal(s.opens, 3);
    assert.equal(s.devices, 2);

    const img = await fetch(`${base}/moi/D1-111/qr.gif`);
    assert.equal(img.headers.get("content-type"), "image/gif");
    assert.ok((await img.arrayBuffer()).byteLength > 100);
    assert.match(await (await fetch(`${base}/qr/D1-111`)).text(), /qr\.gif/);
    assert.equal(invites.stats("T1").opens, 3); // trang QR / ảnh không tính lượt

    assert.equal((await fetch(`${base}/moi/D9-999`)).status, 404);
    // cổng công khai không có API giả lập
    for (const p of ["/api/state", "/api/log", "/", "/index.html"]) assert.equal((await fetch(base + p)).status, 404, p);
    assert.equal((await fetch(`${base}/api/send`, { method: "POST" })).status, 404);
  } finally {
    server.close();
  }
});

test("link mời: DK kèm mã lượt quét -> biết CTV đến từ QR đội nào; TKQR thống kê", async () => {
  const { store, core, invites, say, last } = setup();
  core.seedDemo("t");
  const { server, base } = await inviteServer(invites, store);
  try {
    const html = await (await fetch(`${base}/moi/D1-111`)).text();
    const msg = html.match(/DK D1-111 QR\d{5}/)[0];
    await say("moi1", `${msg} Lê Văn Mới 0901999888`);
    assert.match(last("moi1"), /Đã gửi đăng ký vào "Đội Quận 7" \(đội trưởng Trần Thị Lan\)/);
    const m = store.member("t:moi1");
    assert.equal(m.name, "Lê Văn Mới"); // mã lượt quét không lẫn vào họ tên
    assert.equal(m.phone, "0901999888");
    assert.match(last("dt1"), /qua link mời \/ QR\): Lê Văn Mới – 0901999888/);

    // gõ mã trực tiếp (không qua QR), và đăng ký bằng SĐT đội trưởng
    await say("moi2", "DK D1-111 Trần Gõ Mã");
    assert.doesNotMatch(last("dt1"), /qua link mời/);
    await say("moi3", "DK 0908000001 Phạm Theo Sđt 0901777666");
    assert.equal(store.member("t:moi3").teamId, "T1");
    assert.match(last("moi3"), /Đội Quận 7/);
    // mã lượt quét giả / của đội khác thì không tính là qua QR
    await say("moi4", "DK D2-222 QR12345 Ngô Giả Mạo");
    assert.doesNotMatch(last("dt2"), /qua link mời/);

    await say("dt1", `DUYET ${m.no}`);
    await say("dt1", "TKQR");
    const t = last("dt1");
    assert.match(t, /Đội Quận 7 \(D1-111\): 1 lượt mở link \/ quét QR từ 1 máy, hôm nay 1/);
    assert.match(t, /Đăng ký qua QR: 1 \(đã vào đội 1, đang chờ 0, từ chối 0\)/);
    assert.match(t, new RegExp(`#${m.no} Lê Văn Mới`));
    assert.doesNotMatch(t, /Thủ Đức/); // đội trưởng chỉ thấy đội mình

    await say("admin", "TKQR");
    assert.match(last("admin"), /Đội Quận 7[\s\S]*Đội Thủ Đức[\s\S]*Đội Gò Vấp/);
  } finally {
    server.close();
  }
});

test("link mời: lệnh QR và MA trả link của đội", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  await say("dt1", "QR");
  assert.match(last("dt1"), /https:\/\/moi\.test\/moi\/D1-111/);
  assert.match(last("dt1"), /https:\/\/moi\.test\/qr\/D1-111/);
  await say("dt1", "MA");
  assert.match(last("dt1"), /link mời: https:\/\/moi\.test\/moi\/D1-111/);
  // CTV gõ QR thì không phải lệnh
  await say("ctv1", "QR");
  assert.doesNotMatch(last("ctv1"), /moi\.test/);
});

// 12 câu cơ bản: đáp án đúng luôn là chữ "Đúng", để test tìm ra chữ cái sau khi đáp án bị xáo
function writeQuizBank(dir, { basic = 12 } = {}) {
  const list = [];
  for (let i = 1; i <= basic; i++) list.push({ id: i, tier: "basic", question: `Câu hỏi số ${i}?`, options: ["Sai một", "Đúng", "Sai hai", "Sai ba"], correct: 1, active: true });
  list.push({ id: 99, tier: "advanced", question: "Câu cao cấp?", options: ["a", "b", "c", "d"], correct: 0, active: true });
  fs.writeFileSync(path.join(dir, "quiz.json"), JSON.stringify(list));
}
const letterOf = (text, option) => text.match(new RegExp(`^([ABCD])\\. ${option}$`, "m"))[1];
const wrongLetter = (text) => letterOf(text, "Sai một");

test("bài kiểm tra cơ bản: đăng ký xong làm 10 câu, đúng 9 là tự vào đội (giống web app)", async () => {
  const { store, core, say, last, inbox, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  await say("moi", "DK D1-111 Lê Văn Mới 0901999888");
  let msg = last("moi");
  assert.match(msg, /bài kiểm tra cơ bản 10 câu, đúng từ 9 câu là vào đội/);
  assert.match(msg, /Câu 1\/10: Câu hỏi số \d+\?/);
  assert.match(last("dt1"), /Đang làm bài kiểm tra cơ bản \(đúng 9\/10 là tự vào đội\)/);
  const m = store.member("t:moi");
  assert.equal(m.status, "pending");

  // đang làm bài: hỏi chuyện khác thì không vào AI, nhắc lại câu đang làm
  await say("moi", "căn B05 giá bao nhiêu?");
  assert.match(last("moi"), /đang làm bài kiểm tra[\s\S]*Câu 1\/10/);
  // đội trưởng chưa duyệt tay được khi CTV chưa qua bài
  await say("dt1", `DUYET ${m.no}`);
  assert.match(last("dt1"), /chưa vượt bài kiểm tra cơ bản/);
  assert.equal(m.status, "pending");
  // tạm dừng rồi làm tiếp
  await say("moi", "dừng");
  assert.match(last("moi"), /tạm dừng ở câu 1\/10/);
  await say("moi", "bài");
  assert.match(last("moi"), /Câu 1\/10/);

  // trả lời: 1 câu sai, 9 câu đúng (gõ thường, có dấu chấm cũng nhận)
  for (let i = 0; i < 10; i++) {
    msg = last("moi");
    const pick = i === 0 ? wrongLetter(msg) : letterOf(msg, "Đúng");
    await say("moi", i % 2 ? pick.toLowerCase() + "." : pick);
  }
  assert.match(last("moi"), /Chính xác 9\/10! Chào mừng Lê Văn Mới vào đội "Đội Quận 7", hạng Connector/);
  assert.equal(m.status, "active");
  assert.equal(m.level, "connector");
  assert.ok(m.basicPassedAt);
  assert.match(last("dt1"), /vượt bài kiểm tra cơ bản \(9\/10\), đã vào đội/);
  await say("moi", "TOI");
  assert.match(last("moi"), /CTV hạng Connector – đội "Đội Quận 7"/);
  // không lộ đáp án trong bất kỳ tin nào gửi CTV
  assert.ok((inbox.moi || []).every((t) => !/đáp án đúng/i.test(t)));
});

test("bài kiểm tra cơ bản: trượt thì làm lại đúng 10 câu đó, đội trưởng theo dõi qua CHO", async () => {
  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  await say("moi", "DK D1-111 Trần Thi Lại 0901999777");
  const m = store.member("t:moi");
  const first = store.db.quizAttempts.at(-1);
  await say("dt1", "CHO");
  assert.match(last("dt1"), /Trần Thi Lại 0901999777 – đang làm bài \(câu 1\/10\)/);
  await say("dt2", "CHO");
  assert.match(last("dt2"), /Trương Văn Khoa .* – chưa làm bài/); // CTV chờ có sẵn trong dữ liệu mẫu (đội 2)

  for (let i = 0; i < 10; i++) {
    const msg = last("moi");
    await say("moi", i < 2 ? wrongLetter(msg) : letterOf(msg, "Đúng"));
  }
  assert.match(last("moi"), /đúng 8\/10 câu, cần 9\/10[\s\S]*gõ BAI để làm lại/);
  assert.equal(m.status, "pending");
  assert.match(last("dt1"), /lần đầu được 8\/10, chưa đạt/);

  await say("moi", "làm lại");
  const second = store.db.quizAttempts.at(-1);
  assert.notEqual(second.id, first.id);
  assert.deepEqual(second.ids, first.ids); // cùng 10 câu
  await say("dt1", "CHO");
  assert.match(last("dt1"), /Trần Thi Lại 0901999777 – đã làm 1 lần, cao nhất 8\/10/);

  // đội trưởng từ chối thì hết làm bài, không dùng được AI
  await say("dt1", `TUCHOI ${m.no}`);
  assert.equal(m.status, "rejected");
  await say("moi", "A");
  assert.match(last("moi"), /DK <mã đội>/);
});

test("bài kiểm tra cơ bản: chưa đủ 10 câu thì quay về đội trưởng duyệt như cũ", async () => {
  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir, { basic: 9 });
  await say("moi", "DK D1-111 Phạm Cũ 0901999666");
  assert.match(last("moi"), /Vui lòng chờ đội trưởng duyệt/);
  assert.doesNotMatch(last("moi"), /Câu 1\/10/);
  assert.match(last("dt1"), /Trả lời: DUYET \d+ hoặc TUCHOI/);
  await say("dt1", `DUYET ${store.member("t:moi").no}`);
  assert.equal(store.member("t:moi").status, "active");
});

test("đội trưởng NHAN: gửi một tin cho CTV đội mình, AI vẫn trả lời như thường", async () => {
  const { store, core, say, last, inbox } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("dt1", `NHAN ${an.no} Chiều nay 3h họp đội nhé`);
  assert.match(last("ctv1"), /💬 Đội trưởng Trần Thị Lan: Chiều nay 3h họp đội nhé/);
  assert.match(last("dt1"), new RegExp(`Đã gửi cho Nguyễn Văn An[\\s\\S]*VAO ${an.no}`));
  await say("dt1", `NHAN ${store.member("t:ctv2").no} tin cho đội khác`);
  assert.match(last("dt1"), /Không tìm thấy CTV này trong đội/);
  // AI nhớ tin đội trưởng nhắn; CTV nhắn tiếp thì vẫn là AI xử lý, không chuyển cho đội trưởng
  assert.ok(store.db.history["t:ctv1"].some((h) => /Đội trưởng Trần Thị Lan nhắn\) Chiều nay 3h/.test(h.content)));
  const leaderCount = (inbox.dt1 || []).length;
  await say("ctv1", "GIO B");
  assert.match(last("ctv1"), /B\d\d/);
  assert.equal((inbox.dt1 || []).length, leaderCount);
});

test("đội trưởng VAO/RA: chuyển tin hai chiều, AI tạm dừng, lệnh dùng bằng dấu /", async () => {
  const { store, core, say, last, inbox } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("dt1", `VAO ${an.no}`);
  assert.match(last("dt1"), /Đã vào cuộc trò chuyện với Nguyễn Văn An/);
  assert.match(last("ctv1"), /Đội trưởng Trần Thị Lan đang trò chuyện trực tiếp/);

  const ctvInbox = (inbox.ctv1 || []).length;
  await say("ctv1", "Chị ơi khách muốn giảm thêm được không?");
  assert.match(last("dt1"), /💬 Nguyễn Văn An \(#\d+\): Chị ơi khách muốn giảm thêm được không\?/);
  assert.equal((inbox.ctv1 || []).length, ctvInbox); // AI không trả lời CTV
  await say("dt1", "Em báo khách tối đa 1% nhé");
  assert.match(last("ctv1"), /💬 Đội trưởng Trần Thị Lan: Em báo khách tối đa 1% nhé/);
  // CTV gõ "RA" chỉ là tin bình thường gửi đội trưởng
  await say("ctv1", "ra");
  assert.match(last("dt1"), /💬 Nguyễn Văn An \(#\d+\): ra/);
  // đội trưởng dùng lệnh trong phiên bằng dấu /
  await say("dt1", "/BKDOI");
  assert.match(last("dt1"), /BK\d+/);
  assert.doesNotMatch(last("ctv1"), /BKDOI/);
  // trong phiên, "VAO 4" không có dấu / là tin chat gửi CTV; "/VAO 4" mới là lệnh và bị chặn vì đang trong phiên
  await say("dt1", `/VAO ${store.member("t:ctv4").no}`);
  assert.match(last("dt1"), /Gõ RA trước/);

  await say("dt1", "RA");
  assert.match(last("dt1"), /Đã kết thúc trò chuyện với Nguyễn Văn An/);
  assert.match(last("ctv1"), /đã kết thúc cuộc trò chuyện trực tiếp\. Trợ lý AI tiếp tục/);
  // AI nhớ đội trưởng đã nói gì
  assert.ok(store.db.history["t:ctv1"].some((h) => h.role === "assistant" && /Đội trưởng Trần Thị Lan nói\) Em báo khách tối đa 1%/.test(h.content)));
  // sau RA: CTV nhắn thì AI trả lời lại, không chuyển cho đội trưởng nữa
  const leaderCount = (inbox.dt1 || []).length;
  await say("ctv1", "GIO A");
  assert.match(last("ctv1"), /A\d\d/);
  assert.equal((inbox.dt1 || []).length, leaderCount);
  await say("dt1", "RA");
  assert.match(last("dt1"), /không ở trong cuộc trò chuyện trực tiếp nào/);
});

test("VAO: không vào khi CTV đang xác nhận CÓ, admin vào được đội trưởng, tự kết thúc khi im lặng", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("ctv1", "giữ căn B06 cho khách Trần Quốc Bảo 0938555777");
  assert.match(last("ctv1"), /trả lời CÓ/);
  await say("dt1", `VAO ${an.no}`);
  assert.match(last("dt1"), /đang xác nhận một thao tác/);
  await say("ctv1", "không");

  await say("dt1", `VAO ${an.no}`);
  await say("dt2", `VAO ${an.no}`); // khác đội
  assert.match(last("dt2"), /Không tìm thấy CTV này trong đội/);
  // admin vào được đội trưởng đang không bận
  await say("admin", `VAO ${store.member("t:dt2").no}`);
  assert.match(last("admin"), /Đã vào cuộc trò chuyện với Lê Văn Hùng/);
  await say("dt2", "Dạ em nghe");
  assert.match(last("admin"), /💬 Lê Văn Hùng \(#\d+\): Dạ em nghe/);
  // admin không vào được CTV đang trong phiên với đội trưởng khác
  await say("admin", "RA");
  await say("admin", `VAO ${an.no}`);
  assert.match(last("admin"), /đang trò chuyện với Đội trưởng Trần Thị Lan/);

  nowRef.t += 31 * 60000;
  await core.expireRelays();
  assert.match(last("ctv1"), /tự kết thúc\. Trợ lý AI tiếp tục/);
  assert.match(last("dt1"), /tự kết thúc vì im lặng quá 30 phút/);
  await say("admin", `VAO ${an.no}`);
  assert.match(last("admin"), /Đã vào cuộc trò chuyện với Nguyễn Văn An/);
});

test("câu hỏi AI chuyển lên có gợi ý VAO; LS ghi lại cuộc trò chuyện trực tiếp", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("ctv1", "GAP khách cần gặp chị gấp");
  assert.match(last("dt1"), new RegExp(`Trò chuyện trực tiếp: VAO ${an.no}`));
  await say("dt1", `VAO ${an.no}`);
  await say("ctv1", "Khách đang ở dự án");
  await say("dt1", "Chị tới ngay");
  await say("dt1", "RA");
  await say("dt1", `LS ${an.no}`);
  const ls = last("dt1");
  assert.match(ls, /👤 Khách đang ở dự án/);
  assert.match(ls, /🔔 💬 Đội trưởng Trần Thị Lan: Chị tới ngay/);
});

test("LS / NHAN / VAO nhận cả tên (không dấu) hoặc SĐT, báo khi trùng tên", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1"); // Nguyễn Văn An, đội 1
  const bich = store.member("t:ctv4"); // Võ Thị Bích, đội 1
  await say("ctv1", "GIO B");
  await say("ctv4", "GIO A");

  await say("dt1", "LS bich"); // không dấu
  assert.match(last("dt1"), /Lịch sử Võ Thị Bích/);
  await say("dt1", `LS ${bich.phone.replace(/(\d{4})(\d{3})/, "$1 $2 ")}`); // SĐT có dấu cách
  assert.match(last("dt1"), /Lịch sử Võ Thị Bích/);
  await say("dt1", "LS Phạm Thu Dung"); // CTV đội khác
  assert.match(last("dt1"), /Không tìm thấy CTV này trong đội/);

  // thêm một "An" nữa vào đội 1 (đang chờ duyệt): LS An trùng tên -> liệt kê để chọn
  await say("an2", "DK D1-111 Trần Văn An 0901999555");
  await say("dt1", "LS An");
  assert.match(last("dt1"), /Có 2 người khớp "An"[\s\S]*Nguyễn Văn An[\s\S]*Trần Văn An[\s\S]*Gõ lại bằng số, ví dụ: LS \d+/);
  await say("dt1", "LS Nguyễn Văn An");
  assert.match(last("dt1"), /Lịch sử Nguyễn Văn An/);

  // NHAN / VAO chỉ với người đang hoạt động -> "An" chỉ còn Nguyễn Văn An
  await say("dt1", "NHAN An mai họp đội lúc 3h");
  assert.match(last("ctv1"), /💬 Đội trưởng Trần Thị Lan: mai họp đội lúc 3h/);
  assert.match(last("dt1"), new RegExp(`Đã gửi cho Nguyễn Văn An[\\s\\S]*VAO ${an.no}`));
  await say("dt1", "nhắn võ thị bích nhớ gửi ảnh khách");
  assert.match(last("ctv4"), /💬 Đội trưởng Trần Thị Lan: nhớ gửi ảnh khách/);
  await say("dt1", "VAO bích");
  assert.match(last("dt1"), /Đã vào cuộc trò chuyện với Võ Thị Bích/);
  await say("dt1", "RA");
});

test("câu thường có chữ 'vào', 'nhắn' của đội trưởng vẫn chuyển cho AI", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const before = (store.db.history["t:dt1"] || []).length;
  await say("dt1", "vào lúc nào thì hết hạn giữ chỗ?");
  assert.doesNotMatch(last("dt1"), /Không tìm thấy|Đã vào cuộc/);
  await say("dt1", "nhắn giúp anh giá căn B05");
  assert.doesNotMatch(last("dt1"), /Không tìm thấy|Đã gửi cho|Cú pháp: NHAN/);
  assert.equal((store.db.history["t:dt1"] || []).length, before + 4); // 2 lượt hỏi đáp với AI
  // gõ số thì vẫn là lệnh như cũ, kể cả khi không có người đó
  await say("dt1", "VAO 999");
  assert.match(last("dt1"), /Không tìm thấy CTV này trong đội/);
});

test("phiên VAO còn sau khi khởi động lại; quá hạn trong lúc tắt máy thì báo cả hai bên", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last, inbox } = setup(nowRef);
  core.seedDemo("t");
  const bich = store.member("t:ctv4");
  await say("dt1", `VAO ${bich.no}`);
  assert.equal(store.db.relays.length, 1);

  // "khởi động lại": tạo lõi mới từ cùng file dữ liệu
  const store2 = new Store(store.file);
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core2 = createCore({ store: store2, ai, adapters, now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} } });
  const say2 = (userId, text) => core2.handle({ channel: "t", userId, displayName: userId, text, reply: (x) => adapters.t.sendUser(userId, x) });
  await say2("ctv4", "dạ em nghe chị");
  assert.match(last("dt1"), /💬 Võ Thị Bích \(#\d+\): dạ em nghe chị/);
  await say2("dt1", "mai em qua văn phòng nhé");
  assert.match(last("ctv4"), /💬 Đội trưởng Trần Thị Lan: mai em qua văn phòng nhé/);

  // tắt máy quá 30 phút rồi bật lại
  nowRef.t += 45 * 60000;
  const core3 = createCore({ store: new Store(store.file), ai, adapters, now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} } });
  await core3.expireRelays();
  assert.match(last("ctv4"), /tự kết thúc\. Trợ lý AI tiếp tục/);
  assert.match(last("dt1"), /tự kết thúc vì im lặng quá 30 phút/);
  assert.equal(new Store(store.file).db.relays.length, 0);
});

// ---------- đồng bộ giỏ hàng từ web app (file SQLite giả, cùng cấu trúc web app) ----------
import { DatabaseSync } from "node:sqlite";
import { readWebapp } from "../src/webapp-sync.js";

function fakeWebapp(dir) {
  const file = path.join(dir, "webapp.db");
  const d = new DatabaseSync(file);
  d.exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, location TEXT, developer TEXT, description TEXT,
            commission_rate REAL, hold_hours INTEGER, default_deposit INTEGER, status TEXT, bank_name TEXT, bank_account TEXT, bank_holder TEXT);
          CREATE TABLE units (id INTEGER PRIMARY KEY, project_id INTEGER, code TEXT, block TEXT, kind TEXT, area REAL, direction TEXT, price INTEGER, status TEXT, note TEXT);
          INSERT INTO projects VALUES (1,'Khu An Phú','Thủ Đức','CĐT A','Đất nền',2.5,24,50000000,'open','VCB','0011223344','CTY A');
          INSERT INTO projects VALUES (2,'Riverside','Quận 7','CĐT B','',2,48,30000000,'open',NULL,NULL,NULL);
          INSERT INTO projects VALUES (3,'Dự án đã đóng','','','',2,24,1,'closed',NULL,NULL,NULL);
          INSERT INTO units (project_id,code,block,kind,area,direction,price,status) VALUES
            (1,'A-01','Khu A','Đất nền',80,'Nam',2510000000,'available'),
            (1,'A-02','Khu A','Đất nền',91,'Đông',2710000000,'held'),
            (1,'B-01','Khu B','Đất nền',100,'Tây',3000000000,'available'),
            (2,'T1-501','Tháp T1','Căn hộ 2PN',70,'Bắc',2300000000,'available'),
            (2,'T1-502','Tháp T1','Căn hộ 3PN',95,'Nam',3200000000,'sold'),
            (3,'X-01','Khu X','Đất nền',90,'Nam',1,'available');`);
  d.close();
  return file;
}

test("đồng bộ web app: chỉ đọc, nhiều dự án, mã căn A-01 / A01, căn web đã giữ thì không giữ được", async () => {
  const s = setup();
  const file = fakeWebapp(s.dir);
  const before = fs.readFileSync(file);
  const data = readWebapp(file);
  assert.deepEqual(data.projects.map((p) => p.id), ["W1", "W2"]); // dự án đóng bỏ qua
  assert.equal(data.units.length, 5);
  assert.ok(before.equals(fs.readFileSync(file)), "không được ghi vào DB web app");

  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, catalog: { read: () => readWebapp(file) }, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t"); // có web app -> giỏ hàng web app, booking mẫu đặt lên căn còn trống
  assert.ok(s.store.db.units.every((u) => u.projectId.startsWith("W")));

  await say("ctv1", "GIO");
  assert.match(last("ctv1"), /Giỏ hàng 2 dự án:[\s\S]*Khu An Phú: còn \d\/3[\s\S]*GIO A, GIO B[\s\S]*Riverside[\s\S]*GIO T1/);
  await say("ctv1", "GIO T1");
  assert.match(last("ctv1"), /Giỏ hàng Riverside – block T1/);
  await say("ctv1", "CAN a01");
  assert.match(last("ctv1"), /Căn A-01 – Khu A · Khu An Phú/);
  await say("ctv1", "GIU A02 Khách Y 0933000222");
  assert.match(last("ctv1"), /Căn A-02 hiện đang giữ, không giữ được/);
  await say("ctv1", "CAN T1-502");
  assert.match(last("ctv1"), /Trạng thái: đã bán/);
});

test("đồng bộ web app: giữ căn trên Zalo không bị ghi đè; web app giữ trùng thì báo admin + đội trưởng một lần", async () => {
  const s = setup();
  const file = fakeWebapp(s.dir);
  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, catalog: { read: () => readWebapp(file) }, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t");
  s.store.db.bookings = s.store.db.bookings.filter((b) => !["B-01", "T1-501"].includes(b.unitCode));
  for (const u of s.store.db.units) if (["B-01", "T1-501"].includes(u.code)) u.status = "available";

  await say("ctv1", "GIU B01 Lê Văn Khách 0933000333");
  assert.match(last("ctv1"), /Đã giữ căn B-01[\s\S]*tài khoản VCB 0011223344 – CTY A/);
  const bk = last("ctv1").match(/BK\d+/)[0];
  let r = await core.syncCatalog();
  assert.equal(s.store.unit("B-01").status, "held", "căn đang giữ trên Zalo không bị đồng bộ ghi đè");
  assert.equal(r.conflicts.length, 0);

  // web app cũng giữ B-01 (2 hệ thống chưa ghi chung) -> báo admin + đội trưởng
  const d = new DatabaseSync(file);
  d.exec("UPDATE units SET status='deposited' WHERE code='B-01'; DELETE FROM units WHERE code='A-01';");
  d.close();
  r = await core.syncCatalog();
  assert.equal(r.conflicts.length, 1);
  assert.match(last("admin"), new RegExp(`⚠️ Căn B-01: web app đang ghi "đã cọc", trong khi trên Zalo có ${bk}`));
  assert.match(last("dt1"), /⚠️ Căn B-01/);
  r = await core.syncCatalog();
  assert.equal(r.conflicts.length, 0, "không báo lặp");
  await say("admin", "DONGBO");
  assert.match(last("admin"), /Đã đồng bộ từ web app: 2 dự án, 4 căn/);
});

test("không bật đồng bộ: DONGBO báo cách bật, giỏ hàng mẫu như cũ", async () => {
  const { core, say, last, store } = setup();
  core.seedDemo("t");
  await say("admin", "DONGBO");
  assert.match(last("admin"), /Chưa bật đồng bộ web app/);
  assert.equal(store.unit("A03").status, "held");
});
