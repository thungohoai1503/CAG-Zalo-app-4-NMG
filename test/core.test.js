// Kiểm tra luồng lõi với AI offline: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "../src/store.js";
import { createCore, PRAISE, nextPraise, splitLong, accentCommands, splitMessage } from "../src/core.js";
import { createAI, sameFacts, contextHeader } from "../src/ai.js";
import { createChatLog } from "../src/chatlog.js";
import { createInvites, startInviteServer } from "../src/invite.js";
import { createQuiz } from "../src/quiz.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function setup(nowRef = { t: Date.now() }, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aizalo-"));
  const store = new Store(path.join(dir, "db.json"));
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const chatlog = createChatLog({ dir: path.join(dir, "chatlog"), now: () => nowRef.t, logger: { error() {} } });
  const invites = createInvites({ file: path.join(dir, "invites.jsonl"), store, now: () => nowRef.t });
  // ngân hàng câu hỏi chưa có -> tắt bài kiểm tra (luồng người hỗ trợ duyệt cũ); test bài kiểm tra tự ghi file này
  const quiz = createQuiz({ file: path.join(dir, "quiz.json"), store, logger: { error() {} } });
  const core = createCore({ store, ai, adapters, chatlog, invites, quiz, publicUrl: "https://moi.test", adminCode: "secret", now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} }, ...opts });
  const say = (userId, text, name) => core.handle({ channel: "t", userId, displayName: name || userId, text, reply: (t) => adapters.t.sendUser(userId, t) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  const sayG = (userId, text) => core.handle({ channel: "t", userId, text, isGroup: true, reply: (t) => adapters.t.sendUser(userId, t) });
  return { store, core, ai, say, sayG, inbox, last, nowRef, chatlog, dir, invites };
}

test("đăng ký: admin -> người hỗ trợ -> CTV, đúng đội", async () => {
  const { store, say, last } = setup();
  await say("ad", "ADMIN secret", "Admin");
  await say("ad", "MOI");
  const invite = last("ad").match(/M\d{6}/)[0];
  await say("l1", `DT ${invite} Đội Sao Mai`, "Lan");
  const code = store.teamOfLeader("t:l1").code;
  assert.match(last("ad"), /Lan đã nhận vai trò người hỗ trợ/);

  await say("c1", `dk ${code} Trần Minh 0901234567`);
  assert.match(last("c1"), /đã trở thành NMG chính thức của Villa Ny'ah![\s\S]*hạng M1/);
  assert.match(last("l1"), /NMG mới: Trần Minh\n📞 0901234567[\s\S]*Hạng: M1/);
  const ctv = store.member("t:c1");
  assert.equal(ctv.status, "active");
  assert.equal(ctv.level, "connector");
  await say("c1", "giá bao nhiêu");
  assert.doesNotMatch(last("c1"), /chờ|ĐK <mã người hỗ trợ>/); // hỏi AI được ngay
  assert.equal(ctv.teamId, store.teamOfLeader("t:l1").id);
  assert.equal(ctv.phone, "0901234567");
});

test("CTV chỉ đến đúng người hỗ trợ của mình; người hỗ trợ khác không trả lời được", async () => {
  const { core, say, inbox, last } = setup();
  core.seedDemo("t");
  await say("ctv3", "khách xin chiết khấu thêm 2% ngoài chính sách được không");
  // chuyển âm thầm: một tin duy nhất, không lộ mã câu hỏi hay việc đã chuyển
  assert.match(last("ctv3"), /để em xin thông tin chính xác/);
  assert.doesNotMatch(inbox.ctv3.join("\n"), /mã Q|đã chuyển|người hỗ trợ/);
  assert.match(last("dt2"), /❓ NMG Hoàng Minh Đức hỏi/);
  assert.equal(inbox.dt1, undefined, "người hỗ trợ 1 không được nhận câu hỏi của đội 2");

  await say("dt1", "TL Q1 được");
  assert.match(last("dt1"), /không thuộc phần/);
  await say("dt2", "TL Q1 Không được em, chỉ áp dụng chính sách chung");
  assert.match(last("ctv3"), /^Dạ câu “khách xin chiết khấu[\s\S]*Không được em, chỉ áp dụng chính sách chung/);
  assert.doesNotMatch(last("ctv3"), /Lê Văn Hùng|Q1/);
  assert.match(last("dt2"), /Đã trả lời [\s\S]*Em nhắn là:[\s\S]*chính sách chung/);
});

test("đáp án của người hỗ trợ: gửi NMG bằng lời của trợ lý, nhớ vào lịch sử; lệch số thì không dùng", async () => {
  const s = setup();
  s.core.seedDemo("t");
  await s.say("ctv3", "khách xin chiết khấu thêm 2% ngoài chính sách được không");
  let got;
  s.ai.rephrase = async (i) => ((got = i), "Dạ chiết khấu thêm 2% bên mình chưa áp dụng được ạ.");
  await s.say("dt2", "TL Q1 ko dc em");
  assert.equal(got.answer, "ko dc em");
  assert.match(got.question, /chiết khấu thêm 2%/);
  assert.equal(s.last("ctv3"), "Dạ chiết khấu thêm 2% bên mình chưa áp dụng được ạ.");
  assert.equal(s.store.db.history["t:ctv3"].at(-1).content, s.last("ctv3"));
  assert.equal(s.store.db.faq.at(-1).a, "ko dc em", "vẫn lưu nguyên văn để lần sau dùng lại");
  // đang chờ trả lời thì AI được báo, để không chuyển trùng
  await s.say("ctv3", "GAP cho em hỏi giờ mở cửa");
  assert.doesNotMatch(s.last("ctv3"), /mã Q/);
  let seen;
  s.ai.answer = async (i) => ((seen = i.waiting), { text: "Dạ vâng.", escalate: null, action: null, view: null });
  await s.say("ctv3", "có chưa em");
  assert.deepEqual(seen, ["cho em hỏi giờ mở cửa"]);

  assert.ok(sameFacts("giá 3,2 tỷ, cọc 50", "Dạ giá 3,2 tỷ, cọc 50 triệu ạ"));
  assert.ok(!sameFacts("giá 3,2 tỷ", "Dạ giá 3,5 tỷ ạ"));
  assert.ok(!sameFacts("giá 3,2 tỷ, cọc 50", "Dạ giá 3,2 tỷ ạ"));
  assert.ok(sameFacts("không được", "Dạ thêm 2% chưa được ạ", "thêm 2% được không"));
});

test("AI offline trả lời từ tài liệu, có ghi nguồn", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "hoa hồng CTV được chi mấy đợt");
  assert.match(last("ctv1"), /1,5%/);
  assert.match(last("ctv1"), /theo sample-project\.md/);
});

test("thông báo đội chỉ tới CTV của đội đó", async () => {
  const { core, say, inbox, last } = setup();
  core.seedDemo("t");
  await say("dt2", "TB Họp đội 8h sáng mai");
  assert.match(last("ctv2"), /Họp đội/);
  assert.match(last("ctv3"), /Họp đội/);
  assert.equal(inbox.ctv1, undefined);
  await say("dt2", "DS");
  assert.match(last("dt2"), /NMG anh\/chị hỗ trợ \(3\)/);
});

test("câu người hỗ trợ đã trả lời được AI dùng lại cho cả đội", async () => {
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
  assert.match(last("x"), /muốn đăng ký làm NMG/);
  await say("x", "DK D9-999 Ai Đó 0909000000");
  assert.match(last("x"), /chưa tìm thấy mã này/);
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
  assert.match(last("ctv1"), /đang giữ căn A03 rồi/); // A03 là căn ctv1 đang giữ (dữ liệu mẫu)
  await say("ctv1", "GIU B02 Nguyễn Khách 0933000111");
  const bk = last("ctv1").match(/BK\d+/)[0];
  assert.match(last("dt1"), /giữ căn B02[\s\S]*Nguyễn Khách/);
  assert.equal(store.unit("B02").status, "held");

  await say("ctv2", `COC ${bk}`);
  assert.match(last("ctv2"), /(chưa tìm thấy|không thấy) booking/, "CTV khác đội không đụng được booking");
  await say("ctv1", `COC ${bk}`);
  assert.match(last("admin"), /báo đã nhận cọc[\s\S]*B02[\s\S]*nhắn em xác nhận/);
  await say("admin", `XNCOC ${bk}`);
  assert.match(last("ctv1"), /Đã xác nhận cọc/);
  assert.equal(store.unit("B02").status, "deposited");
  await say("ctv1", `HUY ${bk}`);
  assert.match(last("ctv1"), /phòng kinh doanh mới huỷ được/);
  await say("admin", `BAN ${bk}`);
  assert.match(last("ctv1"), /Hoa hồng 1.5% = [\d.,]+ triệu/);
  await say("ctv1", "HH");
  assert.match(last("ctv1"), /Chờ chi: [1-9]/);
  await say("admin", `TRAHH ${bk}`);
  assert.match(last("ctv1"), /đã chi hoa hồng/);
});

test("mỗi khách tối đa giữ 2 căn; giữ chỗ tự hết hạn", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last, inbox } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv4", "GIU B01 Khách Y 0944000222");
  await say("ctv4", "GIU B03 Khách Y 0944000222");
  await say("ctv4", "GIU B04 Khách Y 0944000222");
  assert.match(last("ctv4"), /tối đa 2 căn/);
  const asked = () => (inbox.ctv4 || []).filter((x) => /đã chuyển cọc chưa/.test(typeof x === "string" ? x : x.text)).length;
  nowRef.t += 22.5 * 3600 * 1000;
  await core.expireHolds();
  assert.equal(asked(), 0, "còn hơn 1 giờ thì chưa nhắc");
  nowRef.t += 0.6 * 3600 * 1000;
  await core.expireHolds();
  assert.match(last("ctv4"), /^Dạ không biết khách Khách Y mình đã chuyển cọc chưa (anh|chị|anh\/chị) ha\?$/);
  const n = asked();
  await core.expireHolds();
  assert.equal(asked(), n, "chỉ hỏi một lần");
  assert.match(store.db.history["t:ctv4"].at(-1).content, /đã chuyển cọc chưa/);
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
  assert.doesNotMatch(last("ctv1"), /(chưa tìm thấy|không thấy) booking/);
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

test("đặt chỗ bằng câu tự nhiên: giữ chỗ và báo cọc làm ngay, huỷ thì hỏi xác nhận CÓ", async () => {
  const { store, core, say, sayG, last } = setup();
  core.seedDemo("t");
  // câu hỏi cách làm: không đề xuất gì
  await say("ctv1", "tôi muốn giữ căn B04 cho khách thì làm sao");
  assert.doesNotMatch(last("ctv1"), /xác nhận giúp em/);

  await say("ctv1", "giữ căn B04 cho khách Nguyễn Văn Khách 0909 123 456");
  assert.match(last("ctv1"), /đã giữ căn B04 cho khách Nguyễn Văn Khách rồi ạ!\s*Căn giữ đến/);
  const bk = last("ctv1").match(/BK\d+/)[0];
  assert.equal(store.unit("B04").status, "held");
  assert.match(last("dt1"), /giữ căn B04/, "người hỗ trợ vẫn nhận thông báo như khi gõ lệnh");

  // huỷ thì hỏi xác nhận; nhắn chuyện khác thì bỏ, "ok" sau đó không chạy nhầm; trả lời "không" thì thôi
  await say("ctv1", `huỷ ${bk} giúp em`);
  assert.match(last("ctv1"), /Huỷ booking[\s\S]*căn B04[\s\S]*Em huỷ luôn nha/);
  await say("ctv1", "hoa hồng CTV được chi mấy đợt");
  await say("ctv1", "ok");
  assert.equal(store.booking(bk).status, "holding");
  await say("ctv1", `huỷ ${bk} giúp em`);
  await say("ctv1", "không");
  assert.match(last("ctv1"), /em chưa làm gì cả/);
  assert.equal(store.booking(bk).status, "holding");

  // báo cọc bằng câu tự nhiên: làm ngay
  await say("ctv1", `khách chuyển cọc ${bk} rồi em`);
  assert.match(last("ctv1"), /ghi nhận cọc/);
  assert.equal(store.booking(bk).depositReported, true);

  // không giữ được thì báo luôn, không hỏi xác nhận
  await say("ctv1", "giữ A03 cho khách Lê B 0911222333");
  assert.match(last("ctv1"), /đang giữ căn A03 rồi/);
  // không đụng được booking của đội khác
  await say("ctv1", "huỷ BK2 giúp em");
  assert.match(last("ctv1"), /(chưa tìm thấy|không thấy) booking/);
  // trong nhóm: AI không đặt chỗ
  await sayG("ctv1", "giữ căn B06 cho khách Trần C 0911444555");
  assert.doesNotMatch(last("ctv1"), /xác nhận giúp em/);
  assert.equal(store.unit("B06").status, "available");
});

test("đề xuất quá 10 phút thì CÓ không còn hiệu lực", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv4", "GIU C05 Phạm D 0922333444");
  const bk = store.db.bookings.at(-1).id;
  await say("ctv4", `huỷ ${bk} giúp em`);
  assert.match(last("ctv4"), /Em huỷ luôn nha/);
  nowRef.t += 11 * 60 * 1000;
  await say("ctv4", "có");
  assert.match(last("ctv4"), /quá 10 phút/);
  assert.equal(store.booking(bk).status, "holding");
});

const sms = (bk, amount = "100,000,000") => `TK 1903xxxx So tien GD:+${amount} So du:350,000,000 ND: ${bk} Tran Van Tam chuyen coc`;

test("tin ngân hàng: CTV báo cọc trước, tiền về sau -> tự xác nhận cọc", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "GIU B02 Trần Văn Tâm 0933000111");
  assert.match(last("ctv1"), /nội dung: (BK\d+) Trần Văn Tâm/);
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
  assert.match(last("ctv1"), /đã nhận 100 triệu cho căn A03.*chuyển cọc phải không/s);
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

test("lịch sử chat: người hỗ trợ xem CTV trong đội (LS), không xem được đội khác", async () => {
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
  assert.match(last("dt1"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);
  await say("dt1", `LS ${store.member("t:dt2").no}`); // người hỗ trợ không xem người hỗ trợ khác
  assert.match(last("dt1"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);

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
  const qid = store.db.questions.at(-1).id;
  await say("dt1", `TL ${qid} Tối đa thêm 1% nếu khách cọc trong tuần`);
  await say("ctv1", "giữ căn B06 cho khách Trần Quốc Bảo 0938555777");
  const bk = store.db.bookings.at(-1).id;
  await say("ctv1", `huỷ ${bk} giúp em`);
  assert.match(last("ctv1"), /Em huỷ luôn nha/);
  await say("ctv1", "có");

  await say("dt1", `LS ${an.no}`);
  const ls = last("dt1");
  assert.match(ls, /👤 GAP khách hỏi có chiết khấu/);
  assert.match(ls, /🔔 Dạ câu “khách hỏi có chiết khấu thêm không” em có thông tin rồi ạ/);
  assert.match(ls, /🤖 Dạ được ạ! Huỷ booking/);
  assert.match(ls, /👤 có/);
  assert.match(ls, /🤖 .*đã huỷ booking/); // kết quả huỷ sau khi trả lời CÓ
});

test("lịch sử chat: LSDOI tóm tắt hôm nay của đội, không lẫn đội khác và hôm qua", async () => {
  const day = 86400000;
  const nowRef = { t: Date.parse("2026-11-23T03:00:00Z") }; // 10:00 giờ VN
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  await say("ctv1", "hôm qua hỏi giá block A");
  nowRef.t += day;
  await say("dt1", "LSDOI");
  assert.match(last("dt1"), /Hôm nay chưa NMG nào/);

  await say("ctv1", "Căn A05 hướng gì?");
  await say("ctv4", "Phí quản lý bao nhiêu một tháng?");
  await say("ctv2", "câu của đội khác");
  await say("dt1", "LSDOI");
  const s = last("dt1");
  assert.match(s, /Hôm nay, người hỗ trợ Trần Thị Lan: 2 NMG nhắn 2 tin/);
  assert.match(s, /Nguyễn Văn An: Căn A05 hướng gì\?/); // AI offline: liệt kê câu hỏi
  assert.match(s, /Võ Thị Bích: Phí quản lý/);
  assert.doesNotMatch(s, /đội khác|hôm qua/);
  assert.match(s, new RegExp(`#${store.member("t:ctv1").no} Nguyễn Văn An \\(1\\)`));

  // admin xem theo mã đội
  await say("admin", "LSDOI D2-222");
  assert.match(last("admin"), /Hôm nay, người hỗ trợ Lê Văn Hùng: 1 NMG nhắn 1 tin/);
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
  assert.doesNotMatch((s => s)(last("moi")), /Lưu ý nhỏ|người hỗ trợ xem được/); // đã bỏ dòng lưu ý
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
    assert.doesNotMatch(html, /[Đđ]ội/);
    assert.match(html, /Người hỗ trợ <b>Trần Thị Lan<\/b>/);
    assert.match(html, /DK D1-111 QR\d{5}/);
    assert.match(html, /https:\/\/zalo\.me\/0909123456/);
    const cookie = r1.headers.get("set-cookie").split(";")[0];
    await fetch(`${base}/moi/D1-111`, { headers: { cookie } }); // cùng máy mở lại
    await fetch(`${base}/moi/0908000001`); // SĐT người hỗ trợ thay cho mã, máy khác
    const s = invites.stats("T1");
    assert.equal(s.opens, 3);
    assert.equal(s.devices, 2);

    // địa chỉ mới /invite chạy như /moi (địa chỉ cũ trên mã QR đã in)
    assert.equal((await fetch(`${base}/invite/D9-999`)).status, 404);
    assert.equal((await fetch(`${base}/invite/D1-111/qr.gif`)).headers.get("content-type"), "image/gif");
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
    assert.match(last("moi1"), /đã trở thành NMG chính thức của Villa Ny'ah/);
    const m = store.member("t:moi1");
    assert.equal(m.name, "Lê Văn Mới"); // mã lượt quét không lẫn vào họ tên
    assert.equal(m.phone, "0901999888");
    assert.match(last("dt1"), /NMG mới: Lê Văn Mới[\s\S]*0901999888[\s\S]*Vào qua: mã QR/);

    // gõ mã trực tiếp (không qua QR), và đăng ký bằng SĐT người hỗ trợ
    await say("moi2", "DK D1-111 Trần Gõ Mã");
    assert.doesNotMatch(last("dt1"), /qua link mời/);
    await say("moi3", "DK 0908000001 Phạm Theo Sđt 0901777666");
    assert.equal(store.member("t:moi3").teamId, "T1");
    assert.match(last("moi3"), /trở thành NMG chính thức/);
    // mã lượt quét giả / của đội khác thì không tính là qua QR
    await say("moi4", "DK D2-222 QR12345 Ngô Giả Mạo");
    assert.doesNotMatch(last("dt2"), /qua link mời/);

    await say("dt1", "TKQR");
    const t = last("dt1");
    assert.match(t, /Người hỗ trợ Trần Thị Lan: 1 lượt mở link \/ quét QR từ 1 máy, hôm nay 1/);
    assert.match(t, /Đăng ký qua QR: 1 \(đang hoạt động 1, đang chờ 0, từ chối 0\)/);
    assert.match(t, new RegExp(`Lê Văn Mới`));
    assert.doesNotMatch(t, /Lê Văn Hùng/); // người hỗ trợ chỉ thấy đội mình

    await say("admin", "TKQR");
    assert.match(last("admin"), /Trần Thị Lan[\s\S]*Lê Văn Hùng[\s\S]*Nguyễn Thu Hà/);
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
  assert.match(last("dt1"), /Link mời NMG của anh\/chị: https:\/\/moi\.test\/moi\/D1-111/);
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

test("bài kiểm tra: đăng ký xong vào đội ngay, BAI để lên M1, ghi nhận từng đáp án", async () => {
  const { store, core, say, last, inbox, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  await say("moi", "DK D1-111 Lê Văn Mới 0901999888");
  let msg = last("moi");
  assert.match(msg, /đã trở thành NMG chính thức của Villa Ny'ah/);
  assert.match(msg, /Bước đầu để lên M1 là 5 câu ngắn[\s\S]*Sai được chọn lại[\s\S]*Mình làm bài luôn nha anh\/chị\?$/);
  assert.doesNotMatch(msg, /Lưu ý nhỏ/);
  assert.doesNotMatch(msg, /Câu 1\/5/); // chưa tự ra câu hỏi
  assert.match(last("dt1"), /NMG mới: Lê Văn Mới[\s\S]*Hạng: chưa có \(đang chờ làm bài 5 câu\)[\s\S]*Không nhận người này thì nhắn em nhé\.$/);
  assert.doesNotMatch(last("dt1"), /\$\{|\[\[/);
  const m = store.member("t:moi");
  assert.equal(m.status, "active");
  assert.equal(m.level, null);

  // chưa có hạng: hỏi AI được, chưa giữ chỗ được
  await say("moi", "hoa hồng CTV được chi mấy đợt");
  assert.match(last("moi"), /1,5%/);
  await say("moi", "GIU B06 Khách Y 0933000222");
  assert.match(last("moi"), /cần hạng M1[\s\S]*làm bài luôn nha/i);
  assert.equal(store.unit("B06").status, "available");
  await say("moi", "TOI");
  assert.match(last("moi"), /chưa có hạng[\s\S]*làm bài luôn nha/);

  // làm bài: chấm ngay từng câu. Đúng -> khen rồi câu mới; sai -> báo không chính xác rồi hỏi lại câu đó
  await say("moi", "bài");
  assert.match(last("moi"), /bắt đầu bài cơ bản 5 câu[\s\S]*Câu 1\/5/);
  await say("moi", letterOf(last("moi"), "Đúng"));
  assert.ok(PRAISE.includes(inbox.moi.at(-2)));
  assert.match(last("moi"), /^Câu 2\/5/);
  const q2 = last("moi");
  await say("moi", wrongLetter(q2));
  assert.equal(inbox.moi.at(-2), "Rất tiếc! Đáp án không chính xác, mình chọn lại nhé.");
  assert.equal(last("moi"), q2); // hỏi lại đúng câu cũ, cùng thứ tự đáp án
  // đang làm dở vẫn hỏi AI được, bài giữ nguyên
  await say("moi", "hoa hồng CTV được chi mấy đợt");
  assert.match(last("moi"), /1,5%/);
  await say("moi", "dừng");
  assert.match(last("moi"), /tạm dừng ở câu 2\/5/);
  await say("moi", "làm tiếp");
  assert.match(last("moi"), /làm tiếp bài cơ bản từ câu 2[\s\S]*Câu 2\/5/);
  // người hỗ trợ chưa duyệt tay được khi CTV chưa qua bài
  await say("dt1", `DUYET ${m.no}`);
  assert.match(last("dt1"), /chưa đủ điều kiện lên M1[\s\S]*Bài cơ bản/);
  assert.equal(m.level, null);

  for (let i = 1; i < 5; i++) {
    msg = last("moi");
    const pick = letterOf(msg, "Đúng");
    await say("moi", i % 2 ? pick.toLowerCase() + "." : pick);
  }
  // qua bài: báo còn thiếu ảnh training và 1 tin đăng, chưa lên M1
  assert.ok(PRAISE.includes(inbox.moi.at(-3))); // câu cuối đúng
  assert.match(inbox.moi.at(-2), /^🎉 Dạ tuyệt quá, đúng 5\/5 câu/);
  assert.match(last("moi"), /Để lên M1[\s\S]*✅ Bài cơ bản 5 câu[\s\S]*• Ảnh tham gia training: chưa gửi[\s\S]*• Ảnh 1 tin đăng/);
  assert.equal(m.level, null);
  assert.match(last("dt1"), /qua bài cơ bản\nBài cơ bản: đúng 5 câu \(chọn sai 1 lần\)/);
  await say("dt1", "CHO");
  assert.match(last("dt1"), /Lê Văn Mới[^\n]*còn thiếu: ảnh training, 1 tin đăng/);
  okProof(store, m, "training", Date.now());
  okProof(store, m, "post", Date.now());
  store.db.proofs.at(-1).status = "pending";
  await say("dt1", `DUYỆT ẢNH ${store.db.proofs.at(-1).id}`);
  // đủ 3 việc: lên M1, chúc mừng rồi quyền lợi
  const praised = inbox.moi.filter((x) => PRAISE.includes(x));
  assert.equal(praised.length, 5);
  assert.equal(new Set(praised).size, 5, "5 câu đúng, 5 câu khen khác nhau");
  assert.equal(new Set(PRAISE).size, 10, "đủ cho bài 10 câu, không trùng");
  assert.match(inbox.moi.at(-3), /^🎉 Dạ chúc mừng anh\/chị! Lê Văn Mới đã lên hạng M1\./);
  assert.match(inbox.moi.at(-2), /^🥉 NMG M1 – Villa Ny’ah\n[\s\S]*💰 Phí NMG khởi điểm 2,5%[\s\S]*🚀 Bước tiếp theo: nâng hạng M2\.$/);
  assert.match(last("moi"), /^⏭ Hạng tiếp theo: M2\n/);
  assert.equal(m.level, "connector");
  assert.ok(m.basicPassedAt);
  assert.match(last("dt1"), /⬆️ Lên M1/);
  await say("moi", "TOI");
  assert.match(last("moi"), /NMG hạng M1(?! –)/);
  await say("moi", "BAI"); // bài kế tiếp là cao cấp, ngân hàng thử chỉ có 1 câu cao cấp
  assert.match(last("moi"), /bộ câu hỏi bài cao cấp chưa sẵn sàng/);
  await say("moi", "GIU B06 Khách Y 0933000222");
  assert.match(last("moi"), /đã giữ căn B06/);
  // không lộ đáp án trong bất kỳ tin nào gửi CTV
  assert.ok((inbox.moi || []).every((x) => !/đáp án đúng/i.test(x)));
});

test("bài kiểm tra: chọn sai thì vẫn ở câu đó, không trượt; người hỗ trợ theo dõi qua CHO", async () => {
  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  await say("moi", "DK D1-111 Trần Thi Lại 0901999777");
  const m = store.member("t:moi");
  await say("dt1", "CHO");
  assert.match(last("dt1"), /NMG chưa lên hạng M1:[\s\S]*Trần Thi Lại 0901999777 – chưa làm bài/);
  await say("dt2", "CHO");
  assert.match(last("dt2"), /Trương Văn Khoa .* – chưa làm bài/); // NMG chờ có sẵn trong dữ liệu mẫu (đội 2)
  await say("moi", "BAI");
  const first = store.db.quizAttempts.at(-1);
  await say("dt1", "CHO");
  assert.match(last("dt1"), /Trần Thi Lại 0901999777 – đang làm bài \(câu 1\/5\)/);

  // sai 2 lần liền: vẫn ở câu 1, bài không kết thúc, không báo trượt
  await say("moi", wrongLetter(last("moi")));
  await say("moi", wrongLetter(last("moi")));
  assert.match(last("moi"), /^Câu 1\/5/);
  assert.equal(first.wrong, 2);
  assert.equal(first.submittedAt, null);
  assert.equal(m.level, null);
  await say("dt1", "CHO");
  assert.match(last("dt1"), /Trần Thi Lại 0901999777 – đang làm bài \(câu 1\/5\)/);
  assert.doesNotMatch(last("dt1"), /trượt/);

  // người hỗ trợ mời rời đội thì hết làm bài, không dùng được AI
  await say("dt1", `TUCHOI ${m.no}`);
  assert.match(last("dt1"), /Đã ngừng hỗ trợ Trần Thi Lại/);
  assert.equal(m.status, "rejected");
  await say("moi", "HD");
  assert.match(last("moi"), /muốn đăng ký làm NMG/);
});

test("bài kiểm tra: chưa đủ 5 câu thì đăng ký xong là hạng M1 luôn", async () => {
  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir, { basic: 4 });
  await say("moi", "DK D1-111 Phạm Cũ 0901999666");
  assert.match(last("moi"), /hạng M1/);
  assert.doesNotMatch(last("moi"), /Câu 1\/5|gõ BÀI/);
  assert.match(last("dt1"), /Hạng: M1/);
  assert.equal(store.member("t:moi").level, "connector");
});

test("người hỗ trợ NHAN: gửi một tin cho CTV đội mình, AI vẫn trả lời như thường", async () => {
  const { store, core, say, last, inbox } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("dt1", `NHAN ${an.no} Chiều nay 3h họp đội nhé`);
  assert.match(last("ctv1"), /💬 Người hỗ trợ Trần Thị Lan: Chiều nay 3h họp đội nhé/);
  assert.match(last("dt1"), /Đã gửi cho Nguyễn Văn An[\s\S]*nối máy/);
  await say("dt1", `NHAN ${store.member("t:ctv2").no} tin cho đội khác`);
  assert.match(last("dt1"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);
  // AI nhớ tin người hỗ trợ nhắn; CTV nhắn tiếp thì vẫn là AI xử lý, không chuyển cho người hỗ trợ
  assert.ok(store.db.history["t:ctv1"].some((h) => /Người hỗ trợ Trần Thị Lan nhắn\) Chiều nay 3h/.test(h.content)));
  const leaderCount = (inbox.dt1 || []).length;
  await say("ctv1", "GIO B");
  assert.match(last("ctv1"), /B\d\d/);
  assert.equal((inbox.dt1 || []).length, leaderCount);
});

test("người hỗ trợ VAO/RA: chuyển tin hai chiều, AI tạm dừng, lệnh dùng bằng dấu /", async () => {
  const { store, core, say, last, inbox } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("dt1", `VAO ${an.no}`);
  assert.match(last("dt1"), /Đã vào cuộc trò chuyện với Nguyễn Văn An/);
  assert.match(last("ctv1"), /Người hỗ trợ Trần Thị Lan đang trò chuyện trực tiếp/);

  const ctvInbox = (inbox.ctv1 || []).length;
  await say("ctv1", "Chị ơi khách muốn giảm thêm được không?");
  assert.match(last("dt1"), /💬 Nguyễn Văn An: Chị ơi khách muốn giảm thêm được không\?/);
  assert.equal((inbox.ctv1 || []).length, ctvInbox); // AI không trả lời NMG
  await say("dt1", "Em báo khách tối đa 1% nhé");
  assert.match(last("ctv1"), /💬 Người hỗ trợ Trần Thị Lan: Em báo khách tối đa 1% nhé/);
  // CTV gõ "RA" chỉ là tin bình thường gửi người hỗ trợ
  await say("ctv1", "ra");
  assert.match(last("dt1"), /💬 Nguyễn Văn An: ra/);
  // người hỗ trợ dùng lệnh trong phiên bằng dấu /
  await say("dt1", "/BKDOI");
  assert.match(last("dt1"), /Căn A03/);
  assert.doesNotMatch(last("ctv1"), /BKDOI/);
  // trong phiên, "VAO 4" không có dấu / là tin chat gửi CTV; "/VAO 4" mới là lệnh và bị chặn vì đang trong phiên
  await say("dt1", `/VAO ${store.member("t:ctv4").no}`);
  assert.match(last("dt1"), /nhắn "kết thúc" trước/);

  await say("dt1", "kết thúc nhé");
  assert.match(last("dt1"), /Đã kết thúc trò chuyện với Nguyễn Văn An/);
  assert.match(last("ctv1"), /đã kết thúc cuộc trò chuyện trực tiếp\. Trợ lý AI tiếp tục/);
  // AI nhớ người hỗ trợ đã nói gì
  assert.ok(store.db.history["t:ctv1"].some((h) => h.role === "assistant" && /Người hỗ trợ Trần Thị Lan nói\) Em báo khách tối đa 1%/.test(h.content)));
  // sau RA: CTV nhắn thì AI trả lời lại, không chuyển cho người hỗ trợ nữa
  const leaderCount = (inbox.dt1 || []).length;
  await say("ctv1", "GIO A");
  assert.match(last("ctv1"), /A\d\d/);
  assert.equal((inbox.dt1 || []).length, leaderCount);
  await say("dt1", "RA");
  assert.match(last("dt1"), /không ở trong cuộc trò chuyện trực tiếp nào/);
});

test("VAO: không vào khi CTV đang xác nhận CÓ, admin vào được người hỗ trợ, tự kết thúc khi im lặng", async () => {
  const nowRef = { t: Date.now() };
  const { store, core, say, last } = setup(nowRef);
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("ctv1", "GIU B06 Trần Quốc Bảo 0938555777");
  await say("ctv1", `huỷ ${store.db.bookings.at(-1).id} giúp em`);
  assert.match(last("ctv1"), /Em huỷ luôn nha/);
  await say("dt1", `VAO ${an.no}`);
  assert.match(last("dt1"), /đang xác nhận một thao tác/);
  await say("ctv1", "không");

  await say("dt1", `VAO ${an.no}`);
  await say("dt2", `VAO ${an.no}`); // khác đội
  assert.match(last("dt2"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);
  // admin vào được người hỗ trợ đang không bận
  await say("admin", `VAO ${store.member("t:dt2").no}`);
  assert.match(last("admin"), /Đã vào cuộc trò chuyện với Lê Văn Hùng/);
  await say("dt2", "Dạ em nghe");
  assert.match(last("admin"), /💬 Lê Văn Hùng: Dạ em nghe/);
  // admin không vào được CTV đang trong phiên với người hỗ trợ khác
  await say("admin", "RA");
  await say("admin", `VAO ${an.no}`);
  assert.match(last("admin"), /đang trò chuyện với Người hỗ trợ Trần Thị Lan/);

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
  assert.match(last("dt1"), /trả lời ngay tại đây/);
  await say("dt1", `VAO ${an.no}`);
  await say("ctv1", "Khách đang ở dự án");
  await say("dt1", "Chị tới ngay");
  await say("dt1", "RA");
  await say("dt1", `LS ${an.no}`);
  const ls = last("dt1");
  assert.match(ls, /👤 Khách đang ở dự án/);
  assert.match(ls, /🔔 💬 Người hỗ trợ Trần Thị Lan: Chị tới ngay/);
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
  assert.match(last("dt1"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);

  // thêm một "An" nữa vào đội 1: LS An trùng tên -> liệt kê để chọn
  await say("an2", "DK D1-111 Trần Văn An 0901999555");
  await say("dt1", "LS An");
  assert.match(last("dt1"), /Có 2 người khớp "An"[\s\S]*Nguyễn Văn An[\s\S]*Trần Văn An[\s\S]*nói rõ thêm họ tên hoặc SĐT/);
  await say("dt1", "LS Nguyễn Văn An");
  assert.match(last("dt1"), /Lịch sử Nguyễn Văn An/);

  // NHAN / VAO chỉ với người đang hoạt động -> mời "Trần Văn An" rời đội thì "An" chỉ còn Nguyễn Văn An
  await say("dt1", `TUCHOI ${store.member("t:an2").no}`);
  await say("dt1", "NHAN An mai họp đội lúc 3h");
  assert.match(last("ctv1"), /💬 Người hỗ trợ Trần Thị Lan: mai họp đội lúc 3h/);
  assert.match(last("dt1"), /Đã gửi cho Nguyễn Văn An[\s\S]*nối máy/);
  await say("dt1", "nhắn võ thị bích nhớ gửi ảnh khách");
  assert.match(last("ctv4"), /💬 Người hỗ trợ Trần Thị Lan: nhớ gửi ảnh khách/);
  await say("dt1", "VAO bích");
  assert.match(last("dt1"), /Đã vào cuộc trò chuyện với Võ Thị Bích/);
  await say("dt1", "RA");
});

test("câu thường có chữ 'vào', 'nhắn' của người hỗ trợ vẫn chuyển cho AI", async () => {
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
  assert.match(last("dt1"), /Không tìm thấy NMG này trong số NMG anh\/chị hỗ trợ/);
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
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core2 = createCore({ store: store2, ai, adapters, now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} } });
  const say2 = (userId, text) => core2.handle({ channel: "t", userId, displayName: userId, text, reply: (x) => adapters.t.sendUser(userId, x) });
  await say2("ctv4", "dạ em nghe chị");
  assert.match(last("dt1"), /💬 Võ Thị Bích: dạ em nghe chị/);
  await say2("dt1", "mai em qua văn phòng nhé");
  assert.match(last("ctv4"), /💬 Người hỗ trợ Trần Thị Lan: mai em qua văn phòng nhé/);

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
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, catalog: { read: () => readWebapp(file) }, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t"); // có web app -> giỏ hàng web app, booking mẫu đặt lên căn còn trống
  assert.ok(s.store.db.units.every((u) => u.projectId.startsWith("W")));

  await say("ctv1", "GIO");
  assert.match(last("ctv1"), /giỏ hàng 2 dự án đang mở bán:[\s\S]*Khu An Phú: còn \d\/3[\s\S]*khu A, B[\s\S]*Riverside[\s\S]*khu T1/);
  await say("ctv1", "GIO T1");
  assert.match(last("ctv1"), /Giỏ hàng Riverside – block T1/);
  await say("ctv1", "CAN a01");
  assert.match(last("ctv1"), /Căn A-01 – Khu A · Khu An Phú/);
  await say("ctv1", "GIU A02 Khách Y 0933000222"); // web app đang giữ A-02 = 1 lượt, Zalo giữ được lượt 2/3
  assert.match(last("ctv1"), /đã giữ căn A-02[\s\S]*lượt giữ thứ 2\/3/);
  await say("ctv1", "CAN T1-502");
  assert.match(last("ctv1"), /Trạng thái: đã bán/);
});

test("đồng bộ web app: giữ căn trên Zalo không bị ghi đè; web app giữ trùng thì báo admin + người hỗ trợ một lần", async () => {
  const s = setup();
  const file = fakeWebapp(s.dir);
  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, catalog: { read: () => readWebapp(file) }, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t");
  s.store.db.bookings = s.store.db.bookings.filter((b) => !["B-01", "T1-501"].includes(b.unitCode));
  for (const u of s.store.db.units) if (["B-01", "T1-501"].includes(u.code)) u.status = "available";

  await say("ctv1", "GIU B01 Lê Văn Khách 0933000333");
  assert.match(last("ctv1"), /đã giữ căn B-01[\s\S]*tài khoản VCB 0011223344 – CTY A/);
  const bk = last("ctv1").match(/BK\d+/)[0];
  let r = await core.syncCatalog();
  assert.equal(s.store.unit("B-01").status, "held", "căn đang giữ trên Zalo không bị đồng bộ ghi đè");
  assert.equal(r.conflicts.length, 0);

  // web app cũng giữ B-01 (2 hệ thống chưa ghi chung) -> báo admin + người hỗ trợ
  const d = new DatabaseSync(file);
  d.exec("UPDATE units SET status='deposited' WHERE code='B-01'; DELETE FROM units WHERE code='A-01';");
  d.close();
  r = await core.syncCatalog();
  assert.equal(r.conflicts.length, 1);
  assert.match(last("admin"), new RegExp(`⚠️ Căn B-01: web app đang ghi "đã cọc", trong khi trên Zalo có booking`));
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

test("admin DUYET duyệt thẳng CTV chưa qua bài kiểm tra; người hỗ trợ vẫn bị chặn", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.dir, "quiz.json"), JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: i + 1, tier: "basic", question: "Câu " + i, options: ["a", "b", "c", "d"], correct: 0, active: 1 }))));
  const quiz = createQuiz({ file: path.join(s.dir, "quiz.json"), store: s.store, logger: { error() {} } });
  const inbox = {};
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, quiz, adminCode: "secret", logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t");
  await say("q1", "DK D1-111 Lê Quang 0901777888");
  const q = s.store.member("t:q1");
  assert.equal(q.status, "active");
  assert.equal(q.level, null);
  await say("dt1", `DUYET ${q.no}`);
  assert.match(last("dt1"), /chưa đủ điều kiện lên M1[\s\S]*Bài cơ bản/);
  await say("admin", "DUYET quang");
  assert.match(last("admin"), /Đã duyệt Lê Quang/);
  assert.equal(q.level, "connector");
  assert.match(last("q1"), /Quang đã trở thành NMG chính thức[\s\S]*Hạng hiện tại: M1/);
  assert.match(last("dt1"), /Lê Quang lên M1\nAdmin duyệt/);
  await say("admin", "DUYET quang");
  assert.match(last("admin"), /Không có NMG chưa lên M1 nào khớp/);
});

test("người lạ nhắn liên tục (vd bot khác) chỉ nhận lời chào 1 lần / 6 giờ; HD vẫn trả lời", async () => {
  const nowRef = { t: Date.now() };
  const { say, inbox } = setup(nowRef);
  await say("botkhac", "Bên em chỉ hỗ trợ nhà đất thôi ạ");
  await say("botkhac", "Bên em chỉ hỗ trợ nhà đất thôi ạ");
  await say("botkhac", "xin chào");
  assert.equal(inbox.botkhac.length, 1);
  await say("botkhac", "HD");
  assert.equal(inbox.botkhac.length, 2);
  nowRef.t += 6 * 3600 * 1000 + 1;
  await say("botkhac", "xin chào");
  assert.equal(inbox.botkhac.length, 3);
});

test("xưng hô theo giới tính hồ sơ Zalo; XUNG tự đổi; tin người hỗ trợ nhắn giữ nguyên chữ", async () => {
  const s = setup();
  const inbox = {};
  const genders = { nu1: "female", nam1: "male" };
  const adapters = { t: { sendUser: async (id, text) => (inbox[id] ||= []).push(text), gender: async (id) => genders[id] || null } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t");
  await say("nu1", "DK D1-111 Trần Thị Lụa 0901555666");
  assert.equal(s.store.member("t:nu1").gender, "female");
  assert.match(last("nu1"), /Dạ em chào chị Lụa, chào mừng chị đến với Villa Ny'ah\./);
  assert.doesNotMatch(last("nu1"), /anh\/chị/i);
  assert.match(last("dt1"), /NMG mới: chị Trần Thị Lụa/);
  await say("nam1", "DK D1-111 Phạm Văn Hải 0901555777");
  assert.match(last("nam1"), /Dạ em chào anh Hải/);
  // không đọc được giới tính -> vẫn "anh/chị"
  await say("ctv1", "BK");
  assert.match(last("ctv1"), /anh\/chị An/);
  await say("ctv1", "XUNG chị");
  assert.match(last("ctv1"), /từ giờ em gọi là chị An/);
  await say("ctv1", "BK");
  assert.match(last("ctv1"), /booking của chị An/);
  // tin người hỗ trợ tự viết không bị đổi chữ
  await say("dt1", "NHAN An anh/chị nhớ gửi ảnh khách nhé");
  assert.match(last("ctv1"), /💬 Người hỗ trợ Trần Thị Lan: anh\/chị nhớ gửi ảnh khách/);
});

test("người hỗ trợ: QR gửi ảnh mã QR (PNG) vào Zalo; người hỗ trợ mới nhận đội là có QR ngay", async () => {
  const s = setup();
  const inbox = {};
  const images = {};
  const adapters = {
    t: {
      sendUser: async (id, text) => (inbox[id] ||= []).push(text),
      sendImage: async (id, img, caption) => (images[id] ||= []).push({ img, caption }),
    },
  };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, publicUrl: "https://moi.test", adminCode: "secret", logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  core.seedDemo("t");
  await say("dt1", "QR");
  const sent = images.dt1.at(-1);
  assert.equal(sent.img.filename, "qr-D1-111.png");
  assert.ok(sent.img.data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "ảnh PNG");
  assert.ok(sent.img.width > 200 && sent.img.width === sent.img.height);
  assert.match(last("dt1"), /Ảnh mã QR của anh\/chị em vừa gửi ở trên[\s\S]*https:\/\/moi\.test\/moi\/D1-111/);

  await say("admin", "MOI");
  const code = last("admin").match(/M\d{6}/)[0];
  await say("dtmoi", `HT ${code}`);
  assert.match(last("dtmoi"), /Chào người hỗ trợ dtmoi![\s\S]*mã QR em gửi ngay sau đây/);
  assert.equal(images.dtmoi.length, 1);
  assert.match(images.dtmoi[0].caption, /Mã QR mời NMG – Người hỗ trợ dtmoi/);
});

test("lệnh gõ có dấu hay không dấu đều chạy; tin bot ghi lệnh có dấu", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "giỏ B");
  assert.match(last("ctv1"), /block B/);
  await say("ctv1", "căn B06");
  assert.match(last("ctv1"), /Căn B06/);
  assert.match(last("ctv1"), /nhắn em tên và SĐT khách/);
  await say("ctv1", "giữ B06 Trần Khách 0933000111");
  assert.match(last("ctv1"), /đã giữ căn B06[\s\S]*nội dung: BK\d+/);
  await say("ctv7", "tôi");
  await say("dt2", `từ chối ${store.member("t:ctv7").no}`);
  assert.match(last("dt2"), /Đã ngừng hỗ trợ Trương Văn Khoa/);
  await say("dt1", "HD");
  assert.match(last("dt1"), /cứ nhắn em bằng câu thường[\s\S]*Duyệt ảnh vừa gửi/);
  // tên người, mã căn không bị đổi
  assert.equal(accentCommands("Căn B05 · khách Ma Văn Can"), "Căn B05 · khách Ma Văn Can");
});

test("Zalo mất kết nối: thời gian chờ nối lại tăng dần, mở ở Zalo Web thì chờ ít nhất 2 phút", async () => {
  const { reconnectDelay } = await import("../src/zalo-personal.js");
  assert.equal(reconnectDelay(1, 1006), 15000);
  assert.equal(reconnectDelay(2, 1006), 30000);
  assert.equal(reconnectDelay(6, 1006), 600000);
  assert.equal(reconnectDelay(20, 1006), 600000);
  assert.equal(reconnectDelay(1, 3000), 120000);
  assert.equal(reconnectDelay(5, 3003), 300000);
});

// ---------- 3 hạng: M1 -> M2 -> M3 (bài cao cấp, chuyên sâu, ảnh training, ảnh bài viết) ----------
function writeFullBank(dir) {
  const list = [];
  let id = 1;
  for (const tier of ["basic", "advanced", "expert"]) for (let i = 0; i < 12; i++) list.push({ id: id++, tier, question: `${tier} ${i}?`, options: ["Sai một", "Đúng", "Sai hai", "Sai ba"], correct: 1, active: true });
  fs.writeFileSync(path.join(dir, "quiz.json"), JSON.stringify(list));
}
function levelSetup(nowRef = { t: Date.now() }) {
  const s = setup(nowRef);
  writeFullBank(s.dir);
  const quiz = createQuiz({ file: path.join(s.dir, "quiz.json"), store: s.store, logger: { error() {} } });
  const inbox = {};
  const images = {};
  const adapters = { t: { sendUser: async (id, x) => (inbox[id] ||= []).push(x), sendImage: async (id, img, caption) => (images[id] ||= []).push({ img, caption }) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, quiz, now: () => nowRef.t, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text, image) => core.handle({ channel: "t", userId: u, displayName: u, text, image, reply: (x) => adapters.t.sendUser(u, x) });
  const last = (id) => (inbox[id] || []).at(-1) || "";
  const pass = async (u) => {
    for (let i = 0; i < 10; i++) {
      const msg = last(u);
      await say(u, letterOf(msg, "Đúng"));
    }
  };
  core.seedDemo("t");
  return { ...s, core, say, last, inbox, images, pass, nowRef };
}
const PNG = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), mime: "image/png" };
// thêm thẳng ảnh đã duyệt (khỏi đi qua người hỗ trợ) cho các test không xét bước đó
const okProof = (store, m, kind, t, n = 1) => { for (let i = 0; i < n; i++) store.db.proofs.push({ id: `A${900 + store.db.proofs.length}`, memberKey: m.key, teamId: m.teamId, kind, file: "x.png", note: "", status: "approved", createdAt: new Date(t).toISOString() }); };

test("nâng hạng M2: đủ 3 điều kiện thì báo người hỗ trợ, người hỗ trợ duyệt mới lên", async () => {
  const { store, core, say, last, images, pass, dir, inbox } = levelSetup();
  const an = store.member("t:ctv1"); // M1 sẵn trong dữ liệu mẫu
  await say("ctv1", "nâng hạng");
  assert.match(last("ctv1"), /Hạng hiện tại của anh\/chị: M1[\s\S]*Để lên M2[\s\S]*cao cấp 10 câu \(sai được chọn lại\): chưa làm/);
  assert.doesNotMatch(last("ctv1"), /training/, "huấn luyện thuộc M1, không còn là điều kiện M2");
  await say("ctv1", "em muốn lên partner thì làm sao?");
  assert.match(last("ctv1"), /Để lên M2/);

  // gửi ảnh training trước khi làm bài: vẫn nhận, người hỗ trợ nhận ảnh kèm lời mời duyệt
  await say("ctv1", "training", PNG);
  assert.equal(last("ctv1"), "Dạ vâng! Cảm ơn anh/chị đã gửi ảnh.");
  assert.match(images.dt1.at(-1).caption, /Nguyễn Văn An gửi ảnh tham gia training[\s\S]*nhắn duyệt[\s\S]*xin lý do/);
  assert.ok(fs.existsSync(path.join(dir, "proofs", "A1.png")));
  await say("ctv1", "training", PNG);
  assert.match(last("ctv1"), /đang chờ người hỗ trợ duyệt/);
  // người hỗ trợ khác không duyệt được; từ chối cần lý do
  await say("dt2", "DUYỆT ẢNH A1");
  assert.match(last("dt2"), /Không tìm thấy ảnh này/);
  await say("dt1", "ảnh");
  assert.match(last("dt1"), /Nguyễn Văn An · ảnh tham gia training/);
  await say("dt1", "từ chối ảnh A1");
  assert.match(last("dt1"), /xin lý do từ chối/);
  await say("dt1", "từ chối ảnh A1 ảnh mờ");
  assert.match(last("ctv1"), /chưa được duyệt ạ\. Lý do: ảnh mờ/);
  await say("ctv1", "ảnh training lớp tháng 11", PNG);
  assert.equal(store.db.proofs.at(-1).id, "A2");
  await say("dt1", "duyệt ảnh A2");
  assert.match(last("dt1"), /Đã duyệt ảnh tham gia training của Nguyễn Văn An/);
  assert.equal(an.level, "connector"); // chưa qua bài cao cấp
  assert.match(last("ctv1"), /Đã duyệt ảnh tham gia training|đã duyệt ảnh tham gia training[\s\S]*cao cấp 10 câu \(sai được chọn lại\): chưa làm/i);

  // bài cao cấp: qua là lên M2 (đã có ảnh training)
  await say("ctv1", "bài");
  assert.match(last("ctv1"), /bắt đầu bài cao cấp 10 câu/);
  await pass("ctv1");
  assert.equal(an.level, "connector");
  assert.match(last("ctv1"), /✅ Bài cao cấp 10 câu[\s\S]*• Bài đăng Villa Ny'ah được duyệt[\s\S]*0\/1[\s\S]*• Khách quan tâm[\s\S]*1\/2/);
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.match(last("dt1"), /chưa đủ điều kiện lên M2[\s\S]*Khách quan tâm[\s\S]*1\/2/);
  // đã có ảnh training rồi thì ảnh không ghi chú là ảnh bài viết
  await say("ctv1", "", PNG);
  assert.equal(store.db.proofs.at(-1).kind, "post");
  await say("dt1", `DUYỆT ${store.db.proofs.at(-1).id}`);
  // khách quan tâm: khách đã giữ chỗ tính sẵn 1; ghi lại đúng số đó không tính thêm, khách khác mới đủ 2
  await say("ctv1", `KH Tâm ${store.db.bookings.find((b) => b.ctvKey === an.key).customerPhone}`);
  assert.equal(an.readyFor || null, null);
  await say("ctv1", "KH Lê Thị Bình 0911 222 444");
  assert.match(last("ctv1"), /đủ điều kiện lên M2! Em đã báo người hỗ trợ duyệt/);
  assert.match(last("dt1"), /⭐ Nguyễn Văn An đủ điều kiện lên M2[\s\S]*0\/65 người\.\nEm duyệt lên hạng/);
  assert.equal(an.level, "connector", "chưa duyệt thì chưa lên");
  await say("dt2", `LÊN HẠNG ${an.no}`);
  assert.match(last("dt2"), /Không tìm thấy NMG này/);
  await say("dt1", "lên hạng");
  assert.match(last("dt1"), /NMG đủ điều kiện lên hạng:\nNguyễn Văn An · lên M2/);
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.equal(an.level, "partner");
  assert.match(inbox.ctv1.at(-3), /chúc mừng anh\/chị! .*Nguyễn Văn An đã lên hạng M2/);
  assert.match(inbox.ctv1.at(-2), /^🥈 NMG M2 – Villa Ny’ah\n[\s\S]*2,5%[\s\S]*độc quyền 1 căn[\s\S]*0,5%[\s\S]*3%/);
  assert.match(last("ctv1"), /^⏭ Hạng tiếp theo: M3/);
  assert.match(last("dt1"), /Đã duyệt Nguyễn Văn An lên M2/);
  await say("ctv1", "hạng");
  assert.match(last("ctv1"), /Hạng hiện tại của anh\/chị: M2[\s\S]*Để lên M3[\s\S]*chuyên sâu[\s\S]*1\/4/);
});

test("nâng hạng M3: bài chuyên sâu + 4 bài viết + 2 lượt khách tham quan, người hỗ trợ duyệt; đầu tháng thiếu bài thì về M2, duyệt muộn đủ bài thì trả lại", async () => {
  const nowRef = { t: Date.parse("2026-11-10T03:00:00Z") };
  const { store, core, say, last, pass, inbox } = levelSetup(nowRef);
  const an = store.member("t:ctv1");
  Object.assign(an, { level: "partner", advancedPassedAt: "2026-11-01T00:00:00Z" });
  // làm bài chuyên sâu trước: qua nhưng chưa đủ bài viết -> vẫn M2
  await say("ctv1", "bài");
  assert.match(last("ctv1"), /bài chuyên sâu/);
  await pass("ctv1");
  assert.equal(an.level, "partner");
  assert.match(last("ctv1"), /✅ Bài chuyên sâu[\s\S]*0\/4[\s\S]*Lượt khách tham quan[\s\S]*0\/2/);
  await say("ctv1", "BAI");
  assert.match(last("ctv1"), /đã qua hết các bài kiểm tra/);
  // 4 bài viết trong tháng, người hỗ trợ duyệt
  for (let i = 0; i < 4; i++) {
    await say("ctv1", `bài viết tuần ${i + 1}`, PNG);
    assert.equal(last("ctv1"), "Dạ vâng! Cảm ơn anh/chị đã gửi ảnh. Em ghi nhận là ảnh báo cáo bài viết.");
    assert.equal(store.db.proofs.at(-1).kind, "post");
    const id = store.db.proofs.at(-1).id;
    await say("dt1", `DUYET ANH ${id}`);
  }
  assert.equal(an.level, "partner");
  // khách tham quan: thiếu SĐT thì hỏi lại; đủ thì người hỗ trợ duyệt, khách được ghi vào danh sách
  await say("ctv1", "khách tham quan sa bàn", PNG);
  assert.match(last("ctv1"), /kèm tên và SĐT khách/);
  for (const ph of ["0911222333", "0911222444"]) {
    await say("ctv1", `khách tham quan Trần Văn Tâm ${ph}`, PNG);
    const p = store.db.proofs.at(-1);
    assert.deepEqual([p.kind, p.customerName, p.customerPhone], ["visit", "Trần Văn Tâm", ph]);
    await say("dt1", `DUYET ${p.id}`);
  }
  assert.equal(store.db.leads.length, 2);
  assert.match(last("dt1"), /đủ điều kiện lên M3/);
  assert.equal(an.level, "partner");
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.equal(an.level, "elite");
  assert.match(inbox.ctv1.at(-2), /chúc mừng anh\/chị! .*Nguyễn Văn An đã lên hạng M3/);
  assert.match(last("ctv1"), /^🥇 NMG M3[\s\S]*3,5%[\s\S]*Villa Sông[\s\S]*tổng phí vẫn là 3,5%[\s\S]*data khách hàng quảng cáo/);

  // sang tháng 12: chưa đủ bài tháng 12 thì vẫn M3 tới đầu tháng 1
  nowRef.t = Date.parse("2026-12-02T03:00:00Z");
  assert.equal(await core.monthlyEliteCheck(), 0, "tháng 11 có đủ 4 bài");
  await say("ctv1", "bài viết tháng 12", PNG); // 1 bài, người hỗ trợ chưa duyệt
  // đầu tháng 1: tháng 12 chỉ 0/4 duyệt -> về M2, báo còn bài chờ duyệt
  nowRef.t = Date.parse("2027-01-01T03:00:00Z");
  assert.equal(await core.monthlyEliteCheck(), 1);
  assert.equal(an.level, "partner");
  assert.match(last("ctv1"), /về hạng M2[\s\S]*Tháng 12\/2026 chỉ có 0\/4[\s\S]*còn 1 bài/i);
  assert.match(last("dt1"), /Nguyễn Văn An về M2/);
  assert.equal(await core.monthlyEliteCheck(), 0, "mỗi tháng chỉ xét một lần");
  // người hỗ trợ duyệt muộn đủ 4 bài của tháng 12 -> trả lại M3
  const dec = store.db.proofs.filter((p) => p.createdAt.startsWith("2026-12"));
  for (let i = dec.length; i < 4; i++) store.db.proofs.push({ ...dec[0], id: `A9${i}`, status: "pending" });
  for (const p of store.db.proofs.filter((x) => x.createdAt.startsWith("2026-12"))) await say("dt1", `DUYỆT ẢNH ${p.id}`);
  assert.equal(an.level, "elite");
  assert.match(inbox.ctv1.at(-2), /lên hạng M3[\s\S]*duyệt muộn/);
});

test("ảnh: CTV chưa có hạng được nhắc lên M1; ảnh trong phiên VÀO chuyển cho người kia", async () => {
  const { store, say, last, images } = levelSetup();
  await say("moi", "ĐK D1-111 Lê Mới 0901999111");
  // chưa có hạng vẫn gửi được ảnh training và tin đăng (điều kiện lên M1); khách tham quan thì từ M1
  await say("moi", "khách tham quan Trần Tâm 0911222333", PNG);
  assert.match(last("moi"), /tính từ hạng M1/);
  assert.equal(store.db.proofs.length, 0);
  await say("moi", "", PNG);
  await say("moi", "", PNG);
  assert.deepEqual(store.db.proofs.map((p) => p.kind), ["training", "post"]);
  await say("dt1", "duyệt tất cả");
  const moi = store.member("t:moi");
  assert.equal(moi.level, null, "có ảnh mà chưa qua bài thì chưa lên M1");
  await say("moi", "làm bài");
  for (let i = 0; i < 5; i++) await say("moi", letterOf(last("moi"), "Đúng"));
  assert.equal(moi.level, "connector", "qua bài là đủ 3 việc, lên M1 ngay");
  store.db.proofs.length = 0;
  await say("dt1", "VÀO An");
  await say("ctv1", "khách gửi ảnh nhà", PNG);
  assert.match(images.dt1.at(-1).caption, /💬 Nguyễn Văn An gửi ảnh: khách gửi ảnh nhà/);
  assert.equal(store.db.proofs.length, 0, "ảnh trong phiên trò chuyện không tính là ảnh xét hạng");
});

// ---------- trang admin ----------
import express from "express";
import { mountAdmin, classify } from "../src/admin.js";
async function adminServer(s, password = "") {
  const app = express();
  mountAdmin(app, { store: s.store, chatlog: s.chatlog, invites: s.invites, core: s.core, publicUrl: "https://moi.test", password, logger: { log() {} } });
  const server = await new Promise((ok) => { const sv = app.listen(0, "127.0.0.1", () => ok(sv)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test("trang admin: đội, CTV vào qua người hỗ trợ nào, hội thoại AI và người hỗ trợ ↔ CTV; không lộ mã admin", async () => {
  const s = setup();
  const { core, say, store } = s;
  core.seedDemo("t");
  await say("admin", "ADMIN secret");
  await say("moi", "ĐK D1-111 Lê Văn Mới 0901999888");
  await say("moi", "hoa hồng CTV được chi mấy đợt");
  await say("dt1", "VÀO Mới");
  await say("moi", "dạ em chào chị");
  await say("dt1", "mai em lên văn phòng nhé");
  await say("dt1", "RA");
  await say("dt1", "NHẮN Mới nhớ gửi ảnh khách");
  const { server, base } = await adminServer(s);
  try {
    const o = await (await fetch(`${base}/api/admin/overview`)).json();
    const t1 = o.teams.find((t) => t.code === "D1-111");
    assert.equal(t1.leader.name, "Trần Thị Lan");
    const moi = t1.ctvs.find((c) => c.name === "Lê Văn Mới");
    assert.equal(moi.via, "code");
    assert.equal(moi.joinedLeader, "Trần Thị Lan");
    assert.ok(moi.joinedAt);
    const c = await (await fetch(`${base}/api/admin/chat?key=${encodeURIComponent(moi.key)}`)).json();
    const types = c.messages.map((m) => m.type);
    assert.ok(types.includes("ctv_to_ai") && types.includes("ai"), "có hỏi đáp với AI");
    const toLeader = c.messages.find((m) => m.type === "ctv_to_leader");
    assert.equal(toLeader.text, "dạ em chào chị");
    assert.ok(c.messages.some((m) => m.type === "leader_to_ctv" && /mai em lên văn phòng/.test(m.text)));
    assert.ok(c.messages.some((m) => m.type === "leader_to_ctv" && /nhớ gửi ảnh khách/.test(m.text)));
    // nhật ký người hỗ trợ: tin gõ trong phiên VÀO là gửi CTV
    const l = await (await fetch(`${base}/api/admin/chat?key=${encodeURIComponent(t1.leader.key)}`)).json();
    assert.ok(l.messages.some((m) => m.type === "leader_to_ctv" && m.text === "mai em lên văn phòng nhé"));
    // mã admin không nằm trong nhật ký
    const a = await (await fetch(`${base}/api/admin/chat?key=${encodeURIComponent(store.member("t:admin").key)}`)).json();
    assert.ok(a.messages.every((m) => !m.text.includes("secret")));
    assert.ok(fs.readdirSync(path.join(s.dir, "chatlog")).every((f) => !fs.readFileSync(path.join(s.dir, "chatlog", f), "utf8").includes("ADMIN secret")));
    const html = await (await fetch(`${base}/admin`)).text();
    assert.match(html, /Quản trị AI Zalo/);
    // đi qua Cloudflare (có header) mà chưa đặt mật khẩu thì chặn
    assert.equal((await fetch(`${base}/api/admin/overview`, { headers: { "cf-connecting-ip": "1.2.3.4" } })).status, 403);
  } finally {
    server.close();
  }
});

test("trang admin: đặt mật khẩu thì phải đăng nhập", async () => {
  const s = setup();
  s.core.seedDemo("t");
  const { server, base } = await adminServer(s, "mat-khau-dai");
  try {
    assert.equal((await fetch(`${base}/api/admin/overview`)).status, 401);
    const bad = Buffer.from("admin:sai").toString("base64");
    assert.equal((await fetch(`${base}/api/admin/overview`, { headers: { authorization: `Basic ${bad}` } })).status, 401);
    const ok = Buffer.from("admin:mat-khau-dai").toString("base64");
    assert.equal((await fetch(`${base}/api/admin/overview`, { headers: { authorization: `Basic ${ok}`, "cf-connecting-ip": "1.2.3.4" } })).status, 200);
  } finally {
    server.close();
  }
  assert.equal(classify({ d: "note", x: "💬 Người hỗ trợ Lan: hi" }, "ctv"), "leader_to_ctv");
  assert.equal(classify({ d: "note", x: "⏰ BK1 sắp hết hạn" }, "ctv"), "system");
});

test("trang admin: xoá hội thoại / xoá tài khoản thử, lưu bản sao, căn trở lại giỏ hàng", async () => {
  const s = setup();
  const { core, say, store, dir } = s;
  core.seedDemo("t");
  await say("ctv1", "GIU B06 Khách Thử 0933000111");
  assert.equal(store.unit("B06").status, "held");
  await say("ctv1", "hoa hồng CTV được chi mấy đợt");
  const { server, base } = await adminServer(s);
  const post = (p) => fetch(`${base}${p}`, { method: "POST", headers: { "X-Admin": "1" } });
  try {
    // thiếu header xác nhận thì không xoá
    assert.equal((await fetch(`${base}/api/admin/clear-chat?key=t:ctv1`, { method: "POST" })).status, 400);
    let r = await (await post("/api/admin/clear-chat?key=t:ctv1")).json();
    assert.ok(r.ok && r.removed > 0);
    assert.equal(s.chatlog.recent("t:ctv1").length, 0);
    assert.ok(store.member("t:ctv1"), "xoá hội thoại vẫn giữ tài khoản");
    // người hỗ trợ còn CTV thì không xoá được
    r = await (await post("/api/admin/remove-member?key=t:dt1")).json();
    assert.match(r.error, /còn \d+ NMG/);
    r = await (await post("/api/admin/remove-member?key=t:ctv1")).json();
    assert.ok(r.ok);
    assert.equal(store.member("t:ctv1"), undefined);
    assert.equal(store.unit("B06").status, "available");
    assert.ok(!store.db.bookings.some((b) => b.ctvKey === "t:ctv1"));
    assert.ok(fs.readdirSync(path.join(dir, "deleted")).some((f) => f.includes("tai-khoan")));
    // đăng ký lại từ đầu được
    await say("ctv1", "ĐK D1-111 Nguyễn Văn An 0901000001");
    assert.match((s.inbox.ctv1 || []).at(-1), /trở thành NMG chính thức/);
  } finally {
    server.close();
  }
});

test("tách câu trả lời dài thành nhiều tin ngắn; danh sách và tin người viết giữ nguyên", async () => {
  assert.deepEqual(splitMessage("Dạ chào anh.\n\nCăn A-05 còn trống ạ, giá 3,14 tỷ.\n\nAnh cần em giữ cho khách không ạ?"), [
    "Dạ chào anh.\nCăn A-05 còn trống ạ, giá 3,14 tỷ.", // đoạn quá ngắn gộp với đoạn sau
    "Anh cần em giữ cho khách không ạ?",
  ]);
  assert.deepEqual(splitMessage("Còn 2 lô hướng Nam:\n\n• A-12: 2,45 tỷ\n• C-02: 2,67 tỷ"), ["Còn 2 lô hướng Nam:\n• A-12: 2,45 tỷ\n• C-02: 2,67 tỷ"]);
  assert.equal(splitMessage("một\n\nhai hai hai hai hai hai hai hai hai\n\nba ba ba ba ba ba ba ba ba ba\n\nbốn bốn bốn bốn bốn bốn bốn\n\nnăm năm năm năm năm năm năm năm").length, 4);

  const s = setup();
  const inbox = {};
  const adapters = { t: { sendUser: async (id, x) => (inbox[id] ||= []).push(x) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, splitReplies: true, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  core.seedDemo("t");
  await say("moi", "ĐK D1-111 Lê Văn Mới 0901999888");
  assert.ok(inbox.moi.length >= 2, "lời chào đăng ký tách thành nhiều tin");
  assert.match(inbox.moi[0], /trở thành NMG chính thức/);
  assert.match(inbox.moi.join(" "), /hạng M1/);
  const n = (inbox.ctv1 || []).length;
  await say("dt1", "NHẮN An dòng một\n\ndòng hai");
  assert.equal(inbox.ctv1.length, n + 1, "tin người hỗ trợ viết giữ nguyên một tin");
});

test("mã QR & hiệu quả: lượt quét -> đăng ký qua QR -> các hạng; TKQR có hạng", async () => {
  const s = setup();
  const { core, say, store, invites } = s;
  core.seedDemo("t");
  const team = store.teamByCode("D1-111");
  const v1 = invites.visit(team, "may-1");
  const v2 = invites.visit(team, "may-2");
  invites.visit(team, "may-2");
  await say("q1", `ĐK D1-111 ${v1} Lê Một 0901000111`);
  await say("q2", `ĐK D1-111 ${v2} Lê Hai 0901000222`);
  Object.assign(store.member("t:q2"), { level: "partner" });
  const { server, base } = await adminServer(s);
  try {
    const d = await (await fetch(`${base}/api/admin/qr?days=all`)).json();
    const f = d.teams.find((x) => x.code === "D1-111").funnel;
    assert.equal(f.opens, 3);
    assert.equal(f.devices, 2);
    assert.equal(f.registered, 2);
    assert.equal(f.connectorUp, 2); // không có bài kiểm tra -> đăng ký xong là M1; q2 là M2
    assert.equal(f.partnerUp, 1);
    assert.equal(f.elite, 0);
    assert.equal(f.recent.length, 2);
    const png = await fetch(`${base}/api/admin/qr.png?team=D1-111`);
    assert.equal(png.headers.get("content-type"), "image/png");
    const html = await (await fetch(`${base}/admin`)).text();
    assert.match(html, /id="p-qr"/);
  } finally {
    server.close();
  }
  await say("dt1", "TKQR");
  assert.match((s.inbox.dt1 || []).at(-1), /M1 trở lên 2 \(100%\), M2 trở lên 1, M3 0/);
});

test("người hỗ trợ gõ tắt DUYỆT A2 / TỪ CHỐI A2 <lý do> (không có chữ ảnh) vẫn duyệt ảnh", async () => {
  const { store, say, last } = levelSetup();
  const PNG2 = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]), mime: "image/png" };
  await say("ctv1", "training", PNG2);
  const id = store.db.proofs.at(-1).id;
  await say("dt1", `Duyệt ${id}`);
  assert.match(last("dt1"), /Đã duyệt ảnh tham gia training của Nguyễn Văn An/);
  await say("ctv4", "training", PNG2);
  const id2 = store.db.proofs.at(-1).id;
  await say("dt1", `từ chối ${id2} ảnh mờ`);
  assert.match(last("dt1"), /Đã từ chối ảnh tham gia training của Võ Thị Bích/);
  assert.equal(store.db.proofs.find((p) => p.id === id2).reviewNote, "ảnh mờ");
});

test("người hỗ trợ duyệt ảnh bằng câu tự nhiên: AI hỏi lại, trả lời CÓ mới duyệt", async () => {
  const { store, say, last } = levelSetup();
  const PNG3 = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 7]), mime: "image/png" };
  await say("ctv1", "training", PNG3);
  const id = store.db.proofs.at(-1).id;
  await say("dt1", "ok ảnh của An được rồi em, duyệt giúp chị");
  assert.match(last("dt1"), /Duyệt ảnh tham gia training của NMG Nguyễn Văn An[\s\S]*Em duyệt luôn nha/);
  assert.equal(store.db.proofs.find((p) => p.id === id).status, "pending", "chưa duyệt khi chưa xác nhận");
  await say("dt1", "có");
  assert.match(last("dt1"), /Đã duyệt ảnh tham gia training của Nguyễn Văn An/);
  assert.equal(store.db.proofs.find((p) => p.id === id).status, "approved");
  // CTV không dùng được câu duyệt ảnh
  await say("ctv4", "", PNG3);
  await say("ctv4", "duyệt ảnh của em đi");
  assert.equal(store.db.proofs.at(-1).status, "pending");
});

test("lệnh LÀM BÀI: gõ hoa, thường, có dấu hay không dấu đều chạy", async () => {
  for (const cmd of ["làm bài", "LÀM BÀI", "lam bai", "Làm Bài"]) {
    const { core, say, last, dir } = setup();
    core.seedDemo("t");
    writeQuizBank(dir);
    await say("moi", "ĐK D1-111 Lê Mới 0901999111");
    await say("moi", cmd);
    assert.match(last("moi"), /bắt đầu bài cơ bản 5 câu[\s\S]*Câu 1\/5/, cmd);
  }
});

test("xác nhận huỷ booking: hỏi rõ CÓ / KHÔNG, trả lời 'huỷ' là đồng ý huỷ, 'không' là giữ lại", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv4", "GIU C05 Phạm D 0922333444");
  const bk = store.db.bookings.at(-1).id;
  await say("ctv4", `huỷ ${bk} giúp em`);
  assert.match(last("ctv4"), /Em huỷ luôn nha anh\/chị\?$/);
  await say("ctv4", "không");
  assert.equal(store.booking(bk).status, "holding");
  await say("ctv4", `huỷ ${bk} giúp em`);
  await say("ctv4", "huỷ");
  assert.equal(store.booking(bk).status, "cancelled");
  assert.match(last("ctv4"), /đã huỷ booking/);
});

test("người hỗ trợ gõ NH / NÂNG HẠNG / LB: nói rõ hạng chỉ dành cho CTV, không bảo gõ tiếp", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  for (const t of ["nh", "nâng hạng", "LB"]) {
    await say("dt1", t);
    assert.match(last("dt1"), /chỉ dành cho NMG[\s\S]*hỏi em nhé/);
    await say("dt1", "DS");
  }
});

test("ảnh chờ duyệt quá 30 phút: nhắc người hỗ trợ một lần, ảnh đã duyệt thì không nhắc", async () => {
  const { store, core, say, last, inbox, nowRef } = levelSetup();
  const PNG6 = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 6]), mime: "image/png" };
  await say("ctv1", "ảnh training", PNG6);
  const a = store.db.proofs.at(-1);
  await say("ctv4", "ảnh training", PNG6);
  const b = store.db.proofs.at(-1);
  await say("dt1", `DUYET ANH ${b.id}`); // ảnh của Bích đã duyệt
  const n0 = (inbox.dt1 || []).length;
  // chưa đủ 30 phút: chưa nhắc
  nowRef.t += 29 * 60000;
  assert.equal(await core.remindPendingProofs(30 * 60000), 0);
  assert.equal((inbox.dt1 || []).length, n0);
  // quá 30 phút: nhắc đúng ảnh còn chờ, kèm lệnh duyệt
  nowRef.t += 2 * 60000;
  assert.equal(await core.remindPendingProofs(30 * 60000), 1);
  assert.match(last("dt1"), new RegExp(`^⏰ Nhắc duyệt ảnh: 1 ảnh NMG gửi đã hơn 30 phút[\\s\\S]*Nguyễn Văn An[\\s\\S]*nhắn duyệt`));
  assert.doesNotMatch(last("dt1"), /Bích/);
  // không nhắc lần hai
  nowRef.t += 60 * 60000;
  assert.equal(await core.remindPendingProofs(30 * 60000), 0);
});

test("đủ điều kiện nhờ ảnh vừa duyệt: CTV nhận một tin báo đủ điều kiện, không nhận tin 'chưa được duyệt'; hết suất thì chờ", async () => {
  const { store, say, last, inbox, nowRef } = levelSetup();
  const an = store.member("t:ctv1");
  Object.assign(an, { advancedPassedAt: "2026-11-01T00:00:00Z" });
  okProof(store, an, "post", nowRef.t);
  for (const ph of ["0911222333", "0911222444"]) store.db.leads.push({ id: ph, memberKey: an.key, name: "K", phone: ph, source: "self", createdAt: new Date(nowRef.t).toISOString() });
  await say("ctv1", "", PNG);
  const before = inbox.ctv1.length;
  await say("dt1", `Duyệt ${store.db.proofs.at(-1).id}`);
  const got = inbox.ctv1.slice(before);
  assert.equal(got.length, 1);
  assert.match(got[0], /đủ điều kiện lên M2/);
  // qua tuần mới vẫn còn trong danh sách chờ; đủ 65 M2 thì chưa duyệt thêm được
  nowRef.t += 20 * 86400000;
  for (let i = 0; i < 65; i++) store.db.members.push({ key: `t:p${i}`, no: 1000 + i, channel: "t", userId: `p${i}`, name: "P", role: "ctv", teamId: "T2", status: "active", level: "partner" });
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.match(last("dt1"), /M2 đã đủ 65 người/);
  assert.equal(an.level, "connector");
  store.db.members.at(-1).status = "rejected";
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.equal(an.level, "partner");
});

test("hỏi 'lên M3 được gì' là hỏi quyền lợi (cho AI trả lời), 'lên M3 cần gì' mới là tiến độ", async () => {
  const { store, say, last } = levelSetup();
  Object.assign(store.member("t:ctv1"), { level: "partner" });
  await say("ctv1", "lên partner thì làm sao em");
  assert.match(last("ctv1"), /Hạng hiện tại/);
  await say("ctv1", "lên elite thì được thêm gì em?");
  assert.doesNotMatch(last("ctv1"), /Hạng hiện tại/);
});

test("kiểu chữ: tên hạng to/đậm/màu cho kênh hỗ trợ; kênh khác và nhật ký không có dấu đánh", async () => {
  const { parseRich, stripRich } = await import("../src/rich.js");
  const r = parseRich("[[b,big,green]]Ny’ah hạng M1[[/]]\n[[b]]Quyền lợi:[[/]]\n- A");
  assert.equal(r.text, "Ny’ah hạng M1\nQuyền lợi:\n- A");
  assert.deepEqual(r.styles.map((x) => x.st), ["b", "f_18", "c_15a85f", "b"]);
  assert.deepEqual(r.styles[3], { start: 14, len: 10, st: "b" });
  assert.equal(stripRich("x [[i]]y[[/]] z"), "x y z");

  // kênh có rich: nhận dấu đánh; nhật ký lưu chữ trơn
  const s = setup();
  writeFullBank(s.dir);
  const quiz = createQuiz({ file: path.join(s.dir, "quiz.json"), store: s.store, logger: { error() {} } });
  const inbox = {};
  const adapters = { t: { rich: true, sendUser: async (id, x) => (inbox[id] ||= []).push(x) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, quiz, chatlog: s.chatlog, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  core.seedDemo("t");
  await say("moi", "ĐK D1-111 Lê Mới 0901999111");
  await say("moi", "làm bài");
  for (const k of ["training", "post"]) okProof(s.store, s.store.member("t:moi"), k, Date.now());
  for (let i = 0; i < 5; i++) await say("moi", letterOf(inbox.moi.at(-1), "Đúng"));
  assert.match(inbox.moi.at(-2), /^\[\[b,big,green\]\]🥉 NMG M1 – Villa Ny’ah\[\[\/\]\]/);
  assert.match(inbox.moi.at(-1), /^\[\[b,orange\]\]⏭ Hạng tiếp theo/);
  assert.ok(s.chatlog.recent(s.store.member("t:moi").key, 50).every((e) => !e.x.includes("[[")));
});

test("tin quyền lợi kiểu A (tắt tin hạng tiếp theo): chỉ còn chúc mừng + quyền lợi", async () => {
  const s = setup();
  writeFullBank(s.dir);
  const quiz = createQuiz({ file: path.join(s.dir, "quiz.json"), store: s.store, logger: { error() {} } });
  const inbox = {};
  const adapters = { t: { sendUser: async (id, x) => (inbox[id] ||= []).push(x) } };
  const ai = createAI({ knowledgeDir: path.join(root, "test", "knowledge"), mode: "offline", logger: { log() {}, error() {} } });
  const core = createCore({ store: s.store, ai, adapters, quiz, nextTierTeaser: false, logger: { warn() {}, error() {}, log() {} } });
  const say = (u, text) => core.handle({ channel: "t", userId: u, displayName: u, text, reply: (x) => adapters.t.sendUser(u, x) });
  core.seedDemo("t");
  await say("moi", "ĐK D1-111 Lê Mới 0901999111");
  await say("moi", "làm bài");
  for (const k of ["training", "post"]) okProof(s.store, s.store.member("t:moi"), k, Date.now());
  for (let i = 0; i < 5; i++) await say("moi", letterOf(inbox.moi.at(-1), "Đúng"));
  assert.match(inbox.moi.at(-1), /^🥉 NMG M1/);
  assert.match(inbox.moi.at(-2), /chúc mừng anh\/chị!/);
});

test("người hỗ trợ DUYỆT TẤT CẢ: duyệt một lần mọi ảnh đang chờ, đủ điều kiện M3 thì báo duyệt lên hạng", async () => {
  const { store, say, last, inbox, pass, nowRef } = levelSetup();
  const an = store.member("t:ctv1");
  Object.assign(an, { level: "partner", advancedPassedAt: "2026-11-01T00:00:00Z" });
  await say("ctv1", "làm bài");
  await pass("ctv1"); // qua bài chuyên sâu
  okProof(store, an, "visit", nowRef.t, 2);
  const PNG5 = { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 5]), mime: "image/png" };
  for (let i = 1; i <= 4; i++) await say("ctv1", `bài viết tuần ${i}`, PNG5);
  await say("ctv4", "", PNG5); // ảnh training của Bích cũng đang chờ
  await say("dt2", "duyệt tất cả");
  assert.match(last("dt2"), /Không có ảnh nào đang chờ/); // đội khác
  await say("dt1", "Duyệt tất cả");
  assert.match(inbox.dt1.at(-2), /^✅ Đã duyệt 5 ảnh\n[\s\S]*Nguyễn Văn An: 4 ảnh[\s\S]*Võ Thị Bích/);
  assert.match(last("dt1"), /Nguyễn Văn An đủ điều kiện lên M3/);
  await say("dt1", `LÊN HẠNG ${an.no}`);
  assert.equal(an.level, "elite");
  assert.ok(store.db.proofs.every((p) => p.status === "approved"));
  // lên hạng: CTV nhận thẳng tin chúc mừng, không có tin "đã duyệt" trước đó
  assert.ok(!inbox.ctv1.some((x) => /Người hỗ trợ đã duyệt 4 ảnh/.test(x)));
  assert.ok(inbox.ctv1.some((x) => /^🎉 Dạ chúc mừng/.test(x)));
  assert.match(last("ctv1"), /^🥇 NMG M3/);
  // Bích chưa lên hạng: vẫn nhận tin đã duyệt kèm tiến độ
  assert.ok(inbox.ctv4.some((x) => /Người hỗ trợ đã duyệt 1 ảnh/.test(x)));
  await say("dt1", "duyệt hết");
  assert.match(last("dt1"), /Không có ảnh nào đang chờ/);
});

test("mỗi căn tối đa 3 CTV giữ chỗ; cọc được xác nhận trước thì các lượt khác tự huỷ", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "GIU B06 Khách Một 0933000001");
  assert.match(last("ctv1"), /đã giữ căn B06/);
  await say("ctv4", "GIU B06 Khách Hai 0933000002");
  assert.match(last("ctv4"), /lượt giữ thứ 2\/3/);
  assert.match(last("dt1"), /Lượt 2\/3/);
  await say("ctv4", "GIU B06 Khách Ba 0933000003");
  assert.match(last("ctv4"), /đang giữ căn B06 rồi/); // một NMG chỉ một lượt mỗi căn
  await say("ctv5", "GIU B06 Khách Một 0933000001");
  assert.match(last("ctv5"), /khách 0933000001 đang được giữ căn B06 rồi/);
  await say("ctv5", "GIU B06 Khách Ba 0933000003");
  assert.match(last("ctv5"), /lượt giữ thứ 3\/3/);
  await say("ctv2", "GIU B06 Khách Bốn 0933000004");
  assert.match(last("ctv2"), /đã đủ 3 lượt giữ chỗ/);
  await say("ctv2", "CAN B06");
  assert.match(last("ctv2"), /đang giữ \(3\/3 lượt giữ\)/);
  // cọc của Bích được xác nhận trước -> lượt của An và Cường tự huỷ
  const bk = store.db.bookings.find((b) => b.unitCode === "B06" && b.ctvKey === "t:ctv4");
  await say("ctv4", `CỌC ${bk.id}`);
  await say("admin", `XNCOC ${bk.id}`);
  assert.equal(store.unit("B06").status, "deposited");
  const others = store.db.bookings.filter((b) => b.unitCode === "B06" && b !== bk);
  assert.ok(others.every((b) => b.status === "cancelled"));
  assert.match(last("ctv1"), /căn B06 đã có khách khác được xác nhận cọc/);
  assert.match(last("ctv5"), /tự huỷ/);
});

test("trang admin: thẻ Booking gom theo căn, có số lượt giữ và trạng thái", async () => {
  const s = setup();
  s.core.seedDemo("t");
  await s.say("ctv1", "GIU B06 Khách Một 0933000001");
  await s.say("ctv4", "GIU B06 Khách Hai 0933000002");
  const { server, base } = await adminServer(s);
  try {
    const d = await (await fetch(`${base}/api/admin/bookings`)).json();
    const b06 = d.units.find((u) => u.code === "B06");
    assert.equal(b06.holding, 2);
    assert.deepEqual(b06.bookings.map((b) => b.ctv.name), ["Nguyễn Văn An", "Võ Thị Bích"]);
    assert.deepEqual(b06.bookings.map((b) => b.position), [1, 2]);
    assert.ok(d.stats.holding >= 2);
    assert.match(await (await fetch(`${base}/admin`)).text(), /id="p-bk"/);
  } finally {
    server.close();
  }
});

test("trang admin: nhập giỏ hàng (dự án, căn, dán từ Excel); dự án tạm ngừng thì không giữ chỗ được", async () => {
  const s = setup();
  s.core.seedDemo("t");
  const { server, base } = await adminServer(s);
  const post = (p, body) => fetch(`${base}/api/admin/catalog/${p}`, { method: "POST", headers: { "X-Admin": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    // thiếu header xác nhận thì không lưu
    assert.equal((await fetch(`${base}/api/admin/catalog/project`, { method: "POST", body: "{}" })).status, 400);
    let r = await (await post("project", { name: "Sky Garden", commissionRate: "2,5", holdHours: 48, deposit: "50 triệu", bankName: "VCB", bankAccount: "0000111122", bankHolder: "CTY X" })).json();
    const pid = r.result.id;
    const p = s.store.db.projects.find((x) => x.id === pid);
    assert.equal(p.deposit, 50_000_000);
    assert.equal(p.commissionRate, 2.5);
    r = await (await post("unit", { projectId: pid, code: "sg-01", block: "Tháp A", kind: "2PN", area: "68,5", direction: "Đông", price: "3,2 tỷ" })).json();
    assert.equal(r.result.code, "SG-01");
    assert.equal(s.store.unit("SG-01").price, 3_200_000_000);
    r = await (await post("import", { projectId: pid, text: "Mã\tKhu\tLoại\tDT\tHướng\tGiá\nSG-02\tTháp A\t3PN\t90\tNam\t4.150.000.000\nSG-01;Tháp A;2PN;68,5;Đông;3150 triệu\nSG-03;thiếu cột" })).json();
    assert.deepEqual([r.result.added, r.result.updated, r.result.errors.length], [1, 1, 1]);
    assert.equal(s.store.unit("SG-01").price, 3_150_000_000);
    assert.equal(s.store.unit("SG-02").price, 4_150_000_000);
    // CTV giữ được căn mới
    await s.say("ctv1", "GIU SG-02 Khách Một 0933000001");
    assert.match(s.last("ctv1"), /đã giữ căn SG-02/);
    // căn đang có booking thì không xoá
    assert.equal((await post("unit-delete", { code: "SG-02" })).status, 400);
    assert.equal((await post("unit-delete", { code: "SG-01" })).status, 200);
    assert.equal(s.store.unit("SG-01"), undefined);
    // tạm ngừng dự án: không hiện, không giữ chỗ
    await post("project", { id: pid, name: "Sky Garden", status: "closed" });
    await s.say("ctv4", "GIU SG-02 Khách Hai 0933000002");
    assert.match(s.last("ctv4"), /tạm ngừng nhận giữ chỗ/);
    const cat = await (await fetch(`${base}/api/admin/catalog`)).json();
    assert.equal(cat.units.find((u) => u.code === "SG-02").status, "held");
    assert.match(await (await fetch(`${base}/admin`)).text(), /id="p-cart"/);
  } finally {
    server.close();
  }
});

test("giỏ hàng: chuyển từ web app sang tự nhập thì thôi đồng bộ, lượt giữ bên web app không còn tính", async () => {
  const s = setup();
  s.core.seedDemo("t");
  const u = s.store.db.units[0];
  u.webStatus = "held";
  s.store.db.units[1].webStatus = "deposited";
  await s.core.catalogAdmin.own();
  assert.equal(s.store.db.catalogOwned, true);
  assert.equal(u.webStatus, undefined);
  assert.equal(s.store.db.units[1].webStatus, "sold");
  assert.equal(await s.core.syncCatalog(), null);
});

test("VietQR: mã QR chuyển cọc tạo trên máy, đúng chuẩn (CRC, ngân hàng, số tiền, nội dung)", async () => {
  const q = await import("../src/vietqr.js");
  assert.equal(q.crc16("123456789"), "29B1");
  assert.equal(q.bankBin("Vietcombank"), "970436");
  assert.equal(q.bankBin("Ngân hàng TMCP Đầu tư và Phát triển"), "970418");
  assert.equal(q.bankBin("ngân hàng lạ"), null);
  const s = q.vietqrPayload({ bin: "970418", account: "1234 5678 90", amount: 2000, note: "BK2 Thu Ngô" });
  assert.match(s, /^000201010212/);
  assert.match(s, /0006970418011012345678900208QRIBFTTA/);
  assert.match(s, /54042000/);
  assert.match(s, /0811BK2 THU NGO/);
  assert.equal(s.slice(-4), q.crc16(s.slice(0, -4)));
});

test("cọc riêng từng căn + gửi ảnh QR chuyển cọc qua Zalo khi giữ chỗ", async () => {
  const s = setup();
  s.core.seedDemo("t");
  const p = s.store.db.projects[0];
  p.deposit = 2000;
  p.bank = { name: "BIDV", account: "0000111122", holder: "CTY X" };
  const sent = [];
  s.core.adapters.t.sendImage = async (uid, img, cap) => sent.push({ uid, img, cap });
  const u = s.store.db.units.find((x) => x.status === "available" && x.projectId === p.id);
  await s.say("ctv1", `GIU ${u.code} Khách Một 0933000001`);
  assert.match(s.last("ctv1"), /chuyển cọc 2\.000đ/);
  const b = s.store.db.bookings.at(-1);
  assert.equal(b.deposit, 2000);
  assert.equal(sent.length, 1);
  assert.match(sent[0].cap, /Mã QR chuyển cọc 2\.000đ/);
  assert.ok(sent[0].img.data.length > 100 && sent[0].img.data[1] === 0x50); // PNG
  // căn có mức cọc riêng thì theo căn
  const u2 = s.store.db.units.find((x) => x.status === "available" && x.projectId === p.id && x !== u);
  s.core.catalogAdmin.upsertUnit({ ...u2, projectId: p.id, deposit: "50 triệu" });
  await s.say("ctv4", `CAN ${u2.code}`);
  assert.match(s.last("ctv4"), /Cọc giữ chỗ: 50 triệu/);
  await s.say("ctv4", `GIU ${u2.code} Khách Hai 0933000002`);
  assert.equal(s.store.db.bookings.at(-1).deposit, 50_000_000);
  // dự án chưa có tài khoản hợp lệ: không gửi QR, vẫn giữ chỗ bình thường
  p.bank = { name: "ngân hàng lạ", account: "123" };
  const u3 = s.store.db.units.find((x) => x.status === "available" && x.projectId === p.id);
  await s.say("ctv5", `GIU ${u3.code} Khách Ba 0933000003`);
  assert.match(s.last("ctv5"), /đã giữ căn/);
  assert.equal(sent.length, 2);
});

test("lệnh tắt 2 chữ cái cho CTV (NH, XA/XC); người hỗ trợ chỉ có TC <số>; admin không có lệnh tắt", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  const an = store.member("t:ctv1");
  await say("ctv1", "nh");
  assert.match(last("ctv1"), /^Hạng hiện tại của anh\/chị/);
  await say("ctv1", "XC");
  assert.equal(an.gender, "female");
  await say("ctv1", "xa");
  assert.equal(an.gender, "male");
  // người hỗ trợ: XA không phải lệnh của người hỗ trợ, không đổi cách gọi
  const dt = store.member("t:dt1");
  const g = dt.gender;
  await say("dt1", "XA");
  assert.equal(dt.gender, g);
  // người hỗ trợ: TC <số CTV> = mời CTV rời đội (lệnh tắt duy nhất của người hỗ trợ)
  const moi = store.db.members.find((m) => m.teamId === an.teamId && m.role === "ctv" && m !== an);
  await say("dt1", `TC ${moi.no}`);
  assert.match(last("dt1"), /Đã ngừng hỗ trợ .*/);
  assert.equal(moi.status, "rejected");
  // TC kèm mã ảnh không phải lệnh tắt (từ chối ảnh gõ đầy đủ TỪ CHỐI A2 <lý do>)
  const before = last("dt1");
  await say("dt1", "TC A2 mờ quá");
  assert.doesNotMatch(last("dt1"), /đã từ chối ảnh/i);
  assert.notEqual(last("dt1"), before);
  // admin gõ DB: không chạy đồng bộ, bot chỉ hiện bảng lệnh
  await say("admin", "ADMIN secret");
  await say("admin", "DB");
  assert.match(last("admin"), /^Anh\/chị cứ nhắn em bằng câu thường/);
});

test("CTV nói câu thường muốn xem: chạy luôn GIỎ / CĂN / BK, không bắt gõ lệnh", async () => {
  const { core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "anh muốn xem giỏ hàng");
  assert.match(last("ctv1"), /Giỏ hàng .*còn \d+\/\d+ căn nhận giữ chỗ|giỏ hàng \d+ dự án/);
  const giỏ = last("ctv1");
  await say("ctv1", "GIO");
  assert.equal(last("ctv1"), giỏ); // giống hệt gõ lệnh
  await say("ctv1", "cho anh xem giỏ hàng khu B");
  assert.match(last("ctv1"), /block B/);
  await say("ctv1", "căn B04 thế nào em");
  assert.match(last("ctv1"), /^Căn B04/);
  await say("ctv1", "xem booking của anh");
  assert.match(last("ctv1"), /booking của/);
  // có điều kiện lọc thì không chạy lệnh (để AI tự trả lời)
  await say("ctv1", "giỏ hàng còn căn nào hướng Nam dưới 3 tỷ");
  assert.doesNotMatch(last("ctv1"), /căn nhận giữ chỗ\.$/m);
});

test("GIỎ <tên dự án>: hiện căn của dự án đó; câu khác bắt đầu bằng giỏ thì không chạy nhầm", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  store.db.projects.push({ id: "P9", name: "Căn hộ mẫu Riverside", commissionRate: 2, holdHours: 24, deposit: 2000 });
  store.db.units.push({ code: "R-101", projectId: "P9", block: "Tháp T1", kind: "2PN", area: 70, direction: "Nam", price: 3e9, status: "available" });
  await say("ctv1", "GIỎ Riverside");
  assert.match(last("ctv1"), /^Giỏ hàng Căn hộ mẫu Riverside: còn 1\/1 căn[\s\S]*R-101/);
  await say("ctv1", "gio khu nhà phố mẫu");
  assert.match(last("ctv1"), /^Giỏ hàng Khu nhà phố Mẫu: còn \d+\/\d+ căn/);
  assert.doesNotMatch(last("ctv1"), /R-101/);
  await say("ctv1", "GIO B");
  assert.match(last("ctv1"), /block B/);
  // "giỏ hàng còn căn nào hướng Nam" không phải tên dự án -> không chạy GIỎ
  await say("ctv1", "giỏ hàng còn căn nào hướng Nam dưới 3 tỷ");
  assert.doesNotMatch(last("ctv1"), /^Giỏ hàng /);
});

test("giỏ hàng: căn trống lên trên, căn có booking xuống dưới nhưng vẫn hiện", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  await say("ctv1", "GIU B01 Khách Một 0933000001");
  await say("ctv4", "GIU B02 Khách Hai 0933000002");
  await say("ctv5", "GIU B02 Khách Ba 0933000003");
  await say("ctv1", "GIO B");
  const r = last("ctv1");
  const [top, bottom] = r.split(/Đã có booking \(\d+\):/);
  assert.ok(bottom, "có mục căn đã có booking");
  assert.doesNotMatch(top, /B01|B02/); // căn đã giữ không nằm trong phần căn trống
  assert.match(top, /B03/);
  assert.match(bottom, /B01[^\n]*đang giữ, còn 2\/3 lượt/);
  assert.match(bottom, /B02[^\n]*đang giữ, còn 1\/3 lượt/);
});

test("gộp tin nhắn liền nhau thành một câu hỏi cho AI; lệnh rõ ràng vẫn chạy ngay", async () => {
  const s = setup(undefined, { mergeMs: 60 });
  s.core.seedDemo("t");
  const asked = [];
  const answer = s.ai.answer;
  s.ai.answer = async (input) => (asked.push(input.text), answer(input));
  const p1 = s.say("ctv1", "căn nào còn trống giới thiệu a đi.");
  await new Promise((r) => setTimeout(r, 20));
  const p2 = s.say("ctv1", "để anh giới thiệu cho khách.");
  await Promise.all([p1, p2]);
  assert.deepEqual(asked, ["căn nào còn trống giới thiệu a đi.\nđể anh giới thiệu cho khách."]);
  // lệnh gõ đúng: chạy ngay, không chờ
  const t0 = Date.now();
  await s.say("ctv1", "GIO B");
  assert.ok(Date.now() - t0 < 50);
  assert.match(s.last("ctv1"), /block B/);
  // câu thường đang chờ rồi gõ lệnh: câu thường được trả lời trước
  const before = (s.inbox.ctv1 || []).length;
  const p3 = s.say("ctv1", "hoa hồng CTV được chi mấy đợt");
  await s.say("ctv1", "CAN B04");
  await p3;
  const after = s.inbox.ctv1.slice(before);
  assert.match(after.at(-1), /^Căn B04/);
  assert.equal(asked.at(-1), "hoa hồng CTV được chi mấy đợt");
});

test("đăng ký qua QR chưa có SĐT: xin SĐT, nhận SĐT rồi mới giới thiệu và gợi ý làm bài", async () => {
  const { store, core, say, last, dir, inbox } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  await say("qr1", "DK D1-111", "test ctv1");
  assert.equal(last("qr1"), "Dạ em chào anh/chị ctv1, chào mừng anh/chị đến với Villa Ny'ah.\nAnh/chị vui lòng ghi số điện thoại để hoàn tất quá trình đăng ký NMG.");
  const m = store.member("t:qr1");
  assert.equal(m.needPhone, true);
  // câu hỏi khác vẫn được trả lời, không bị chặn
  await say("qr1", "hoa hồng CTV được chi mấy đợt");
  assert.equal(m.needPhone, true);
  await say("qr1", "sđt của anh 0909 123 456");
  assert.equal(m.phone, "0909123456");
  assert.equal(m.needPhone, false);
  assert.match(last("qr1"), /^Chúc mừng anh\/chị ctv1 đã trở thành NMG chính thức của Villa Ny'ah!\n\n🎯 Bước đầu để lên M1 là 5 câu[\s\S]*Mình làm bài luôn nha anh\/chị\?$/);
  assert.match(last("dt1"), /bổ sung SĐT: 0909123456/);
  // gõ tắt LB (thường hay hoa) là bắt đầu bài 5 câu
  await say("qr1", "lb");
  assert.match(last("qr1"), /Câu 1\/5/);
  // đăng ký kèm SĐT: không hỏi SĐT, giới thiệu luôn
  await say("qr2", "DK D1-111 Lê Văn Hai 0901999777");
  assert.doesNotMatch(last("qr2"), /vui lòng ghi số điện thoại/);
  assert.match(last("qr2"), /^Dạ em chào anh\/chị Hai, chào mừng[^\n]*\nChúc mừng anh\/chị Hai đã trở thành NMG chính thức của Villa Ny'ah![\s\S]*Mình làm bài luôn nha/);
  // NMG không thấy tên đội, tên người hỗ trợ; người hỗ trợ và dữ liệu thì có
  await say("qr2", "TÔI");
  await say("qr2", "DK D1-111");
  assert.doesNotMatch(inbox.qr2.join("\n"), /Đội Quận 7|Trần Thị Lan/);
  assert.equal(store.member("t:qr2").joinedLeaderKey, "t:dt1");
});

test("đăng ký qua QR: Zalo cho xem số thì lưu luôn, không hỏi; Zalo giấu số thì hỏi như cũ", async () => {
  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  const phones = { qr3: "0912345678", qr4: "" };
  core.adapters.t.phone = async (uid) => phones[uid] ?? "";
  await say("qr3", "DK D1-111", "Zalo Có Số");
  const a = store.member("t:qr3");
  assert.equal(a.phone, "0912345678");
  assert.equal(a.phoneSource, "zalo");
  assert.ok(!a.needPhone);
  assert.doesNotMatch(last("qr3"), /vui lòng ghi số điện thoại/);
  assert.match(last("qr3"), /đã trở thành NMG chính thức của Villa Ny'ah![\s\S]*Mình làm bài luôn nha/);
  assert.match(last("dt1"), /📞 0912345678 \(lấy từ hồ sơ Zalo\)/);
  await say("qr4", "DK D1-111", "Zalo Giấu Số");
  assert.equal(store.member("t:qr4").needPhone, true);
  assert.match(last("qr4"), /vui lòng ghi số điện thoại để hoàn tất/);
});

test("cổng nội bộ: chỉ máy này mở được; điện thoại gửi tin ngân hàng và trang quản trị có mật khẩu thì cho qua", async () => {
  const { localGate } = await import("../src/local-gate.js");
  const call = (path, { ip = "127.0.0.1", opts = {}, ...h } = {}) => {
    let out = "qua";
    localGate(opts)({ path, socket: { remoteAddress: ip }, headers: { host: "localhost:3300", ...h } }, { status: (c) => ({ send: () => (out = c) }) }, () => {});
    return out;
  };
  for (const p of ["/", "/api/send", "/api/state", "/api/seed", "/admin"]) {
    assert.equal(call(p), "qua");
    assert.equal(call(p, { ip: "192.168.1.50", host: "192.168.1.12:3300" }), 403, p + " từ máy khác");
  }
  assert.equal(call("/api/send", { "cf-connecting-ip": "1.2.3.4" }), 403); // qua tunnel
  assert.equal(call("/api/seed", { origin: "https://trang-la.example" }), 403); // trang web lạ trên máy này
  assert.equal(call("/api/state", { host: "trang-la.example" }), 403);
  assert.equal(call("/api/send", { origin: "http://localhost:3300" }), "qua");
  assert.equal(call("/api/bank", { ip: "192.168.1.50", host: "192.168.1.12:3300" }), "qua");
  assert.equal(call("/admin", { ip: "192.168.1.50", host: "x", opts: { adminPassword: "mk" } }), "qua"); // admin.js hỏi mật khẩu
  assert.equal(call("/api/send", { ip: "192.168.1.50", host: "x", opts: { adminPassword: "mk" } }), 403);
});

test("sao lưu hằng ngày: mỗi ngày một bản, giữ số bản gần nhất, không chép phiên Zalo, file hỏng thì không lưu", async () => {
  const { dailyBackup } = await import("../src/backup.js");
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "aizalo-bk-"));
  assert.equal(dailyBackup({ dataDir }), null); // chưa có dữ liệu
  fs.writeFileSync(path.join(dataDir, "db.json"), '{"a":1}');
  fs.writeFileSync(path.join(dataDir, "zalo-credentials.json"), "{}");
  const t0 = Date.parse("2026-12-01T03:00:00Z");
  const dir = dailyBackup({ dataDir, keep: 3, now: t0 });
  assert.deepEqual(fs.readdirSync(dir), ["db.json"]);
  assert.equal(dailyBackup({ dataDir, keep: 3, now: t0 + 3600000 }), null); // cùng ngày
  fs.mkdirSync(path.join(dataDir, "sao-luu", "giu-lai"));
  for (let i = 1; i <= 4; i++) dailyBackup({ dataDir, keep: 3, now: t0 + i * 86400000 });
  assert.deepEqual(fs.readdirSync(path.join(dataDir, "sao-luu")).sort(), ["2026-12-03", "2026-12-04", "2026-12-05", "giu-lai"]);
  fs.writeFileSync(path.join(dataDir, "db.json"), '{"a":');
  assert.throws(() => dailyBackup({ dataDir, keep: 3, now: t0 + 6 * 86400000 }));
  assert.equal(fs.readdirSync(path.join(dataDir, "sao-luu")).length, 4);
});

test("dự án tạm ngừng: GIỎ, CĂN, GIỮ và phần giỏ hàng cho AI đều không còn; admin vẫn xem được căn", async () => {
  const { store, core, say, last } = setup();
  core.seedDemo("t");
  for (const p of store.db.projects) p.status = "closed";
  await say("ctv1", "GIO");
  assert.match(last("ctv1"), /chưa có căn nào/);
  await say("ctv1", "CAN B06");
  assert.match(last("ctv1"), /không thấy căn B06/);
  assert.doesNotMatch(last("ctv1"), /tỷ/);
  await say("ctv1", "GIU B06 Khách X 0933000111");
  assert.notEqual(store.unit("B06").status, "held");
  await say("admin", "ADMIN secret");
  await say("admin", "CAN B06");
  assert.match(last("admin"), /^Căn B06/);
});

test("tài liệu cho bot thật: không còn số liệu của dự án mẫu", () => {
  const dir = path.join(root, "knowledge");
  const all = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  assert.doesNotMatch(all, /số liệu giả|Khu nhà phố Mẫu|Riverside|An Phú/i);
  assert.match(all, /Villa Ny'ah/);
});

test("bộ câu hỏi Villa Ny'ah: 5 câu quy trình lên M1, 10 câu khó cho M2; câu cũ tắt chứ không mất", async () => {
  const { parseBank, mergeBank } = await import("../scripts/load-questions.js");
  const src = JSON.parse(fs.readFileSync(path.join(root, "quiz", "villa-nyah.json"), "utf8"));
  const added = parseBank(src);
  assert.equal(added.filter((q) => q.tier === "basic").length, 5);
  assert.equal(added.filter((q) => q.tier === "advanced").length, 10);
  assert.equal(src.du_phong.length, 15);
  const old = [
    { id: 1, tier: "basic", question: "cũ", options: ["a", "b", "c", "d"], correct: 1, active: true },
    { id: 30, tier: "expert", question: "chuyên sâu", options: ["a", "b", "c", "d"], correct: 1, active: true },
  ];
  const bank = mergeBank(mergeBank(old, added), added); // nạp hai lần không nhân đôi
  assert.equal(bank.length, 17);
  assert.equal(bank.find((q) => q.id === 1).active, false);
  assert.equal(bank.find((q) => q.id === 30).active, true);

  const { store, core, say, last, dir } = setup();
  core.seedDemo("t");
  fs.writeFileSync(path.join(dir, "quiz.json"), JSON.stringify(bank));
  await say("q1", "DK D1-111 Lê Một 0901999001");
  // đang làm dở theo bộ 10 câu cũ: bỏ lượt đó, làm lại theo 5 câu mới
  store.db.quizAttempts.push({ id: "BT0", memberKey: "t:q1", tier: "basic", ids: Array.from({ length: 10 }, (_, i) => 1001 + i), orders: {}, answers: [], createdAt: new Date().toISOString(), submittedAt: null });
  await say("q1", "LB");
  assert.match(last("q1"), /bài cơ bản 5 câu[\s\S]*Câu 1\/5/);
  // 5 câu nguyên văn Tablen: đúng thứ tự câu và đáp án, không xáo
  assert.match(last("q1"), /Câu 1\/5: Trong app, "giữ chỗ" một căn có nghĩa là gì\?\nA\. Căn được khoá tạm cho khách của bạn trong một số giờ để chờ chuyển cọc\nB\. Khách đã ký hợp đồng mua bán\nC\. /);
  assert.deepEqual(store.db.quizAttempts.at(-1).ids, [1001, 1002, 1003, 1004, 1005]);
  const right = new Map(added.map((q) => [q.question, q.options[q.correct]]));
  for (let i = 0; i < 5; i++) {
    const m = last("q1").match(/Câu \d+\/5: ([^\n]+)\n([\s\S]+)/);
    await say("q1", m[2].split("\n").find((l) => l.slice(3) === right.get(m[1]))[0]);
  }
  assert.ok(store.member("t:q1").basicPassedAt);
  assert.equal(store.member("t:q1").level, null, "còn thiếu huấn luyện và 1 tin đăng");
});

// ---------- cơ chế NMG: phí theo hạng, căn độc quyền, data 15 phút, thưởng 500k ----------
function nmgSetup() {
  const nowRef = { t: Date.parse("2026-12-21T02:00:00Z") };
  const s = levelSetup(nowRef);
  s.store.db.projects[0].nmg = true;
  const m = (id) => s.store.member("t:" + id);
  m("ctv1").level = "partner";
  m("ctv4").level = "connector";
  m("ctv5").level = "elite";
  const sell = async (uid, code, phone) => {
    await s.say(uid, `GIU ${code} Khách K ${phone}`);
    const b = s.store.db.bookings.at(-1);
    assert.equal(b.unitCode, code);
    await s.say(uid, `COC ${b.id}`);
    await s.say("admin", `XNCOC ${b.id}`);
    return b;
  };
  const fee = (b, kind) => s.store.db.commissions.find((c) => c.bookingId === b.id && (kind ? c.kind === kind : !c.kind));
  const price = (code) => s.store.unit(code).price;
  return { ...s, m, sell, fee, price };
}

test("NMG: phí theo hạng 2,5 / 2,5 / 3,5%; dự án khác vẫn theo % của dự án", async () => {
  const { store, say, last, sell, fee, price } = nmgSetup();
  for (const [uid, code, rate] of [["ctv4", "A01", 2.5], ["ctv1", "A02", 2.5], ["ctv5", "A04", 3.5]]) {
    const b = await sell(uid, code, "09112220" + code.slice(1));
    await say("admin", `BAN ${b.id}`);
    assert.equal(fee(b).rate, rate);
    assert.equal(fee(b).amount, Math.round((price(code) * rate) / 100));
    assert.equal(fee(b, "exclusive"), undefined);
  }
  await say("ctv5", "CAN B06");
  assert.match(last("ctv5"), /Hoa hồng 3,5%/);
  store.db.projects[0].nmg = false;
  await say("ctv5", "CAN B06");
  assert.match(last("ctv5"), /Hoa hồng 1,5%/);
});

test("NMG: giao căn độc quyền đúng người, đúng số căn; Villa Sông chỉ cho M3", async () => {
  const { store, say, last, m } = nmgSetup();
  store.unit("B06").kind = "Villa Sông";
  store.unit("B07").kind = "Biệt thự song lập"; // "song" ở đây không phải sông
  const give = async (code, uid, by = "dt1") => { await say(by, `ĐỘC QUYỀN ${code} ${m(uid).no}`); return last(by); };
  assert.match(await give("A01", "ctv4"), /chưa lên M2/);
  assert.match(await give("A01", "ctv1", "dt2"), /Không tìm thấy NMG/);
  assert.match(await give("B06", "ctv1"), /Villa Sông, chỉ giao độc quyền cho M3/);
  assert.match(await give("A01", "ctv1"), /Đã giao độc quyền căn A01/);
  assert.match(last("ctv1"), /độc quyền căn A01 đến 20\/01[\s\S]*0,5%[\s\S]*2 lượt/);
  assert.match(await give("A02", "ctv1"), /đang giữ độc quyền căn A01/);
  assert.match(await give("A01", "ctv5"), /đang giao độc quyền cho/);
  assert.match(await give("B07", "ctv5"), /Đã giao/);
  assert.match(await give("B06", "ctv5"), /Đã giao/); // M3 thêm 1 căn Villa Sông
  assert.match(await give("A02", "ctv5"), /đang giữ độc quyền căn B07/);
  await say("ctv1", "độc quyền");
  assert.match(last("ctv1"), /Căn A01 · đến 20\/01 · khách tham quan 0\/2/);
  await say("dt1", "THU HỒI A01");
  assert.match(last("dt1"), /xin lý do/);
  await say("dt1", "THU HỒI A01 không hỗ trợ CTV khác");
  assert.match(last("ctv1"), /A01 đã hết quyền độc quyền[\s\S]*không hỗ trợ NMG khác/);
  // rời đội thì trả căn
  await say("dt1", `TUCHOI ${m("ctv5").no}`);
  assert.ok(store.db.exclusives.every((x) => x.status !== "active"));
});

test("NMG: bán căn độc quyền, tự bán cộng 0,5%; người khác bán thì chủ rổ nhận 0,5%, không hỗ trợ thì admin quyết", async () => {
  const { store, say, last, m, sell, fee, price, inbox } = nmgSetup();
  await say("dt1", `ĐỘC QUYỀN A01 ${m("ctv1").no}`);
  const own = await sell("ctv1", "A01", "0911222001");
  await say("admin", `BAN ${own.id}`);
  assert.equal(fee(own).rate + fee(own, "exclusive").rate, 3); // M2 bán căn của mình: tổng 3%
  assert.equal(fee(own, "exclusive").rate, 0.5);
  assert.equal(fee(own, "exclusive").amount, Math.round(price("A01") * 0.005));
  assert.equal(store.db.exclusives[0].status, "sold");

  // M1 bán căn của M3
  await say("dt1", `ĐỘC QUYỀN A02 ${m("ctv5").no}`);
  const b = await sell("ctv4", "A02", "0911222002");
  const note = inbox.ctv5.find((x) => /🤝/.test(x));
  assert.match(note, /Võ Thị Bích[\s\S]*căn độc quyền A02/);
  assert.doesNotMatch(note, /0911222002|Khách K/, "không lộ khách của người bán cho chủ rổ");
  assert.match(last("ctv4"), /có hỗ trợ anh\/chị tư vấn căn A02 không/);
  await say("ctv4", `HỖ TRỢ ${b.id} KHÔNG`);
  assert.match(last("admin"), /không hỗ trợ khi bán căn độc quyền A02/);
  await say("admin", `BAN ${b.id}`);
  assert.equal(fee(b).ctvKey, m("ctv4").key);
  assert.equal(fee(b, "exclusive").ctvKey, m("ctv5").key);
  assert.equal(fee(b, "exclusive").status, "review");
  await say("admin", `TRAHH ${b.id}`);
  assert.equal(fee(b).status, "paid");
  assert.equal(fee(b, "exclusive").status, "review", "chi hoa hồng không chi luôn khoản đang chờ kiểm tra");
  await say("admin", `THU PHÍ ${b.id}`);
  assert.equal(fee(b, "exclusive").status, "revoked");
  await say("ctv5", "HH");
  assert.match(last("ctv5"), /Phí độc quyền · .* · đã thu hồi[\s\S]*Chờ chi: 0đ/);
});

test("NMG: độc quyền 30 ngày, thiếu 2 lượt khách thì tự về rổ chung, đủ thì gia hạn; căn đã cọc thì giữ nguyên", async () => {
  const { store, core, say, last, m, nowRef, sell } = nmgSetup();
  await say("dt1", `ĐỘC QUYỀN A01 ${m("ctv1").no}`);
  await say("dt1", `ĐỘC QUYỀN A02 ${m("ctv5").no}`);
  nowRef.t += 24 * 86400000;
  await core.nmgTick();
  assert.match(last("ctv1"), /A01 còn 6 ngày mà mới có 0\/2/);
  okProof(store, m("ctv5"), "visit", nowRef.t, 2);
  nowRef.t += 7 * 86400000;
  await core.nmgTick();
  assert.match(last("ctv1"), /A01 đã hết quyền độc quyền[\s\S]*0\/2 lượt khách/);
  assert.match(last("dt1"), /Căn A01 về rổ chung/);
  assert.match(last("ctv5"), /A02 thêm 30 ngày/);
  // có khách cọc: hết hạn cũng chưa thu
  await sell("ctv4", "A02", "0911222002");
  nowRef.t += 40 * 86400000;
  await core.nmgTick();
  assert.equal(store.db.exclusives.find((x) => x.unitCode === "A02").status, "active");
});

test("NMG: data quảng cáo chỉ cho M3, quá 15 phút tính lỡ, 3 lần liên tiếp thì khoá; máy chủ tắt không tính oan", async () => {
  const { store, core, say, last, m, nowRef, sell, fee } = nmgSetup();
  const run = async (min) => { for (let i = 0; i < min; i++) { nowRef.t += 60000; await core.nmgTick(); } };
  await core.nmgTick();
  await say("admin", `DATA ${m("ctv1").no} Khách X 0911000001`);
  assert.match(last("admin"), /chưa phải M3/);
  const elite = m("ctv5");
  let n = 1;
  const data = async () => { await say("admin", `DATA ${elite.no} Khách X 091100010${n++} hỏi Villa Sông`); return store.db.leads.at(-1); };
  const d1 = await data();
  assert.match(last("ctv5"), /Khách X – 0911000101[\s\S]*trong 15 phút, gọi xong nhắn em/);
  await run(10);
  await say("ctv5", "đã gọi d1");
  assert.match(last("ctv5"), /đúng hẹn/);
  assert.equal(d1.missed, undefined);
  // máy chủ tắt 1 giờ giữa chừng: không tính lỡ
  const d2 = await data();
  nowRef.t += 3600000;
  await core.nmgTick();
  assert.equal(d2.missed, undefined);
  await say("ctv5", "ĐÃ GỌI D2");
  for (let i = 1; i <= 3; i++) {
    await data();
    await run(16);
    assert.equal(elite.missedData, i);
  }
  assert.ok(elite.dataLocked);
  assert.match(last("ctv5"), /tạm ngưng giao data và khoá phí độc quyền/);
  await say("admin", `DATA ${elite.no} Khách Y 0911000999`);
  assert.match(last("admin"), /đang ngưng nhận data/);
  // đang khoá: phí độc quyền phải chờ admin
  await say("dt1", `ĐỘC QUYỀN A02 ${elite.no}`);
  const b = await sell("ctv4", "A02", "0911222002");
  await say("admin", `BAN ${b.id}`);
  assert.equal(fee(b, "exclusive").status, "review");
  await say("admin", `MỞ KHOÁ ${elite.no}`);
  assert.equal(elite.dataLocked, null);
  await say("admin", `TRẢ PHÍ ${b.id}`);
  assert.equal(fee(b, "exclusive").status, "pending");
});

test("NMG: ảnh check-in không còn thưởng (SSOT đã bỏ); xoá tài khoản thì gỡ hết", async () => {
  const { store, core, say, last, m, inbox } = nmgSetup();
  await say("ctv4", "đăng tin check-in kick-off", PNG);
  assert.equal(store.db.proofs.at(-1).kind, "post");
  await say("dt1", `DUYỆT ${store.db.proofs.at(-1).id}`);
  assert.ok(inbox.ctv4.every((x) => !/thưởng|500\.000/.test(x)));
  await say("ctv4", "KH Lê Bình 0911222444");
  // câu thường có chữ "kh", "hỗ trợ", "đã gọi" không bị hiểu nhầm là lệnh
  const n = store.db.leads.length;
  await say("ctv4", "kh Bình 0911222555 hỏi giá căn góc");
  await say("ctv4", "hỗ trợ em với");
  assert.equal(store.db.leads.length, n);
  core.removeMember(m("ctv4").key);
  assert.equal(store.db.leads.length, 0);
});

test("trang admin: thẻ NMG có suất từng hạng, tiến độ, căn độc quyền", async () => {
  const s = nmgSetup();
  await s.say("dt1", `ĐỘC QUYỀN A01 ${s.m("ctv1").no}`);
  const { server, base } = await adminServer(s);
  try {
    const d = await (await fetch(base + "/api/admin/nmg")).json();
    assert.deepEqual(d.quota.map((q) => [q.name, q.limit]), [["M1", 200], ["M2", 65], ["M3", 24]]);
    assert.equal(d.exclusives[0].unit, "A01");
    assert.equal(d.progress.find((p) => p.name === "Nguyễn Văn An").target, "M3");
  } finally {
    server.close();
  }
});

test("AI ghi khách quan tâm: câu trả lời vào lịch sử để câu sau không ghi lại", async () => {
  const { store } = nmgSetup();
  const sent = [];
  const ai = { answer: async () => ({ reply: "", action: { cmd: "KH", args: ["Lê", "Bình", "0911222444"] } }) };
  const core = createCore({ store, ai, adapters: { t: { sendUser: async (id, x) => sent.push([id, x]) } }, logger: { warn() {}, error() {}, log() {} } });
  await core.handle({ channel: "t", userId: "ctv4", displayName: "ctv4", text: "ghi giúp anh khách Bình", reply: (x) => sent.push(["ctv4", x]) });
  assert.equal(store.db.leads.length, 1);
  const h = store.db.history["t:ctv4"].at(-1);
  assert.equal(h.role, "assistant");
  assert.match(JSON.stringify(h), /đã ghi khách Lê Bình/);
});

test("lệnh không phân biệt chữ hoa / thường: thường có dấu, thường không dấu, hoa thường lẫn lộn", async () => {
  const { store, say, last, m, inbox } = nmgSetup();
  const b = () => store.db.bookings.at(-1).id.toLowerCase();
  const steps = [
    // đăng ký và học
    ["moi1", "đk d1-111 Lê Mới 0901999001", /trở thành NMG chính thức/],
    ["moi1", "làm bài", /Câu 1\/5/], ["moi1", "Dừng", /tạm dừng/], ["moi1", "lt", /Câu 1\/5/],
    ["ctv4", "nâng hạng", /Để lên M2/], ["ctv4", "Nang Hang", /Để lên M2/],
    ["ctv4", "Kh Trần Tâm 0911222333", /đã ghi khách Trần Tâm/], ["ctv4", "kh", /khách của anh\/chị/i],
    // giỏ hàng, giữ chỗ
    ["ctv4", "giỏ b", /Giỏ hàng/], ["ctv4", "căn a01", /Căn A01/],
    // độc quyền
    ["dt1", () => `độc quyền a01 ${m("ctv1").no}`, /Đã giao độc quyền căn A01/], ["dt1", "doc quyen", /đang giao độc quyền/], ["ctv1", "Độc Quyền", /Căn A01/],
    ["ctv4", "giữ a01 Nguyễn Khách 0933111222", null],
    ["ctv4", () => `cọc ${b()}`, /ghi nhận cọc/],
    ["admin", () => `xncoc ${b()}`, /Đã xác nhận cọc/],
    ["ctv4", () => `hỗ trợ ${b()} không`, /ghi nhận rồi/],
    ["admin", () => `ban ${b()}`, /Đã chốt bán/],
    ["admin", () => `trả phí ${b()}`, /Đã cho nhận phí/],
    ["admin", () => `trahh ${b()}`, /Đã ghi chi hoa hồng/],
    ["ctv4", "hh", /hoa hồng/i], ["ctv4", "bk", /Căn A01/],
    ["dt1", () => `độc quyền a02 ${m("ctv1").no}`, /Đã giao/], ["dt1", "thu hồi a02 không hỗ trợ", /Đã thu hồi/],
    // data
    ["admin", () => `data ${m("ctv5").no} Khách X 0911000001`, /Đã giao khách Khách X cho/], ["ctv5", "đã gọi d1", /đúng hẹn/],
    // người hỗ trợ, admin
    ["dt1", "lên hạng", /Toàn dự án/], ["dt1", "ds", /Võ Thị Bích/], ["dt1", "chờ", null], ["dt1", "ảnh", /ảnh/i], ["dt1", "mã", /anh\/chị giới thiệu/], ["dt1", "ch", /câu hỏi/],
    ["admin", "dsdoi", /Trần Thị Lan/], ["admin", "ch", /câu hỏi/],
  ];
  for (const [u, t, re] of steps) {
    const text = typeof t === "function" ? t() : t;
    const n = (inbox[u] || []).length;
    await say(u, text);
    const got = (inbox[u] || []).slice(n).join("\n");
    assert.ok(got, `"${text}" không có trả lời`);
    if (re) assert.match(got, re, `"${text}"`);
  }
  await say("ctv4", "Kick-Off", PNG);
  await say("dt1", `duyệt ảnh ${store.db.proofs.at(-1).id.toLowerCase()}`);
  assert.match(last("dt1"), /Đã duyệt ảnh/);
  await say("ctv4", "bài viết", PNG);
  await say("dt1", "duyệt tất cả");
  assert.match(inbox.dt1.join("\n"), /Đã duyệt 1 ảnh/);
  await say("admin", "mời");
  const code = store.db.invites.at(-1).code.toLowerCase();
  await say("dtmoi", `đt ${code} Đội Mới`);
  assert.equal(store.member("t:dtmoi").role, "leader");
  // huỷ: xác nhận bằng chữ thường
  await say("ctv4", "giu a04 Khách Y 0933111333");
  await say("ctv4", `huỷ ${b()}`);
  await say("ctv4", "có");
  assert.equal(store.db.bookings.at(-1).status, "cancelled");
});

test("so SSOT: báo tin thêm, tin sửa, file mới; không đổi thì im", async () => {
  const { scan, compare } = await import("../scripts/ssot.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ssot-"));
  fs.mkdirSync(path.join(dir, "NMG"));
  const f = path.join(dir, "NMG", "thread_history.md");
  fs.writeFileSync(f, "phí 2,5%\nM2: 65");
  const a = scan(dir);
  assert.deepEqual(compare(a, scan(dir)), []);
  fs.writeFileSync(f, "phí 3%\nM2: 65\nthêm");
  fs.writeFileSync(path.join(dir, "NMG", "gia.pdf"), "x");
  assert.deepEqual(compare(a, scan(dir)), ["== NMG", "- phí 2,5%", "+ phí 3%", "+ thêm", "file mới: NMG/gia.pdf"]);
});

test("trang mời tĩnh: mã lượt do trang tự sinh vẫn tính là qua QR, TKQR không ghi lượt mở", async () => {
  const s = setup();
  s.core.seedDemo("t");
  assert.equal(s.invites.claim("QR54321", "t:x", "T1"), false); // trang của máy này: mã lạ không tính
  const ext = createInvites({ file: path.join(s.dir, "ext.jsonl"), store: s.store, external: true });
  Object.assign(s.invites, { external: true, claim: ext.claim, stats: ext.stats });
  await s.say("tinh1", "dk d1-111 qr54321 Lê Trang Tĩnh 0901999777");
  assert.equal(s.store.member("t:tinh1").joinedVia, "qr");
  assert.equal(s.store.member("t:tinh1").name, "Lê Trang Tĩnh");
  await s.say("dt1", "TKQR");
  assert.match(s.last("dt1"), /Đăng ký qua QR: 1/);
  assert.doesNotMatch(s.last("dt1"), /lượt mở/);
  assert.equal(ext.claim("QR1", "t:y", "T1"), false);
});

test("tự nhớ cách gọi khi CTV tự xưng anh / chị lúc trò chuyện", async () => {
  const { selfGender } = await import("../src/booking.js");
  const m = { name: "Lê Thu" };
  assert.equal(selfGender(m, ["giờ a có thể giữ chỗ chưa e"], "Dạ được rồi anh Thu ạ."), "male");
  assert.equal(selfGender(m, ["chị muốn hỏi giá"], "Dạ chị Thu cho em xin mã căn."), "female");
  assert.equal(selfGender(m, ["căn A02, A-05 giá nhiêu em, để chị báo khách"], "Dạ chị Thu, căn A-02 giá 2 tỷ."), "female", "mã căn không phải xưng a");
  assert.equal(selfGender(m, ["em giữ căn cho anh Tân"], "Dạ anh/chị Thu cho em xin SĐT."), null, "đang nói về khách");
  assert.equal(selfGender(m, ["khách là anh Thu"], "Dạ khách anh Thu ạ."), null, "khách trùng tên");
  assert.equal(selfGender(m, ["anh hỏi giúp chị khách"], "Dạ anh Thu ạ."), null, "lẫn cả hai");
  assert.equal(selfGender(m, ["giá bao nhiêu em"], "Dạ anh Thu ạ."), null, "không tự xưng thì không đoán");

  const s = setup();
  s.core.seedDemo("t");
  const me = s.store.member("t:ctv1");
  Object.assign(me, { name: "Lê Thu", gender: undefined, genderSource: undefined });
  s.ai.answer = async () => ({ text: "Dạ vâng anh Thu ạ.", escalate: null, action: null, view: null });
  await s.say("ctv1", "có gì a nhắn em sau nha");
  assert.equal(me.gender, "male");
  await s.say("ctv1", "XUNG CHI");
  await s.say("ctv1", "có gì a nhắn em sau nha");
  assert.equal(me.gender, "female", "đã chọn bằng lệnh thì không tự đổi");
  await s.say("ctv1", "XUNG ANH CHI");
  await s.say("ctv1", "có gì a nhắn em sau nha");
  assert.equal(me.gender, null);
});

test("câu chào người chưa đăng ký tách thành 2 tin ngắn", async () => {
  const s = setup();
  const sent = [];
  const core = createCore({ store: s.store, ai: s.ai, adapters: { t: { async sendUser() {} } }, splitReplies: true, logger: { warn() {}, error() {}, log() {} } });
  await core.handle({ channel: "t", userId: "khach-la", text: "hi", reply: async (t) => sent.push(t) });
  assert.equal(sent.length, 2);
  assert.match(sent[0], /^Dạ em chào anh\/chị/);
  assert.match(sent[1], /muốn đăng ký làm NMG/);
  assert.ok(sent.every((t) => t.length < 160), "tin nào cũng ngắn");
});

test("AI trả lời quyền lợi: thay bằng tin có định dạng, kể cả khi AI chép chữ trơn", async () => {
  const { fillBenefits } = await import("../src/core.js");
  const a = fillBenefits("Dạ quyền lợi của anh đây ạ:\n[QUYEN_LOI M1]\nAnh cần gì cứ nhắn em nhé.");
  assert.match(a, /\n\n\[\[b,big,green\]\]🥉 NMG M1[\s\S]*nâng hạng M2\[\[\/\]\]\.\n\nAnh cần gì/);
  const doc = fs.readFileSync(path.join(root, "knowledge", "nmg-levels.md"), "utf8").replace(/\r\n/g, "\n");
  for (const [lv, color] of [["M1", "green"], ["M2", "orange"], ["M3", "red"]]) {
    const plain = doc.split(`# Quyền lợi hạng ${lv}\n\n`)[1].split("\n\n#")[0].trim();
    const b = fillBenefits(`Dạ đây ạ:\n${plain}\n\nGiờ anh giữ chỗ được rồi.`);
    assert.ok(b.includes(`[[b,big,${color}]]`), lv);
    assert.doesNotMatch(b, /^- |Quyền lợi:/m, lv);
    assert.match(b, /^Dạ đây ạ:[\s\S]*\n\nGiờ anh giữ chỗ được rồi\.$/);
  }
  assert.equal(fillBenefits("M2 cần 2 khách.\n- A\n- B\n- C"), "M2 cần 2 khách.\n- A\n- B\n- C");

  const s = setup();
  s.core.seedDemo("t");
  s.ai.answer = async () => ({ text: "[QUYEN_LOI M2]", escalate: null, action: null, view: null });
  await s.say("ctv1", "lên partner được gì em");
  const h = s.store.db.history["t:ctv1"].at(-1).content;
  assert.match(h, /NMG M2 – Villa/);
  assert.doesNotMatch(h, /\[\[|QUYEN_LOI/);
});

test("tin gửi ra: gọi là NMG, không còn chữ CTV; hướng dẫn HD ngắn", async () => {
  const { store, core, say, inbox } = setup();
  core.seedDemo("t");
  for (const [u, x] of [["ctv1", "HD"], ["dt1", "HD"], ["dt1", "DS"], ["dt1", "CHỜ"], ["dt1", "MÃ"], ["dt1", "ẢNH"], ["dt1", "LÊN HẠNG"], ["admin", "HD"], ["admin", "DSDOI"], ["ctv1", "nâng hạng"], ["ctv1", "GIỎ"], ["ctv1", "TÔI"], ["moi", "DK D1-111 Lê Văn Mới 0901999888"]]) await say(u, x);
  for (const x of Object.values(inbox).flat()) assert.doesNotMatch(String(x), /\bCTV\b/);
  const { splitMessage } = await import("../src/core.js");
  for (const u of ["ctv1", "dt1", "admin"]) {
    const hd = inbox[u].find((x) => /câu thường|như nói chuyện/.test(x));
    const parts = splitMessage(hd);
    assert.ok(parts.length >= 1, u);
    assert.ok(parts.every((p) => p.length < 420), `${u}: ${parts.map((p) => p.length)}`);
  }
});

test("danh thiếp Zalo: đọc tên và số; giấu số thì nhờ gõ; tin khác không bị nhầm", async () => {
  const { parseCard } = await import("../src/zalo-personal.js");
  const card = (description, extra = {}) => ({ msgType: "chat.recommended", content: { title: "Minh Tân", description, action: "recommened.user", params: "1234567890", ...extra } });
  assert.deepEqual(parseCard(card('{"phone":"84912000111","qrCodeUrl":"https://x"}')), { name: "Minh Tân", phone: "0912000111", uid: "1234567890" });
  assert.equal(parseCard(card('{"phone":"","qrCodeUrl":"https://x"}')).phone, "");
  assert.equal(parseCard(card("0912 000 111")).phone, "0912000111");
  assert.equal(parseCard({ msgType: "webchat", content: "0912000111" }), null);
  assert.equal(parseCard({ msgType: "chat.photo", content: { href: "https://x", params: "{}" } }), null);
  assert.equal(parseCard({ msgType: "chat.recommended", content: { title: "https://a.vn", description: "tin", action: "recommened.link", params: "{}" } }), null);

  const s = setup();
  s.core.seedDemo("t");
  const send = (u, contact) => s.core.handle({ channel: "t", userId: u, displayName: u, text: "", contact, reply: (x) => (s.inbox[u] ||= []).push(x) });
  const asked = [];
  s.ai.answer = async (i) => (asked.push(i.text), { text: "Dạ vâng.", escalate: null, action: null, view: null });
  await send("ctv1", { name: "Minh Tân", phone: "0912000111" });
  assert.equal(asked.at(-1), "[Danh thiếp] Minh Tân – 0912000111");
  await send("ctv1", { name: "Minh Tân", phone: "" });
  assert.equal(asked.length, 1, "không có số thì không hỏi AI");
  assert.match(s.last("ctv1"), /danh thiếp của Minh Tân[\s\S]*gõ số điện thoại/);
  // đang chờ SĐT để hoàn tất đăng ký
  const m = s.store.member("t:ctv1");
  Object.assign(m, { needPhone: true, phone: "" });
  await send("ctv1", { name: "An", phone: "0912000333" });
  assert.equal(m.phone, "0912000333");
  assert.equal(m.needPhone, false);
});

test("NMG: M3 tự bán căn độc quyền của mình thì tổng phí vẫn 3,5%", async () => {
  const { store, say, last, m, sell, fee } = nmgSetup();
  await say("dt1", `ĐỘC QUYỀN A05 ${m("ctv5").no}`);
  assert.match(last("ctv5"), /NMG khác bán được căn này thì anh\/chị nhận thêm 0,5%; tự bán thì phí vẫn là 3,5%/);
  const b = await sell("ctv5", "A05", "0911222099");
  await say("admin", `BAN ${b.id}`);
  assert.equal(fee(b).rate, 3.5);
  assert.equal(fee(b, "exclusive"), undefined, "không cộng thêm 0,5%");
  assert.equal(store.db.exclusives.find((x) => x.unitCode === "A05").status, "sold");
});

test("tự giới thiệu tên: nhớ luôn cách gọi và tên, không nhầm với thông tin khách", async () => {
  const { selfIntro } = await import("../src/booking.js");
  assert.deepEqual(selfIntro("anh tên là Thu Thu"), { gender: "male", name: "Thu" });
  assert.deepEqual(selfIntro("Dạ chị tên hoa nhé em"), { gender: "female", name: "Hoa" });
  assert.deepEqual(selfIntro("a tên Tân, cho a hỏi giá"), { gender: "male", name: "Tân" });
  assert.deepEqual(selfIntro("anh là Thu"), { gender: "male", name: "Thu" });
  assert.deepEqual(selfIntro("cứ gọi chị là Lan nha"), { gender: "female", name: "Lan" });
  for (const t of ["anh tên gì vậy", "anh là dân văn phòng", "anh là khách", "khách là anh Thu", "chị tên Hoa 0912000111", "anh tên Tân muốn giữ A05", "em tên Thu", "anh hỏi giá", "chị là ai"]) assert.equal(selfIntro(t), null, t);
  assert.equal(selfIntro("chị tên Hoa", "Dạ anh cho em xin họ tên và SĐT khách nhé."), null, "đang trả lời tên khách");

  const s = setup();
  s.core.seedDemo("t");
  const me = s.store.member("t:ctv1");
  Object.assign(me, { name: "NMG Mới 2", gender: undefined, genderSource: undefined });
  let seen;
  s.ai.answer = async (i) => ((seen = { ...i.member }), { text: "Dạ em chào anh/chị ạ.", escalate: null, action: null, view: null });
  await s.say("ctv1", "anh tên là Thu Thu");
  assert.equal(seen.gender, "male", "AI biết ngay từ câu này");
  assert.equal(seen.callName, "Thu");
  assert.equal(s.last("ctv1"), "Dạ em chào anh ạ.");
  assert.equal(me.name, "NMG Mới 2", "tên đăng ký giữ nguyên");
  await s.say("ctv1", "BK");
  assert.match(s.last("ctv1"), /anh Thu/);
  await s.say("ctv1", "XUNG CHI");
  await s.say("ctv1", "anh tên là Thu Thu");
  assert.equal(me.gender, "female", "đã chọn bằng lệnh thì không tự đổi");
});

test("câu khen ngẫu nhiên: 10 câu không trùng, hết lượt cũng không lặp liền nhau, mỗi bài một thứ tự", () => {
  const orders = new Set();
  for (let n = 0; n < 200; n++) {
    const a = {};
    const got = Array.from({ length: 30 }, () => nextPraise(a));
    assert.equal(new Set(got.slice(0, 10)).size, 10);
    assert.ok(got.every((x, i) => PRAISE.includes(x) && x !== got[i - 1]));
    orders.add(got.slice(0, 5).join());
  }
  assert.ok(orders.size > 100, "thứ tự thay đổi giữa các bài");
});

test("câu trả lời AI dài hơn 30 chữ tách làm 2 tin ở chỗ hết câu, ngắn thì giữ nguyên", () => {
  const s = (n, w) => "Dạ " + Array(n - 1).fill(w).join(" ") + ".";
  assert.equal(splitLong(s(30, "a")), s(30, "a"));
  assert.equal(splitLong(`${s(20, "a")} ${s(15, "b")} ${s(25, "c")}`), `${s(20, "a")} ${s(15, "b")}\n\n${s(25, "c")}`);
  assert.equal(splitLong(s(70, "a")), s(70, "a"), "một câu thì không cắt giữa chừng");
  const list = "Còn trống:\n" + Array(20).fill("• A-12: 2,45 tỷ").join("\n");
  assert.equal(splitLong(list), list);
  assert.equal(splitLong(list + "\nGõ NÂNG HẠNG nhé."), list + "\n\nGõ NÂNG HẠNG nhé.", "lời dặn sau danh sách thành tin riêng");
  assert.equal(splitLong("Dạ:\n• a\nGõ B."), "Dạ:\n• a\nGõ B.");
  const tp = `${s(30, "a").slice(0, -1)} TP. HCM giá 2.51 tỷ. ${s(25, "b")}`;
  assert.deepEqual(splitLong(tp).split("\n\n"), [`${s(30, "a").slice(0, -1)} TP. HCM giá 2.51 tỷ.`, s(25, "b")]);
  assert.equal(splitLong(""), "");
});

test("trang admin: tra số Zalo rồi tạo người hỗ trợ, không tự nhắn cho ai", async () => {
  const s = setup();
  const { core, store } = s;
  core.seedDemo("t");
  const sent = [];
  let found = { userId: "9001", name: "Lan Zalo", gender: "female" };
  core.adapters.zalo = { findByPhone: async (p) => (p === "0900000123" ? found : null), sendUser: async (...a) => sent.push(a) };
  const { server, base } = await adminServer(s);
  const post = (p, body, h = { "X-Admin": "1" }) =>
    fetch(`${base}/api/admin/${p}`, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) }).then(async (r) => ({ code: r.status, ...(await r.json()) }));
  try {
    assert.equal((await post("find-zalo", { phone: "0900000123" }, {})).code, 400);
    assert.match((await post("find-zalo", { phone: "123" })).error, /chưa đúng/);
    assert.match((await post("find-zalo", { phone: "0900000999" })).error, /Không tìm thấy/);
    const f = await post("find-zalo", { phone: "+84 900 000 123" });
    assert.deepEqual([f.name, f.userId, f.phone, f.member], ["Lan Zalo", "9001", "0900000123", null]);
    // phải đưa đúng tài khoản đã xác nhận
    const n = store.db.teams.length;
    assert.match((await post("create-leader", { phone: "0900000123", userId: "9002" })).error, /xác nhận/);
    assert.equal(store.db.teams.length, n);
    const r = await post("create-leader", { phone: "0900000123", userId: "9001", name: "Bích Lan" });
    assert.equal(r.team.name, "Người hỗ trợ Bích Lan");
    const m = store.member("zalo:9001");
    assert.deepEqual([m.role, m.gender, m.phone, m.teamId], ["leader", "female", "0900000123", r.team.id]);
    assert.equal(sent.length, 0);
    // làm lại lần nữa thì báo đã có, không tạo đội thứ hai
    assert.match((await post("create-leader", { phone: "0900000123", userId: "9001" })).error, /đã có/);
    assert.equal(store.db.teams.length, n + 1);
    // NMG đăng ký bằng mã đội mới; người hỗ trợ dùng được lệnh của mình
    await s.say("moi77", `DK ${r.team.code} Nguyễn Thử 0900000777`);
    assert.equal(store.member("t:moi77").teamId, r.team.id);
    assert.ok(sent.some((a) => a[0] === "9001"));
    // lời chào: Zalo từ chối thì báo lỗi và cho gửi lại; gửi được thì chỉ một lần
    const wel = () => post("welcome-leader?key=zalo%3A9001", {});
    const img = [];
    core.adapters.zalo.sendImageNow = async () => { throw new Error("chặn người lạ"); };
    assert.match((await wel()).error, /chặn người lạ/);
    core.adapters.zalo.sendImageNow = async (...a) => img.push(a);
    assert.equal((await wel()).ok, true);
    assert.match((await wel()).error, /Đã gửi/);
    assert.equal(img.length, 1);
    assert.match(img[0][2], new RegExp(`Chào người hỗ trợ .*Bích Lan!`));
    assert.match((await post("welcome-leader?key=t%3Actv1", {})).error, /Không có người hỗ trợ/);
    // người hỗ trợ nhắn lại thì được nhận ra, gõ HƯỚNG DẪN ra lệnh của người hỗ trợ
    const got = [];
    await core.handle({ channel: "zalo", userId: "9001", displayName: "Lan Zalo", text: "hướng dẫn", reply: (t) => got.push(t) });
    assert.match(got.join("\n"), /câu thường/);
    await s.say("ctv1", "hướng dẫn em cách đăng ký với");
    assert.doesNotMatch(s.last("ctv1"), /• GẶP <nội dung>/); // câu dài vẫn do trợ lý trả lời
    found = null;
    core.adapters.zalo.findByPhone = async () => { throw new Error("mất mạng"); };
    assert.match((await post("find-zalo", { phone: "0900000123" })).error, /mất mạng/);
  } finally {
    server.close();
  }
});

test("người mới chưa gửi câu đăng ký: bot không hỏi người giới thiệu; tự nêu tên thì vẫn vào đúng người", async () => {
  const s = setup();
  const { store, core, last, inbox } = s;
  core.seedDemo("t");
  const [a, b] = store.db.teams;
  store.member(a.leaderKey).name = "Bạch Ngân";
  store.member(b.leaderKey).name = "Phương Dung";
  const teamOf = (id) => store.member("t:" + id)?.teamId;
  const say = (id, t) => s.say(id, t, "Người Mới");
  // câu trả lời thường gặp sau khi được hỏi
  for (const [i, [t, team]] of [["Bạch Ngân", a], ["dạ chị Ngân ạ", a], ["em được chị Phương Dung giới thiệu", b], ["PHUONG DUNG", b], ["đội của Dung nha", b], [b.code, b], ["em biết Villa Ny'ah qua chị Dung", b], ["chị Bạch Ngân nói em biết đến Villa Ny’ah ạ", a]].entries()) {
    await say("g" + i, "chào em");
    assert.deepEqual(splitMessage(last("g" + i)), ["Dạ em chào anh/chị 😊 Em là trợ lý hỗ trợ NMG Villa Ny'ah ạ.", "Anh/chị muốn đăng ký làm NMG của dự án đúng không ạ?"]); // hai tin riêng
    await say("g" + i, t);
    assert.equal(teamOf("g" + i), team.id, t);
    assert.match(last("g" + i), /chào mừng[\s\S]*số điện thoại/);
    assert.equal(store.member("t:g" + i).joinedVia, "leader_name");
  }
  assert.match((inbox[store.member(a.leaderKey).userId] || []).join("\n"), /nhắn tên người hỗ trợ/);
  // không nhận nhầm tên, cũng không hỏi tên: hỏi đúng một câu rồi im lặng; vẫn nhận tên đúng
  for (const [i, t] of ["không biết", "em không biết chị Ngân", "Phương Dung là ai", "chị Ngân hả?", "không phải Bạch Ngân", "ngân hàng", "mai gặp Phương Dung nhé"].entries()) {
    await say("x" + i, "alo");
    await say("x" + i, t);
    assert.equal(teamOf("x" + i), undefined, t);
    assert.match(last("x" + i), /để làm NMG không/, t);
    const n = inbox["x" + i].length;
    await say("x" + i, "abc");
    assert.equal(inbox["x" + i].length, n, "hỏi một lần rồi im lặng");
    await say("x" + i, "Bạch Ngân");
    assert.equal(teamOf("x" + i), a.id);
  }
  // "đúng", "dung roi" là đồng ý, không phải tên Dung: đăng ký, chưa có người hỗ trợ
  for (const [i, t] of ["đúng rồi", "dung", "dạ đúng ạ", "ừ em", "em muốn đăng ký làm NMG"].entries()) {
    await say("z" + i, "alo");
    await say("z" + i, t);
    assert.equal(teamOf("z" + i), null, t);
    assert.equal(store.member("t:z" + i).joinedVia, "self");
  }
  // tin đầu tiên: có ý vào đội thì nhận luôn, chỉ nhắc tên thì hỏi lại
  await say("y1", "Bạch Ngân giới thiệu em");
  assert.equal(teamOf("y1"), a.id);
  await say("y2", "Bạch Ngân");
  assert.equal(teamOf("y2"), undefined);
  // hai người hỗ trợ trùng tên gọi: liệt kê mã đội để chọn
  store.member(b.leaderKey).name = "Kim Ngân";
  await say("y3", "hi");
  await say("y3", "chị Ngân");
  assert.match(last("y3"), /trùng tên/);
  await say("y3", b.code);
  assert.equal(teamOf("y3"), b.id);
  // dán câu có sẵn vẫn như cũ
  await say("y4", `DK ${a.code} QR71499`);
  assert.deepEqual([teamOf("y4"), store.member("t:y4").joinedVia], [a.id, "code"]);
});

test("không gọi là đội: lệnh tên mới chạy như tên cũ, tin bot gửi không còn chữ đội", async () => {
  const { say, last, core, inbox } = setup();
  core.seedDemo("t");
  for (const [who, moi, cu] of [["dt1", "BKNMG", "BKDOI"], ["admin", "DSHT", "DSDOI"], ["admin", "TBHT", "TBDT"]]) {
    await say(who, moi === "TBHT" ? "TBHT họp nhé" : moi);
    const a = last(who);
    await say(who, cu === "TBDT" ? "TBDT họp nhé" : cu);
    assert.equal(last(who), a, moi);
  }
  assert.match(inbox.admin.join("\n"), /Người hỗ trợ Trần Thị Lan – 3 NMG/);
  for (const t of ["HD", "DS", "CHO", "MA", "QR", "TOI", "NHAN 999 a", "LS 999", "TUCHOI 999"]) await say("dt1", t);
  for (const t of ["HD", "TOI", "GAP cần gặp"]) await say("ctv1", t);
  for (const t of ["HD", "MOI", "CHUYEN 3 D2-222", "TKQR"]) await say("admin", t);
  for (const t of ["HD", "DK SAI", "DT SAI"]) await say("nguoila", t);
  assert.doesNotMatch(Object.values(inbox).flat().join("\n"), /đội/i);
});
test("người mới nhắn 'người hỗ trợ <tên>' là vào đúng người đó", async () => {
  const { say, core, store } = setup();
  core.seedDemo("t");
  await say("la", "chào em");
  await say("la", "người hỗ trợ Lan ạ");
  assert.equal(store.member("t:la")?.teamId, "T1");
});

test("tên người hỗ trợ: chỉ cho AI biết khi NMG nhắn riêng; nhóm chung, người hỗ trợ, người đã ngừng thì không", () => {
  const base = { roleLabel: "NMG", faq: [], member: { name: "Nga", role: "ctv", level: "connector" }, leader: { name: "Trần Thị Lan", status: "active" } };
  assert.match(contextHeader(base), /Người hỗ trợ của người hỏi: Trần Thị Lan/);
  assert.doesNotMatch(contextHeader({ ...base, isGroup: true }), /Trần Thị Lan/);
  assert.doesNotMatch(contextHeader({ ...base, leader: { name: "Trần Thị Lan", status: "removed" } }), /Trần Thị Lan/);
  assert.doesNotMatch(contextHeader({ ...base, member: { name: "Lan", role: "leader" } }), /Trần Thị Lan/);
  assert.doesNotThrow(() => contextHeader({ ...base, leader: null }));
});

test("lời mời làm bài: đáp ừ / ok là vào bài, không thì thôi, hỏi chuyện khác thì lời mời hết hiệu lực; tin chào không quá 30 từ", async () => {
  const { say, last, store, dir, core } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  const n = (t) => t.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
  await say("a", "DK D1-111 Lê Văn Hai 0901999777");
  for (const p of last("a").split("\n\n")) assert.ok(n(p) <= 30, n(p) + " từ: " + p);
  await say("a", "ok em");
  assert.match(last("a"), /Câu 1\/5/);
  await say("b", "DK D1-111 Lê Văn Ba 0901999778");
  await say("b", "thôi");
  assert.match(last("b"), /không sao ạ[\s\S]*làm bài/);
  await say("b", "ok");
  assert.doesNotMatch(last("b"), /Câu 1\/5/, "đã từ chối thì ok sau đó không phải là làm bài");
  await say("c", "DK D1-111 Lê Văn Tư 0901999779");
  await say("c", "dự án ở đâu vậy em");
  await say("c", "ừ");
  assert.doesNotMatch(last("c"), /Câu 1\/5/);
  assert.equal(store.member("t:c").offer, undefined);
});

test("người lạ từ chối: thuyết phục một lần bằng lý do thật, gật đầu nghe thì kể thêm rồi mới hỏi đăng ký; từ chối nữa thì chào", async () => {
  const { say, last, inbox, core, store } = setup();
  core.seedDemo("t");
  const inv = /muốn tìm hiểu thêm về dự án để làm NMG không/;
  const n = (t) => t.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
  await say("a", "hi");
  await say("a", "chị không có nhu cầu em ơi");
  assert.match(last("a"), /đất gần, nhà đẹp, giá rẻ[\s\S]*nghe thử nha\?/);
  for (const p of last("a").split("\n\n")) assert.ok(n(p) <= 30, p);
  await say("a", "không em");
  assert.match(last("a"), /cảm ơn anh\/chị đã ghé/);
  await say("a", "mà em kể chuyện cười đi");
  assert.match(last("a"), inv);
  await say("a", "hôm nay trời đẹp");
  await say("a", "alo");
  assert.equal(inbox.a.length, 4, "hỏi một lần rồi thôi");
  // chịu nghe -> kể thêm, chưa đăng ký -> đồng ý mới đăng ký
  await say("b", "hi");
  await say("b", "chưa em");
  await say("b", "ừ kể đi");
  assert.match(last("b"), /đăng ký NMG cho anh\/chị luôn nha\?/);
  for (const p of last("b").split("\n\n")) assert.ok(n(p) <= 30, p);
  assert.equal(store.member("t:b"), undefined, "chỉ nghe thì chưa đăng ký");
  await say("b", "ok em");
  assert.equal(store.member("t:b")?.status, "active");
  // nhầm số: chào luôn, không thuyết phục
  await say("c", "nhầm số rồi");
  assert.match(last("c"), /cảm ơn anh\/chị đã ghé/);
  await say("c", "mà dự án gì vậy");
  assert.match(last("c"), inv);
  await say("c", "không");
  await say("c", "có");
  assert.equal(inbox.c.length, 3);
  // đã chào mà hỏi chuyện khác
  await say("d", "hi");
  await say("d", "căn nhà này giá bao nhiêu vậy em?");
  assert.match(last("d"), inv);
});

test("NMG tự nhắn, chưa có người hỗ trợ: admin nhận tin, câu hỏi, ảnh; phân người thì mọi thứ đang chờ chuyển theo", async () => {
  const { say, last, inbox, core, store } = setup();
  core.seedDemo("t");
  await say("n", "alo", "Lê Tự Đến");
  await say("n", "đúng rồi em", "Lê Tự Đến");
  const m = store.member("t:n");
  assert.match(last("admin"), /NMG mới[\s\S]*tự nhắn Zalo[\s\S]*Giao cho ai ạ/);
  await say("n", "0901999555");
  assert.match(last("admin"), /bổ sung SĐT/);
  await say("n", "GAP cho em hỏi lịch training");
  const q = store.db.questions.at(-1);
  assert.equal(q.toRole, "admin");
  assert.match(last("admin"), /lịch training/);
  await say("admin", `CHUYEN ${m.no} D1-111`);
  assert.equal(m.teamId, "T1");
  assert.deepEqual([q.toRole, q.teamId], ["leader", "T1"]);
  assert.match(last("n"), /có người hỗ trợ riêng/);
  await say("dt1", `TL ${q.id} thứ bảy`);
  assert.match(last("n"), /thứ bảy/);
  assert.match(contextHeader({ roleLabel: "NMG", faq: [], member: m, leader: null }), /chưa có người hỗ trợ riêng/);
});

test("điểm trợ lý: lên mỗi mức lần đầu là 1 điểm, xuống rồi lên lại không tính, admin duyệt thẳng không tính", async () => {
  const { say, core, store, dir } = setup();
  core.seedDemo("t");
  writeQuizBank(dir);
  const base = core.levels.points().total;
  await say("n", "DK D1-111 Lê Văn Hai 0901999777");
  const m = store.member("t:n");
  core.levels.passQuiz(m, "basic");
  assert.equal(core.levels.points().total, base, "mới qua bài, chưa đủ 3 việc");
  okProof(store, m, "training", Date.now());
  okProof(store, m, "post", Date.now());
  core.levels.recalc(m);
  assert.equal(core.levels.points().total, base + 1);
  m.readyFor = "partner";
  core.levels.promote(m);
  m.level = "connector";
  m.readyFor = "partner";
  core.levels.promote(m);
  const p = core.levels.points();
  assert.deepEqual([p.total, p.month, p.partner], [base + 2, base + 2, 1]);
  await say("k", "DK D1-111 Lê Văn Ba 0901999778");
  await say("admin", `DUYET ${store.member("t:k").no}`);
  assert.equal(store.member("t:k").level, "connector");
  assert.equal(core.levels.points().total, base + 2);
});

test("người lạ muốn tự mua: giới thiệu Zalo khách mua một lần; chưa khai link thì không; môi giới có khách thì không", async () => {
  const link = "https://zalo.me/khach-mua-thu";
  const { say, last, inbox, core } = setup(undefined, { buyerZalo: link });
  core.seedDemo("t");
  await say("a", "anh muốn mua nhà ở Villa Ny'ah");
  assert.ok(last("a").includes(link));
  await say("a", "mua sao em");
  assert.match(last("a"), /để làm NMG không/);
  assert.equal(inbox.a.filter((x) => x.includes(link)).length, 1);
  await say("b", "tôi có khách muốn mua");
  assert.ok(!last("b").includes(link));
  const s2 = setup();
  s2.core.seedDemo("t");
  await s2.say("a", "anh muốn mua nhà");
  assert.doesNotMatch(s2.last("a"), /Zalo riêng/);
  const base = { roleLabel: "NMG", faq: [], member: { name: "Nga", role: "ctv", level: "connector" } };
  assert.ok(contextHeader({ ...base, buyerZalo: link }).includes(link));
  assert.doesNotMatch(contextHeader(base), /khách tìm mua/);
});

test("lý lịch NMG: đăng ký xong hỏi thăm trước, ghi từng ý, đủ thì báo người hỗ trợ một lần; chưa làm nghề thì hỏi ít", async () => {
  const s = setup();
  s.core.seedDemo("t");
  writeQuizBank(s.dir);
  s.ai.mode = "claude";
  let seen, out;
  s.ai.answer = async (i) => ((seen = i), { text: "Dạ, câu tiếp ạ?", escalate: null, action: null, view: null, profile: out });
  const ids = () => seen.profileAsk.map((f) => f.id);
  await s.say("n", "DK D1-111 Lê Văn Hai 0901999777");
  assert.match(s.last("n"), /đang làm môi giới rồi đúng không ạ\?$/);
  const m = s.store.member("t:n");
  assert.equal(m.offer, undefined);
  out = { moi_gioi: "roi", kinh_nghiem: "3 năm" };
  await s.say("n", "ừ 3 năm rồi");
  assert.equal(ids()[0], "moi_gioi");
  assert.ok(seen.history.some((h) => /đang làm môi giới/.test(h.content)), "AI thấy câu vừa hỏi");
  const before = s.inbox.dt1.length;
  out = { thi_truong: "Bình Chánh", san: "tự do", chu_dau_tu: "chưa có" };
  await s.say("n", "đất nền Bình Chánh, làm tự do");
  assert.equal(ids()[0], "thi_truong");
  assert.equal(s.inbox.dt1.length, before);
  out = { kenh: "Facebook" };
  await s.say("n", "facebook");
  assert.match(s.last("dt1"), /Lý lịch NMG[\s\S]*Kinh nghiệm: 3 năm[\s\S]*Kênh quảng cáo: Facebook/);
  const n = s.inbox.dt1.length;
  out = { kenh: "TikTok" };
  await s.say("n", "à giờ chuyển qua tiktok");
  assert.equal(m.profile.values.kenh, "TikTok", "sửa lại được");
  assert.equal(s.inbox.dt1.length, n, "chỉ báo một lần");
  assert.deepEqual(ids(), []);
  // chưa làm nghề: chỉ còn hỏi kênh; không muốn kể thì thôi
  await s.say("k", "DK D1-111 Lê Văn Ba 0901999778");
  out = { moi_gioi: "chua" };
  await s.say("k", "chưa em");
  out = { stop: true };
  await s.say("k", "thôi khỏi hỏi");
  assert.deepEqual(ids(), ["kenh"]);
  await s.say("k", "dự án ở đâu");
  assert.deepEqual(ids(), []);
  // không trả lời thì mỗi ý hỏi tối đa 2 lần
  out = null;
  await s.say("i", "DK D1-111 Lê Văn Tư 0901999779");
  for (let k = 0; k < 14; k++) await s.say("i", "câu hỏi khác " + k);
  assert.deepEqual(ids(), []);
});

// ---------- không lệnh, không mã trong tin nhắn; nói câu thường là bot làm ----------
const CODE_RE = /#\d+|\bBK\d+|\bQ\d+\b|\bDQ\d+|\bGD\d+|(?<!\/)\bD\d-\d{3}\b|\bA\d\b|Cú pháp|(^|[^\p{L}])gõ [A-ZĐ]{2}|<[^>]+>|(^|[^\p{L}])(DSHT|DS|TL|VÀO|CHUYỂN|DUYỆT|TỪ CHỐI|LÀM BÀI|LÀM TIẾP|NÂNG HẠNG|LÊN HẠNG|XNCỌC|XNCOC|CỌC|GIỮ|GIỎ|HUỶ|KH|HH|BKALL|BKNMG|TKQR|LSNMG|TBALL|TRẢ PHÍ|THU PHÍ|TRẢ THƯỞNG|THU HỒI|ĐỘC QUYỀN|ĐÃ GỌI|HỖ TRỢ|MỞ KHOÁ|GẤP|CÓ|KHÔNG)([^\p{L}]|$)/mu;
const noCodes = (inbox) => {
  for (const [u, list] of Object.entries(inbox))
    for (const x of list)
      for (const line of String(x).split("\n")) if (!/nội dung|https?:/i.test(line)) assert.doesNotMatch(line, CODE_RE, `${u}: ${line}`);
};

test("tin gửi ra không có lệnh hay mã: chạy hết các lệnh của NMG, người hỗ trợ, admin", async () => {
  const { store, say, m, inbox } = nmgSetup();
  const b = () => store.db.bookings.at(-1).id;
  const q = () => store.db.questions.at(-1)?.id;
  const steps = [
    ["la", "alo"], ["la", "HD"], ["la", "DK D9-999 X"], ["moi1", "dk d1-111 Lê Mới 0901999001"], ["moi1", "GIU A02 K 0933111000"], ["moi1", "làm bài"], ["moi1", "Dừng"], ["moi1", "KH A 0911000999"],
    ...["HD", "TOI", "NH", "GIO", "GIO B", "GIO Z", "CAN A01", "CAN Z99", "BK", "COC BK999", "HH", "KH", "doc quyen", "DAGOI D9", "HOTRO BK1 CO", "GAP giá sao"].map((x) => ["ctv4", x]),
    ["dt1", "CH"], ["dt1", () => `TL ${q()} 4 tỷ`], ["dt2", () => `TL ${q()} 4 tỷ`],
    ["dt1", () => `độc quyền A01 ${m("ctv1").no}`], ["ctv4", "GIU A01 Nguyễn Khách 0933111222"], ["ctv4", () => `COC ${b()}`], ["admin", "BKALL"], ["admin", () => `XNCOC ${b()}`], ["ctv4", () => `HUY ${b()}`],
    ["ctv4", () => `HOTRO ${b()} KHONG`], ["admin", () => `BAN ${b()}`], ["admin", () => `TRAPHI ${b()}`], ["admin", () => `TRAHH ${b()}`], ["ctv4", "BK"], ["ctv4", "HH"], ["ctv1", "HH"],
    ["ctv4", "GIU A02 Khách Hai 0933111333"], ["ctv4", () => `huỷ ${b()} giúp em`], ["ctv4", "ok em"],
    ...["HD", "DS", "CHO", "MA", "ANH", "LEN HANG", "TL Q99 x", "TB", "NHAN", "NHAN zzz a", "LS zzz", "QR", "TKQR", "BKNMG", "doc quyen", "THU HOI A01", "DUYETANH A99", "TUCHOI 999", "nh", "TOI", "VAO bich", "/VAO an", "RA"].map((x) => ["dt1", x]),
    ...["HD", "DSHT", "MOI", "LSNMG", "TBALL", "TBHT", "CHUYEN", "CHUYEN 1", "TKQR", "BKALL", "XNCOC BK999", "DATA 1 x", "TOI"].map((x) => ["admin", x]),
    ["admin", () => `DATA ${m("ctv5").no} Khách Y 0911000555 xem sông`], ["ctv5", () => `DAGOI ${store.db.leads.at(-1).id}`],
  ];
  for (const [u, x] of steps) await say(u, typeof x === "function" ? x() : x);
  noCodes(inbox);
});

test("nói câu thường: AI chọn việc, việc quan trọng hỏi lại một câu rồi mới làm", async () => {
  const s = setup();
  s.core.seedDemo("t");
  const { store, say, last, inbox, ai } = s;
  const seen = [];
  let next = null;
  ai.mode = "claude";
  ai.answer = async (i) => (seen.push(i), { text: "", escalate: null, action: null, view: null, command: next });
  const ask = async (u, text, command) => ((next = command), await say(u, text));
  const bich = store.member("t:ctv4");

  // admin: xem thì chạy ngay, giao NMG thì hỏi lại
  await ask("admin", "cho xem danh sách người hỗ trợ", "DSHT");
  assert.match(last("admin"), /Trần Thị Lan – 3 NMG/);
  await ask("admin", "giao Bích cho Hùng", `CHUYEN ${bich.no} ${store.teamOfLeader("t:dt2").code}`);
  assert.match(last("admin"), /Giao NMG Võ Thị Bích cho .*Lê Văn Hùng[\s\S]*Em làm luôn nha/);
  assert.equal(bich.teamId, "T1");
  await say("admin", "đúng rồi em");
  assert.equal(bich.teamId, "T2");
  // từ chối thì không làm
  await ask("admin", "giao Bích về Lan", `CHUYEN ${bich.no} D1-111`);
  await say("admin", "thôi em");
  assert.equal(bich.teamId, "T2");

  // người hỗ trợ trả lời câu hỏi: đúng lời thì gửi luôn; AI viết khác lời thì cho xem lại
  await say("ctv1", "GAP khách hỏi thứ bảy xem nhà được không");
  await ask("dt1", "được em, thứ bảy 9 giờ nhé", `TL ${store.db.questions.at(-1).id} được em, thứ bảy 9 giờ nhé`);
  assert.match(last("ctv1"), /thứ bảy 9 giờ/);
  await say("ctv1", "GAP còn chủ nhật thì sao");
  await ask("dt1", "ừ được", `TL ${store.db.questions.at(-1).id} chủ nhật 8 giờ sáng`);
  assert.match(last("dt1"), /Trả lời câu của Nguyễn Văn An: “chủ nhật 8 giờ sáng”/);
  assert.equal(store.db.questions.at(-1).status, "open");
  // lệnh ngoài quyền thì không chạy
  await ask("dt1", "xem hết booking", "BKALL");
  assert.match(last("dt1"), /chưa rõ ý/);

  // mã nội bộ chỉ để AI đọc, đúng phạm vi; trong nhóm thì không đưa
  const work = seen.findLast((i) => i.member.key === "t:dt1").work;
  assert.match(work, /Nguyễn Văn An \(#\d+\)/);
  assert.doesNotMatch(work, /Phạm Thu Dung/);
  await s.sayG("dt1", "có gì mới không");
  assert.equal(seen.at(-1).work, "");
  noCodes(inbox);
});

test("tài liệu trợ lý đọc không còn thưởng 500k và tên hạng cũ (SSOT đã bỏ)", () => {
  const dir = new URL("../knowledge/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  assert.ok(files.length);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(new URL(f, dir), "utf8"), /500 ?k\b|500\.000 ?đ|Connector|Partner|Elite/i, f);
});
