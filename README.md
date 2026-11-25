# AI Zalo cho đội CTV (prototype)

Cơ chế: **AI → {Đội trưởng 1, Đội trưởng 2, …} → {CTV}**, cùng cơ cấu web app booking (dự án → căn → booking → hoa hồng) nhưng chơi trên Zalo. Mọi người chỉ nhắn với một tài khoản Zalo (tài khoản AI). AI biết người nhắn là ai, thuộc đội nào, tự trả lời hoặc chuyển đúng đội trưởng.

## Chạy thử

```powershell
npm install
npm start
```

Mở http://localhost:3300 để xem trang giả lập. Mỗi khung chat là một người; bấm tên ở "Cơ cấu đội" để mở khung của người đó. Nút "Thêm người chưa đăng ký" để thử cú pháp `DK`.

## Dữ liệu thử (số liệu giả)

Nút "Dựng lại dữ liệu mẫu" tạo:

- Admin: Phòng Kinh doanh
- 4 đội: Quận 7 `D1-111` (ĐT Trần Thị Lan), Thủ Đức `D2-222` (ĐT Lê Văn Hùng), Bình Thạnh `D3-333` (ĐT Phạm Minh Tuấn), Gò Vấp `D4-444` (ĐT Nguyễn Thu Hà)
- 13 CTV, trong đó CTV 1 (Nguyễn Văn An) ở đội 1; CTV 2 (Phạm Thu Dung), CTV 3 (Hoàng Minh Đức) ở đội 2; Trương Văn Khoa đang chờ duyệt ở đội 2
- 36 căn block A/B/C, giá khớp bảng giá trong `knowledge/du-an-mau.md`; A12 đang khoá
- 7 booking đủ trạng thái: đang giữ (BK1), sắp hết hạn (BK2), đã cọc (BK3), đã báo cọc chờ xác nhận (BK4), đã bán chờ chi hoa hồng (BK5), đã bán đã chi (BK6), đã huỷ (BK7)

Chưa có `ANTHROPIC_API_KEY` thì AI chạy **chế độ offline**: tìm đoạn khớp trong tài liệu, không khớp thì chuyển cho đội trưởng. Có key thì dùng Claude: sao chép `.env.example` thành `.env` rồi điền key.

## Cú pháp

| Ai | Lệnh |
|---|---|
| Người mới | `DK <mã đội> <họ tên> <SĐT>` để làm CTV, rồi làm bài kiểm tra (trả lời `A`–`D`, `DUNG`, `BAI`) · `DT <mã mời> <tên đội>` để làm đội trưởng |
| CTV | Nhắn tự do thì AI trả lời (AI đọc được giỏ hàng trực tiếp) · `GIO` / `GIO B` · `CAN <mã căn>` · `GIU <mã căn> <tên khách> <SĐT khách>` · `COC <mã booking>` · `HUY <mã booking>` · `BK` · `HH` · `GAP <nội dung>` · `TOI` |
| Đội trưởng | `DS` · `CHO` · `DUYET <số>` / `TUCHOI <số>` · `TB <nội dung>` · `CH` · `TL <mã> <nội dung>` · `MA` · `BKDOI` · `LS <số CTV>` · `LSDOI` · `QR` · `TKQR` · `NHAN <số> <nội dung>` · `VAO <số>` / `RA` · các lệnh giỏ hàng như CTV |
| Admin | `ADMIN <mã admin>` (lần đầu) · `MOI` · `DSDOI` · `TBALL` · `TBDT` · `CH` · `TL` · `CHUYEN <số CTV> <mã đội>` · `GIO` · `BKALL` · `XNCOC <mã>` · `BAN <mã>` · `TRAHH <mã>` · `HUY <mã>` · `LS <số>` · `LSDOI <mã đội>` · `TKQR` · `NHAN` · `VAO` / `RA` · `DONGBO` |

Lệnh chỉ chạy khi đúng dạng tham số (ví dụ `CAN B05`, `TOI` không kèm chữ). Câu tự nhiên như "căn góc giá bao nhiêu", "tôi muốn hỏi…" được chuyển cho AI.

Luồng booking giống web app: giữ tạm 24 giờ (nhắc trước 2 giờ, hết hạn tự trả căn) → CTV báo cọc → admin xác nhận cọc → admin chốt bán, ghi hoa hồng 1,5% → admin ghi đã chi. Mỗi khách giữ tối đa 2 căn.

### Đặt chỗ bằng câu tự nhiên

CTV và đội trưởng không cần nhớ lệnh. Có thể nhắn "giữ căn B06 cho khách Trần Quốc Bảo 0938555777", "khách căn B05 chuyển cọc rồi" hoặc "huỷ giữ căn A03 giúp anh".

- AI chỉ **đề xuất**. Hệ thống kiểm tra trước (căn còn trống không, booking có phải của mình hoặc đội mình không), nhắc lại thông tin rồi hỏi CÓ / KHÔNG. Trả lời CÓ thì mới chạy đúng lệnh GIU / COC / HUY, với đủ kiểm tra và thông báo như khi tự gõ lệnh.
- Thiếu tên hoặc SĐT khách thì AI hỏi lại. Thông tin có thể gửi qua nhiều tin. Chỉ nói tên căn thì AI tự tìm mã booking.
- Đề xuất hết hạn sau 10 phút. Nếu nhắn chuyện khác thì đề xuất cũ bị bỏ, nên một chữ "ok" sau đó không chạy nhầm.
- Trong nhóm Zalo, AI không đặt chỗ.
- AI không làm các việc liên quan đến tiền: xác nhận cọc, chốt bán, chi hoa hồng vẫn do phòng kinh doanh làm.

Câu đội trưởng đã trả lời (`TL`) được lưu lại. Lần sau CTV cùng đội hỏi câu tương tự, AI trả lời luôn mà không phải hỏi lại đội trưởng.

## Đội trưởng xem CTV đã hỏi gì

Zalo chỉ có chat 1-1 giữa CTV và tài khoản AI, nên hệ thống tự ghi lại cuộc trò chuyện:

- `LS <số, tên hoặc SĐT CTV>` (ví dụ `LS 3`, `LS An`, `LS bich`): 20 tin gần nhất của một CTV, gồm tin CTV nhắn (👤), trợ lý trả lời (🤖) và thông báo hệ thống gửi cho CTV (🔔). Số CTV xem bằng `DS`.
- `LSDOI`: tóm tắt hôm nay cả đội hỏi trợ lý những gì. Có Claude thì AI gom theo chủ đề và nêu câu chưa trả lời được; chế độ offline thì liệt kê các câu hỏi gần nhất.
- Đội trưởng chỉ xem được CTV trong đội mình. Admin xem được mọi người (`LS <số>`) và mọi đội (`LSDOI <mã đội>`).
- CTV được báo khi đăng ký và trong phần trợ giúp rằng đội trưởng xem được nội dung trao đổi.
- Nhật ký nằm trong `data/chatlog/`, mỗi ngày một file, tự xoá sau `CHATLOG_DAYS` ngày (mặc định 90). Đây là nhật ký riêng, không ảnh hưởng phần AI nhớ ngữ cảnh (12 tin gần nhất).

## Đội trưởng nói chuyện trực tiếp với CTV

Zalo chỉ có chat 1-1 giữa CTV và bot, nên bot đứng giữa chuyển tin. Đội trưởng vẫn chỉ nhắn với bot.

- `NHAN <số hoặc tên CTV> <nội dung>` (ví dụ `NHAN Bích mai họp 3h`): gửi một tin cho CTV ("💬 Đội trưởng Lan: …"). CTV nhắn tiếp thì AI vẫn trả lời như thường.
- `VAO <số hoặc tên CTV>`: vào thẳng cuộc trò chuyện. **AI tạm dừng** với CTV đó; tin CTV gửi chuyển ngay cho đội trưởng, tin đội trưởng gõ chuyển cho CTV. Hai bên được báo khi bắt đầu và kết thúc.
- `RA`: kết thúc, AI trả lời tiếp. Im lặng quá `RELAY_IDLE_MIN` phút (mặc định 30) thì tự kết thúc, hai bên đều được báo. Phiên được lưu trong `data/db.json`, nên khởi động lại máy chủ vẫn tiếp tục; phiên quá hạn trong lúc máy chủ tắt thì vừa chạy lại là báo kết thúc cho hai bên.
- Trong phiên, muốn dùng lệnh thì thêm dấu `/`, ví dụ `/BKDOI`. Chỉ riêng `RA` không cần dấu `/`. CTV gõ "ra" là tin bình thường gửi đội trưởng.
- Tên gõ có dấu hay không dấu đều được, SĐT có dấu cách cũng được. Trùng tên thì bot liệt kê kèm số để chọn. `VAO` / `NHAN` kèm tên chỉ chạy khi tìm thấy người trong đội, nên câu thường như "vào lúc nào thì hết hạn giữ chỗ?" vẫn chuyển cho AI.
- Câu hỏi AI chuyển lên có sẵn gợi ý `VAO <số>` để trao đổi qua lại thay vì chỉ `TL` một câu.
- Đội trưởng chỉ `NHAN` / `VAO` được CTV đội mình. Admin được cả CTV lẫn đội trưởng. Mỗi người chỉ ở một phiên một lúc; CTV đang trả lời CÓ / KHÔNG cho đề xuất của AI thì phải chờ xác nhận xong.
- Lời đội trưởng được ghi vào trí nhớ AI của CTV, nên sau `RA` AI biết đội trưởng đã dặn gì. Mọi tin đều có trong `LS`.

## Bài kiểm tra cơ bản khi vào đội (giống web app)

Cùng luật với web app booking: CTV đăng ký xong làm **bài kiểm tra cơ bản 10 câu** ngay trong chat, **đúng từ 9 câu là tự vào đội**, hạng **Connector**.

- Bot hỏi từng câu, CTV trả lời A, B, C hoặc D. Gõ `DUNG` để tạm dừng, `BAI` để làm tiếp.
- 10 câu được bốc ngẫu nhiên, đáp án xáo thứ tự mỗi lượt. Chấm xong chỉ báo số câu đúng, không lộ đáp án. Trượt thì gõ `BAI` để làm lại đúng 10 câu đó.
- Trong lúc chưa vào đội, CTV không dùng được AI, nên không hỏi AI để "nhắc bài" được.
- Đội trưởng được báo khi CTV đăng ký, khi trượt lần đầu và khi qua bài. `CHO` hiện tiến độ từng người (đang làm câu mấy, đã làm mấy lần, cao nhất bao nhiêu). Như web app, `DUYET` không kích hoạt được CTV chưa qua bài; muốn loại thì `TUCHOI`.
- **Ngân hàng câu hỏi dùng chung với web app**: chạy `npm run import-quiz` để chép câu hỏi từ `../Web app booking/data/app.db` sang `data/quiz.json`. Lệnh này chỉ đọc CSDL web app, không sửa gì. Sửa câu hỏi trên web app xong thì chạy lại lệnh, bot nhận ngay không cần khởi động lại.
- Chưa có đủ 10 câu cơ bản thì bài kiểm tra tự tắt, CTV mới chờ đội trưởng `DUYET` như cũ.
- Hạng Partner và Elite (bài cao cấp, chuyên sâu kèm ảnh training, ảnh bài viết) chưa làm: cần bot nhận được ảnh qua Zalo.

## Link mời và mã QR của từng đội (giống web app)

Mã QR của tài khoản Zalo cá nhân không mang được mã đội, nên mỗi đội có một trang mời riêng, giống `#/register/<mã đội>` của web app:

1. Đội trưởng gõ `QR` để lấy link mời `/moi/<mã đội>` và trang mã QR `/qr/<mã đội>` (mở trên điện thoại cho CTV quét, hoặc in ra).
2. CTV quét QR. Trang hiện "Bạn sắp vào **Đội X**, đội trưởng **Y**" và ghi 1 lượt mở theo đội, theo máy.
3. CTV bấm nút: máy sao chép câu `DK D1-111 QR12345` rồi mở Zalo trợ lý. CTV dán vào, gõ thêm họ tên, SĐT rồi gửi.
4. Mã lượt `QR12345` cho hệ thống biết CTV này đến từ lượt quét QR của đội nào. Đội trưởng nhận tin "CTV mới đăng ký vào đội (qua link mời / QR)".

Đội trưởng gõ `TKQR` để xem số lượt quét, số máy, số CTV đăng ký qua QR (đã duyệt / chờ / từ chối) và số CTV gõ mã trực tiếp. Admin gõ `TKQR` để xem mọi đội. Như web app, `DK` chấp nhận cả **SĐT đội trưởng** thay cho mã đội, ví dụ `DK 0908000001 Nguyễn Văn An 0901234567`.

**Đưa trang mời ra Internet.** CTV ở ngoài mạng Tailscale nên trang mời phải mở được công khai:
- Trang mời chạy ở **cổng riêng** `PUBLIC_PORT` (mặc định 3301), chỉ có trang mời và ảnh QR. **Không** đưa cổng `PORT` (3300) ra ngoài: cổng đó có trang giả lập, gửi tin giả danh và toàn bộ dữ liệu.
- Dùng Cloudflare Tunnel có tên miền riêng, ví dụ `moi.<tên miền công ty>` → `http://localhost:3301`. Bản dùng thử (`trycloudflare.com`) đổi địa chỉ mỗi lần chạy, QR đã in sẽ hỏng.
- Điền `PUBLIC_URL` (địa chỉ trên) và `ZALO_BOT_PHONE` (số Zalo của trợ lý) trong `.env`, rồi khởi động lại.
- Lượt quét lưu ở `data/invites.jsonl`.

## Tự xác nhận cọc từ điện thoại giữ tài khoản

Điện thoại đăng nhập tài khoản ngân hàng công ty sẽ chuyển tiếp tin báo tiền vào (SMS hoặc thông báo của app ngân hàng) tới `POST /api/bank`. Hệ thống đối chiếu tin đó với booking.

**Khi nào tự xác nhận cọc:** phải đủ cả ba điều kiện:
1. nội dung chuyển khoản có mã booking đang giữ, ví dụ `BK8 Tran Van Tam`. Khi giữ chỗ, AI đã dặn CTV ghi đúng nội dung này;
2. số tiền bằng hoặc lớn hơn tiền cọc;
3. CTV đã báo cọc.

Thứ tự trước sau không quan trọng:
- CTV báo trước thì hệ thống chờ tiền về.
- Tiền về trước thì hệ thống nhắn CTV báo cọc. Trong lúc chờ, giữ chỗ không bị tự hết hạn.

Xác nhận xong, CTV và đội trưởng nhận thông báo. Admin nhận tin "Tự xác nhận cọc" kèm nội dung chuyển khoản; nếu sai thì gõ `HUY <mã>`.

**Không tự xác nhận, chỉ báo admin kiểm tra tay**, khi:
- chuyển thiếu tiền (CTV cũng được báo để nhắc khách chuyển thêm);
- nội dung không có mã booking;
- booking đã huỷ hoặc hết hạn;
- tin báo tiền ra.

Điện thoại gửi lặp cùng một tin thì chỉ tính một lần. Lệnh `XNCOC` vẫn dùng được như cũ.

### Cài trên điện thoại

- **Android:** cài một app chuyển tiếp SMS hoặc thông báo sang webhook, ví dụ SmsForwarder (mã nguồn mở), MacroDroid hoặc Tasker. Cài đặt như sau:
  - Điều kiện chạy: có SMS từ tên ngân hàng (ví dụ `Vietcombank`), hoặc có thông báo từ app ngân hàng.
  - Hành động: gửi HTTP POST tới `http://<IP máy chạy>:3300/api/bank?token=<BANK_TOKEN>`.
  - Nội dung gửi: JSON `{"from": "<tên người gửi>", "text": "<nội dung tin>"}`.
- **iPhone:** iPhone không cho app khác đọc thông báo của app ngân hàng. Chỉ chuyển tiếp được SMS, bằng Phím tắt → Tự động hoá → Tin nhắn từ <tên ngân hàng> → hành động "Lấy nội dung URL" (phương thức POST, gửi như trên).
- `BANK_TOKEN` nằm trong `.env`. Đặt `BANK_SENDERS` (ví dụ `Vietcombank,TCB`) để bỏ qua tin từ người gửi khác.
- **Kết nối mạng:**
  - Điện thoại và máy chạy chung Wi-Fi: dùng IP nội bộ của máy (`ipconfig`). Windows có thể hỏi cho phép Node qua tường lửa.
  - Khác mạng: cần đưa máy chủ ra Internet có HTTPS, ví dụ Cloudflare Tunnel.
- **Cổng nhận tin còn nhận JSON có sẵn số tiền:** `{"amount": 100000000, "content": "BK8 ..."}`. Dạng này hợp với các dịch vụ webhook ngân hàng (SePay, Casso…). Cần kiểm tra đúng định dạng của dịch vụ trước khi dùng.

**Lưu ý an toàn**
- SMS có thể bị giả tên ngân hàng bằng trạm phát sóng giả. Nên ưu tiên lấy thông báo từ app ngân hàng, hoặc dùng dịch vụ webhook ngân hàng chính thức.
- Giữ kín `BANK_TOKEN`: ai có khoá này là gửi được tin giả.
- Nút "Gửi tin ngân hàng" trên trang giả lập tự tắt khi bật Zalo thật (`ZALO_ENABLED=1`).

## Giỏ hàng lấy từ web app booking

Đặt `WEBAPP_DB` trong `.env` là đường dẫn tới file dữ liệu của web app, ví dụ `WEBAPP_DB=../Web app booking/data/app.db`. Trợ lý sẽ:

- Đọc dự án đang mở (tên, vị trí, chủ đầu tư, % hoa hồng, giờ giữ tạm, tiền cọc, tài khoản nhận cọc nếu có) và toàn bộ căn (mã, block, loại, diện tích, hướng, giá, trạng thái). Bỏ qua dự án đã đóng.
- Đọc lại mỗi `WEBAPP_SYNC_MIN` phút (mặc định 5). Admin gõ `DONGBO` để lấy ngay.
- **Chỉ đọc**: mở file ở chế độ read-only, không bao giờ ghi vào web app.
- Mã căn gõ có hay không có gạch đều được: `CAN A01` = `CAN A-01`. `GIO` tóm tắt từng dự án, `GIO A` / `GIO T1` lọc theo block ("Khu A", "Tháp T1").
- Hoa hồng, giữ tạm, tiền cọc của từng dự án lấy theo web app. AI được dặn coi đây là số chính thức, ưu tiên hơn tài liệu trong `knowledge/`.
- Để trống `WEBAPP_DB` thì dùng giỏ hàng mẫu như trước.

**Lưu ý quan trọng: hai bên chưa ghi chung một chỗ.** Căn giữ, cọc hoặc bán trên web app thì vài phút sau bên Zalo thấy và không cho giữ nữa. Nhưng căn giữ qua Zalo thì **web app không biết**, vì trợ lý không ghi sang. Để giảm rủi ro bán trùng:

- Căn đang có booking trên Zalo không bị dữ liệu web app ghi đè. Nếu web app cũng giữ, cọc, bán hoặc khoá đúng căn đó, admin và đội trưởng của CTV nhận cảnh báo "⚠️ Căn … web app đang ghi …" (mỗi trường hợp báo một lần).
- Căn đang có booking trên Zalo mà web app xoá đi thì vẫn giữ lại để booking không mất.
- Muốn chắc chắn không trùng thì phải ghi booking Zalo sang web app (qua API của web app). Việc này chưa làm.

## Kiến thức cho AI

Đặt file `.md` / `.txt` (bảng giá, chính sách, FAQ) vào thư mục `knowledge/`. File `du-an-mau.md` chỉ là **số liệu giả**, cần thay bằng tài liệu thật.

## Nối Zalo cá nhân (thử nghiệm)

> Dùng thư viện không chính thức `zca-js`, **trái điều khoản Zalo, tài khoản có thể bị khoá**. Dùng SIM riêng, quy mô nhỏ.

1. `npm install zca-js`
2. Trong `.env`: `ZALO_ENABLED=1`, đổi `ADMIN_CODE`
3. `npm start`, mở `data/zalo-qr.png`, quét bằng Zalo của tài khoản AI
4. Từ Zalo của bạn, nhắn cho tài khoản AI: `ADMIN <mã admin>` rồi `MOI` để lấy mã mời đội trưởng

Trong nhóm Zalo, AI chỉ trả lời khi tin nhắn bắt đầu bằng `@AI` / `AI ơi`, hoặc khi được tag. Trong nhóm chỉ dùng được câu hỏi chung, `GIO`, `CAN`; các lệnh có dữ liệu riêng (SĐT khách, hoa hồng, danh sách đội) phải nhắn riêng.

## Cấu trúc

- `src/core.js`: lõi (đội, CTV, phân quyền, chuyển câu hỏi). Không phụ thuộc Zalo.
- `src/booking.js`: giỏ hàng, giữ chỗ, cọc, hoa hồng.
- `src/ai.js`: Claude API, hoặc chế độ offline.
- `src/sim.js` + `public/`: kênh giả lập.
- `src/zalo-personal.js`: kênh Zalo cá nhân. Sau này thêm `zalo-oa.js` cùng giao diện `sendUser()` là chuyển sang OA.
- `src/quiz.js` + `scripts/import-quiz.js`: bài kiểm tra cơ bản, chép câu hỏi từ web app.
- `src/invite.js`: link mời, mã QR, thống kê lượt quét (cổng công khai riêng).
- `src/chatlog.js`: nhật ký trò chuyện cho `LS` / `LSDOI`.
- `data/db.json`, `data/chatlog/`: dữ liệu (không đưa lên git).
- `test/`: `npm test`.
