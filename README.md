# AI Zalo cho đội NMG (prototype)

Cơ chế: **AI → {Người hỗ trợ 1, Người hỗ trợ 2, …} → {NMG}**, cùng cơ cấu web app booking (dự án → căn → booking → hoa hồng) nhưng chơi trên Zalo. Mọi người chỉ nhắn với một tài khoản Zalo (tài khoản AI). AI biết người nhắn là ai, thuộc đội nào, tự trả lời hoặc chuyển đúng người hỗ trợ.

## Chạy thử

```powershell
npm install
npm start
```

Mở http://localhost:3300 để xem trang giả lập. Mỗi khung chat là một người; bấm tên ở "Người hỗ trợ và NMG" để mở khung của người đó. Nút "Thêm người chưa đăng ký" để thử cú pháp `DK`.

## Dữ liệu thử (số liệu giả)

Nút "Dựng lại dữ liệu mẫu" tạo:

- Admin: Phòng Kinh doanh
- 4 đội: Quận 7 `D1-111` (người hỗ trợ Trần Thị Lan), Thủ Đức `D2-222` (người hỗ trợ Lê Văn Hùng), Bình Thạnh `D3-333` (người hỗ trợ Phạm Minh Tuấn), Gò Vấp `D4-444` (người hỗ trợ Nguyễn Thu Hà)
- 13 NMG, trong đó NMG 1 (Nguyễn Văn An) ở đội 1; NMG 2 (Phạm Thu Dung), NMG 3 (Hoàng Minh Đức) ở đội 2; Trương Văn Khoa đang chờ duyệt ở đội 2
- 36 căn block A/B/C, giá khớp bảng giá trong `test/knowledge/du-an-mau.md`; A12 đang khoá
- 7 booking đủ trạng thái: đang giữ (BK1), sắp hết hạn (BK2), đã cọc (BK3), đã báo cọc chờ xác nhận (BK4), đã bán chờ chi hoa hồng (BK5), đã bán đã chi (BK6), đã huỷ (BK7)

Chưa có `ANTHROPIC_API_KEY` thì AI chạy **chế độ offline**: tìm đoạn khớp trong tài liệu, không khớp thì chuyển cho người hỗ trợ. Có key thì dùng Claude: sao chép `.env.example` thành `.env` rồi điền key.

## Cú pháp

Từ 25/12/2026 tin bot gửi **không còn hiện lệnh hay mã** (mã người hỗ trợ, câu hỏi, ảnh, số NMG); chỉ còn mã căn, mã booking trong nội dung chuyển khoản cọc và mã mời dùng một lần cho người hỗ trợ mới. Mọi người nhắn câu thường, bot tự hiểu; việc quan trọng thì bot hỏi lại rồi mới làm. Các lệnh dưới đây là tham khảo, gõ vẫn chạy.

| Ai | Lệnh |
|---|---|
| Người mới | `DK <mã người hỗ trợ> <họ tên> <SĐT>` để làm NMG, rồi làm bài kiểm tra (trả lời `A`–`D`, `DUNG`, `LÀM BÀI`) · `HT <mã mời>` để làm người hỗ trợ |
| NMG | Nhắn tự do thì AI trả lời (AI đọc được giỏ hàng trực tiếp) · `GIO` / `GIO B` · `CAN <mã căn>` · `GIU <mã căn> <tên khách> <SĐT khách>` · `COC <mã booking>` · `HUY <mã booking>` · `BK` · `HH` · `GAP <nội dung>` · `TOI` |
| Người hỗ trợ | `DS` · `CHO` · `DUYET <số>` / `TUCHOI <số>` · `TB <nội dung>` · `CH` · `TL <mã> <nội dung>` · `MA` · `BKNMG` · `LS <số NMG>` · `LSNMG` · `QR` · `TKQR` · `NHAN <số> <nội dung>` · `VAO <số>` / `RA` · các lệnh giỏ hàng như NMG |
| Admin | `ADMIN <mã admin>` (lần đầu) · `MOI` · `DSHT` · `TBALL` · `TBHT` · `CH` · `TL` · `CHUYEN <số NMG> <mã người hỗ trợ>` · `GIO` · `BKALL` · `XNCOC <mã>` · `BAN <mã>` · `TRAHH <mã>` · `HUY <mã>` · `LS <số>` · `LSNMG <mã người hỗ trợ>` · `TKQR` · `NHAN` · `VAO` / `RA` · `DONGBO` |

Lệnh chỉ chạy khi đúng dạng tham số (ví dụ `CAN B05`, `TOI` không kèm chữ). Câu tự nhiên như "căn góc giá bao nhiêu", "tôi muốn hỏi…" được chuyển cho AI.

Luồng booking giống web app: giữ tạm 24 giờ (còn 1 giờ mà chưa báo cọc thì hỏi khéo một lần, hết hạn tự trả căn) → NMG báo cọc → admin xác nhận cọc → admin chốt bán, ghi hoa hồng 1,5% → admin ghi đã chi. Mỗi khách giữ tối đa 2 căn.

### Đặt chỗ bằng câu tự nhiên

NMG và người hỗ trợ không cần nhớ lệnh. Có thể nhắn "giữ căn B06 cho khách Trần Quốc Bảo 0938555777", "khách căn B05 chuyển cọc rồi" hoặc "huỷ giữ căn A03 giúp anh".

- **Giữ chỗ và báo cọc** bằng câu thường: hệ thống kiểm tra (căn còn nhận giữ không, đủ tên và SĐT khách, booking có phải của mình không) rồi chạy luôn lệnh GIU / COC, kết quả nhắc lại căn, khách, SĐT. **Huỷ booking** thì nhắc lại rồi hỏi CÓ / KHÔNG, trả lời CÓ mới huỷ. Nói muốn xem giỏ hàng, căn, booking, hoa hồng thì chạy luôn GIỎ / CĂN / BK / HH.
- Thiếu tên hoặc SĐT khách thì AI hỏi lại. Thông tin có thể gửi qua nhiều tin. Chỉ nói tên căn thì AI tự tìm mã booking.
- Đề xuất hết hạn sau 10 phút. Nếu nhắn chuyện khác thì đề xuất cũ bị bỏ, nên một chữ "ok" sau đó không chạy nhầm.
- Trong nhóm Zalo, AI không đặt chỗ.
- AI không làm các việc liên quan đến tiền: xác nhận cọc, chốt bán, chi hoa hồng vẫn do phòng kinh doanh làm.

Câu AI chưa biết được **chuyển âm thầm** cho người hỗ trợ: NMG chỉ thấy phần em trả lời được và câu hẹn xin thông tin, không thấy mã câu hỏi. Người hỗ trợ trả lời bằng `TL <mã> <nội dung>`, trợ lý viết lại bằng lời của mình rồi gửi NMG (không nêu ai trả lời) và cho người hỗ trợ xem lại tin đã gửi. Bản viết lại thiếu hoặc sai con số thì bot gửi nguyên văn.

Câu người hỗ trợ đã trả lời (`TL`) được lưu lại. Lần sau NMG cùng đội hỏi câu tương tự, AI trả lời luôn mà không phải hỏi lại người hỗ trợ.

## Chạy bot hằng ngày (chạy nền)

| Lệnh (mở PowerShell trong thư mục dự án) | Tác dụng |
|---|---|
| `node scripts/bot.js bat` | Bật bot, không cần giữ cửa sổ nào mở |
| `node scripts/bot.js tat` | Tắt hẳn |
| `node scripts/bot.js khoi-dong-lai` | Chạy lại sau khi sửa code hoặc `.env` |
| `node scripts/bot.js xem` | Đang chạy không, và các dòng nhật ký cuối |

- Bot lỗi thoát ra thì tự chạy lại. Nhật ký: `data/logs/bot-<ngày>.log`, giữ 30 ngày.
- Tự bật khi đăng nhập Windows: lối tắt `AI Zalo CTV` trong thư mục Startup (mở bằng `shell:startup`) chạy lệnh `bat`. Xoá lối tắt là thôi tự bật.
- Sao lưu: mỗi ngày một bản vào `data/sao-luu/<ngày>/`, giữ `BACKUP_DAYS` bản (14). Khôi phục: `tat`, chép `db.json` của ngày cần lấy đè lên `data/db.json`, rồi `bat`. Ảnh NMG gửi và phiên đăng nhập Zalo không nằm trong bản sao lưu.
- Cổng 3300 chỉ mở được trên máy chạy bot. Từ máy khác chỉ gọi được `POST /api/bank` (phải có `BANK_TOKEN`), và `/admin` khi đã đặt `ADMIN_WEB_PASSWORD`.

## Trang admin (web)

Mở http://localhost:3300/admin trên máy chạy bot. Chủ yếu để theo dõi; sửa được giỏ hàng và dọn dữ liệu thử. Tự cập nhật 15 giây một lần, tự theo nền sáng / tối của máy.

- **Tổng quan**: số NMG, booking, việc cần xử lý (câu hỏi chưa trả lời, cọc chờ xác nhận, chờ duyệt hạng), giỏ hàng, suất từng hạng, ai vừa nhắn.
- **Giỏ hàng**: bấm “+ Dự án mới” để tạo dự án, sửa giá ngay trong bảng, dán nhiều căn từ Excel.
- **Hội thoại**: chọn một người để xem toàn bộ tin theo ngày, phân loại màu: NMG hỏi trợ lý, trợ lý trả lời, **người hỗ trợ ↔ NMG** (NHẮN, trò chuyện trực tiếp VÀO, trả lời câu hỏi), thông báo hệ thống. Lọc "AI ↔ NMG" / "Người hỗ trợ ↔ NMG", xem 7 / 30 / 90 ngày (nhật ký giữ `CHATLOG_DAYS` ngày).
- **NMG gia nhập đội**: ngày vào, đội, **qua người hỗ trợ nào**, cách vào (quét QR / link mời, gõ mã người hỗ trợ, gõ SĐT hoặc nhắn tên người hỗ trợ, admin chuyển đội), hạng, còn trong đội hay đã rời.
- **Câu hỏi chuyển lên**: các câu AI chuyển người hỗ trợ / admin và câu trả lời.
- **Tạo người hỗ trợ bằng số Zalo** (không cần mã mời, bot không tự nhắn cho người đó): `POST /api/admin/find-zalo` với `{ phone }` trả tên Zalo và `userId` để kiểm tra đúng người, rồi `POST /api/admin/create-leader` với `{ phone, userId, name, teamName }`. Muốn bot gửi lời chào kèm ảnh QR (mỗi người một lần): `POST /api/admin/welcome-leader?key=zalo:<userId>`. Cần header `X-Admin: 1`.
- Mã admin (`ADMIN <mã>`) không được ghi vào nhật ký.
- **Xem từ xa**: đặt `ADMIN_WEB_PASSWORD` (mật khẩu dài) trong `.env`, đăng nhập bằng tên `admin`. Chưa đặt mật khẩu thì mọi truy cập đi qua Cloudflare / mạng khác đều bị chặn. Lưu ý: cổng 3300 còn có trang giả lập (gửi tin với tư cách bất kỳ ai), nên khi đưa ra Internet phải tách trang admin sang cổng riêng hoặc tắt trang giả lập, không mở thẳng cổng 3300.

## Người hỗ trợ xem NMG đã hỏi gì

Zalo chỉ có chat 1-1 giữa NMG và tài khoản AI, nên hệ thống tự ghi lại cuộc trò chuyện:

- `LS <số, tên hoặc SĐT NMG>` (ví dụ `LS 3`, `LS An`, `LS bich`): 20 tin gần nhất của một NMG, gồm tin NMG nhắn (👤), trợ lý trả lời (🤖) và thông báo hệ thống gửi cho NMG (🔔). Số NMG xem bằng `DS`.
- `LSNMG`: tóm tắt hôm nay các NMG mình hỗ trợ hỏi trợ lý những gì. Có Claude thì AI gom theo chủ đề và nêu câu chưa trả lời được; chế độ offline thì liệt kê các câu hỏi gần nhất.
- Người hỗ trợ chỉ xem được NMG mình hỗ trợ. Admin xem được mọi người (`LS <số>`) và mọi đội (`LSNMG <mã người hỗ trợ>`).
- NMG được báo khi đăng ký và trong phần trợ giúp rằng người hỗ trợ xem được nội dung trao đổi.
- Nhật ký nằm trong `data/chatlog/`, mỗi ngày một file, tự xoá sau `CHATLOG_DAYS` ngày (mặc định 90). Đây là nhật ký riêng, không ảnh hưởng phần AI nhớ ngữ cảnh (12 tin gần nhất).

## Người hỗ trợ nói chuyện trực tiếp với NMG

Zalo chỉ có chat 1-1 giữa NMG và bot, nên bot đứng giữa chuyển tin. Người hỗ trợ vẫn chỉ nhắn với bot.

- `NHAN <số hoặc tên NMG> <nội dung>` (ví dụ `NHAN Bích mai họp 3h`): gửi một tin cho NMG ("💬 Người hỗ trợ Lan: …"). NMG nhắn tiếp thì AI vẫn trả lời như thường.
- `VAO <số hoặc tên NMG>`: vào thẳng cuộc trò chuyện. **AI tạm dừng** với NMG đó; tin NMG gửi chuyển ngay cho người hỗ trợ, tin người hỗ trợ gõ chuyển cho NMG. Hai bên được báo khi bắt đầu và kết thúc.
- `RA`: kết thúc, AI trả lời tiếp. Im lặng quá `RELAY_IDLE_MIN` phút (mặc định 30) thì tự kết thúc, hai bên đều được báo. Phiên được lưu trong `data/db.json`, nên khởi động lại máy chủ vẫn tiếp tục; phiên quá hạn trong lúc máy chủ tắt thì vừa chạy lại là báo kết thúc cho hai bên.
- Trong phiên, muốn dùng lệnh thì thêm dấu `/`, ví dụ `/BKNMG`. Chỉ riêng `RA` không cần dấu `/`. NMG gõ "ra" là tin bình thường gửi người hỗ trợ.
- Tên gõ có dấu hay không dấu đều được, SĐT có dấu cách cũng được. Trùng tên thì bot liệt kê kèm số để chọn. `VAO` / `NHAN` kèm tên chỉ chạy khi tìm thấy người trong đội, nên câu thường như "vào lúc nào thì hết hạn giữ chỗ?" vẫn chuyển cho AI.
- Câu hỏi AI chuyển lên: người hỗ trợ trả lời ngay tại chỗ; cần trao đổi qua lại thì `VAO`.
- Người hỗ trợ chỉ `NHAN` / `VAO` được NMG mình hỗ trợ. Admin được cả NMG lẫn người hỗ trợ. Mỗi người chỉ ở một phiên một lúc; NMG đang trả lời CÓ / KHÔNG cho đề xuất của AI thì phải chờ xác nhận xong.
- Lời người hỗ trợ được ghi vào trí nhớ AI của NMG, nên sau `RA` AI biết người hỗ trợ đã dặn gì. Mọi tin đều có trong `LS`.

## Đăng ký và 3 hạng NMG (lộ trình NMG Villa Ny'ah)

NMG gửi `ĐK <mã người hỗ trợ> <họ tên> <SĐT>` (hoặc quét QR) là **vào đội ngay**, chưa có hạng: hỏi trợ lý mọi thứ được, xem `GIỎ`, `CĂN` được, chưa giữ chỗ được. Ba hạng tên là **M1, M2, M3** theo bàn Tablen "Villa Ny'ah SSOT"; tên cũ Connector / Partner / Elite đã bỏ (25/12/2026), ai còn hỏi bằng tên cũ thì trợ lý vẫn hiểu.

| Hạng | Điều kiện bot đang đo | Phí NMG | Quyền riêng |
|---|---|---|---|
| M1 (mục tiêu 200) | Đúng 5 câu cơ bản + ảnh training được duyệt + ảnh 1 tin đăng được duyệt, **đủ là tự lên** | 2,5% | Giữ chỗ cho khách |
| M2 (tối đa 65) | Bài cao cấp 10 câu + bài đăng được duyệt trong 7 ngày + 2 khách quan tâm trong 30 ngày, **người hỗ trợ duyệt** | 2,5% | 1 căn độc quyền, thêm 0,5% khi căn bán được (tự bán: tổng 3%) |
| M3 (tối đa 24) | Bài chuyên sâu 10 câu + 4 bài viết được duyệt trong tháng + 2 lượt khách tham quan trong 30 ngày, **người hỗ trợ duyệt** | 3,5% mọi căn (tự bán căn độc quyền vẫn 3,5%) | Thêm 1 căn độc quyền Villa Sông, nhận data khách quảng cáo |

- **Duyệt lên hạng:** đủ điều kiện thì bot báo NMG và người hỗ trợ một lần. Người hỗ trợ gõ `LÊN HẠNG` để xem danh sách, `LÊN HẠNG <số>` để duyệt. Thiếu điều kiện hoặc hết suất thì bot không cho duyệt.
- **Phí theo hạng** chỉ áp dụng cho dự án chọn "Theo hạng NMG" trong thẻ Giỏ hàng của trang admin; dự án chọn "Cố định" vẫn tính theo % của dự án. Mức phí chốt lúc giữ chỗ.
- **Căn độc quyền:** người hỗ trợ hoặc admin `ĐỘC QUYỀN <mã căn> <số NMG>`, `THU HỒI <mã căn> <lý do>`. Căn Villa Sông nhận ra theo chữ "Villa Sông" trong loại căn, khu hoặc ghi chú. Mỗi kỳ 30 ngày cần 2 ảnh khách tham quan được duyệt, thiếu thì tự về rổ chung (căn đang có cọc thì giữ nguyên). Phí 0,5% là một dòng hoa hồng riêng, ghi khi chốt bán.
- **Hỗ trợ chéo:** NMG khác giữ căn độc quyền thì bot báo người quản lý căn vào hỗ trợ (không gửi SĐT khách). Cọc xong, người bán gõ `HỖ TRỢ <mã booking> CÓ` hoặc `KHÔNG`; báo KHÔNG thì admin quyết bằng `TRẢ PHÍ` / `THU PHÍ <mã booking>`. Không trả lời thì phí vẫn được nhận.
- **Data quảng cáo:** admin `DATA <số NMG> <tên khách> <SĐT>` (chỉ M3). NMG gọi xong gõ `ĐÃ GỌI <mã>` trong 15 phút; lỡ 3 lần liên tiếp thì khoá, admin `MỞ KHOÁ <số NMG>`.
- **Khách quan tâm:** NMG gõ `KH <tên> <SĐT>` hoặc nhắn câu thường.
- Trang admin có thẻ **Cơ chế NMG** để theo dõi: suất từng hạng, tiến độ từng người, căn độc quyền, data.
- **Bộ câu hỏi:** soạn trong `quiz/villa-nyah.json` (5 câu quy trình cho M1, nguyên văn Tablen, không xáo; 10 câu khó cho M2; 15 câu dễ về dự án để dành trong `du_phong`, bot chưa dùng; đáp án đầu tiên là đáp án đúng, bot tự xáo). Sửa xong chạy `node scripts/nap-cau-hoi.js`, bot nhận ngay. Bài chuyên sâu (M3) vẫn dùng câu chép từ web app.
- `LB` (LÀM BÀI): làm bài kế tiếp (cơ bản → cao cấp → chuyên sâu). Bot chấm ngay từng câu: đúng thì "Tuyệt vời quá! Mình trả lời đúng rồi" và ra câu mới; sai thì "Rất tiếc! Đáp án không chính xác" và hỏi lại câu đó (không lộ đáp án). Đúng hết là qua; người hỗ trợ thấy số lần chọn sai. `DỪNG` để tạm dừng, `LT` để làm tiếp. Đang làm dở vẫn hỏi AI được.
- **Lệnh tắt 2 chữ cái cho NMG** (chữ cái đầu của lệnh nhiều chữ, hoa / thường đều được): `LB` làm bài · `LT` làm tiếp · `LL` làm lại · `NH` nâng hạng · `XA` / `XC` xưng anh / chị. Người hỗ trợ chỉ có một lệnh tắt: `TC <số NMG>` để từ chối NMG (mời rời đội); còn lại người hỗ trợ và admin gõ lệnh đầy đủ (DUYỆT ẢNH, TỪ CHỐI ẢNH, DUYỆT TẤT CẢ, ĐỒNG BỘ…) để tránh nhầm. Lệnh đầy đủ vẫn dùng được cho mọi người.
- `NH` (NÂNG HẠNG, hoặc hỏi "muốn lên M2 thì làm sao"): hạng hiện tại và còn thiếu điều kiện nào.
- **Ảnh**: NMG gửi ảnh vào khung chat. Ghi chữ kèm ảnh để chọn loại: "training", "bài viết", "khách tham quan <tên> <SĐT>" (từ M1). Không ghi gì thì người chưa có hạng và chưa gửi ảnh training được tính là training, còn lại là bài viết. Bot lưu ảnh vào `data/proofs/`, chuyển ảnh cho người hỗ trợ kèm tên NMG và loại ảnh.
- Người hỗ trợ nhắn câu thường ("duyệt ảnh của An", "duyệt hết ảnh"), hoặc gõ `ẢNH` xem ảnh chờ duyệt, `DUYỆT ẢNH <mã>`, `TỪ CHỐI ẢNH <mã> <lý do>` (bắt buộc lý do). Duyệt đủ thì NMG tự lên M1; với M2, M3 người hỗ trợ được báo để duyệt lên hạng.
- **Đầu mỗi tháng** (máy chủ kiểm tra mỗi giờ): M3 nào tháng trước chưa đủ 4 bài được duyệt thì về M2 (trả căn Villa Sông); người hỗ trợ duyệt muộn đủ bài tháng đó thì tự trả lại M3.
- `CHỜ` của người hỗ trợ: NMG chưa lên M1 và tiến độ làm bài. `TỪ CHỐI <số>`: ngừng hỗ trợ NMG. Admin `DUYỆT <số/tên>`: cho lên M1 không cần bài.
- **Ngân hàng câu hỏi dùng chung với web app**: `npm run import-quiz` chép từ `../Web app booking/data/app.db` sang `data/quiz.json` (chỉ đọc web app). Bot chưa có đủ câu hỏi cơ bản thì đăng ký xong là M1 luôn.
- Quy tắc hạng và quyền lợi cho AI trả lời nằm ở `knowledge/hang-ctv.md` (theo Tablen, cập nhật 25/12/2026; Tablen đổi thì sửa file này cùng BENEFITS trong `src/core.js`).
- Hạng và mức phí trên bot và trên web app **chưa đồng bộ** với nhau: web app vẫn theo luật cũ.

## Lệnh có dấu

Gõ có dấu hay không dấu đều được (`giữ` = `GIU`, `từ chối 7` = `TUCHOI 7`). Tên người, mã căn và chữ do người gõ không bị đổi.

## Link mời và mã QR của từng đội (giống web app)

Mã QR của tài khoản Zalo cá nhân không mang được mã người hỗ trợ, nên mỗi đội có một trang mời riêng, giống `#/register/<mã người hỗ trợ>` của web app:

1. Người hỗ trợ gõ `QR` để lấy link mời `/moi/<mã người hỗ trợ>` và trang mã QR `/qr/<mã người hỗ trợ>` (mở trên điện thoại cho NMG quét, hoặc in ra).
2. NMG quét QR. Trang hiện "Bạn sắp vào **Đội X**, người hỗ trợ **Y**" và ghi 1 lượt mở theo đội, theo máy.
3. NMG bấm nút: máy sao chép câu `DK D1-111 QR12345` rồi mở Zalo trợ lý. NMG dán vào, gõ thêm họ tên, SĐT rồi gửi.
4. Mã lượt `QR12345` cho hệ thống biết NMG này đến từ lượt quét QR của đội nào. Người hỗ trợ nhận tin "NMG mới đăng ký vào đội (qua link mời / QR)".

Người hỗ trợ gõ `TKQR` để xem số lượt quét, số máy, số NMG đăng ký qua QR (đã duyệt / chờ / từ chối) và số NMG gõ mã trực tiếp. Admin gõ `TKQR` để xem mọi đội. Như web app, `DK` chấp nhận cả **SĐT người hỗ trợ** thay cho mã người hỗ trợ, ví dụ `DK 0908000001 Nguyễn Văn An 0901234567`.

**Đưa trang mời ra Internet.** NMG ở ngoài mạng Tailscale nên trang mời phải mở được công khai:
- Trang mời chạy ở **cổng riêng** `PUBLIC_PORT` (mặc định 3301), chỉ có trang mời và ảnh QR. **Không** đưa cổng `PORT` (3300) ra ngoài: cổng đó có trang giả lập, gửi tin giả danh và toàn bộ dữ liệu.
- Dùng Cloudflare Tunnel có tên miền riêng, ví dụ `moi.<tên miền công ty>` → `http://localhost:3301`. Bản dùng thử (`trycloudflare.com`) đổi địa chỉ mỗi lần chạy, QR đã in sẽ hỏng.
- Điền `PUBLIC_URL` (địa chỉ trên) và `ZALO_BOT_PHONE` (số Zalo của trợ lý) trong `.env`, rồi khởi động lại.
- Lượt quét lưu ở `data/invites.jsonl`.

**Trang mời tĩnh trên Vercel (đang dùng).** `web-moi/` là bản trang mời không cần máy này: đặt `PUBLIC_URL` là địa chỉ Vercel và `INVITE_STATIC=1`. Trang chỉ có mã người hỗ trợ lấy từ link, không có tên đội hay dữ liệu, nên đội mới dùng được ngay không phải đưa lên lại. Đổi lại không đếm được lượt mở, `TKQR` chỉ đếm NMG đăng ký qua QR. Số Zalo của trợ lý nằm ở `web-moi/public/config.js` (không lên git): `window.ZALO_BOT = "<số>";`

## Tự xác nhận cọc từ điện thoại giữ tài khoản

Điện thoại đăng nhập tài khoản ngân hàng công ty sẽ chuyển tiếp tin báo tiền vào (SMS hoặc thông báo của app ngân hàng) tới `POST /api/bank`. Hệ thống đối chiếu tin đó với booking.

**Khi nào tự xác nhận cọc:** phải đủ cả ba điều kiện:
1. nội dung chuyển khoản có mã booking đang giữ, ví dụ `BK8 Tran Van Tam`. Khi giữ chỗ, AI đã dặn NMG ghi đúng nội dung này;
2. số tiền bằng hoặc lớn hơn tiền cọc;
3. NMG đã báo cọc.

Thứ tự trước sau không quan trọng:
- NMG báo trước thì hệ thống chờ tiền về.
- Tiền về trước thì hệ thống nhắn NMG báo cọc. Trong lúc chờ, giữ chỗ không bị tự hết hạn.

Xác nhận xong, NMG và người hỗ trợ nhận thông báo. Admin nhận tin "Tự xác nhận cọc" kèm nội dung chuyển khoản; nếu sai thì gõ `HUY <mã>`.

**Không tự xác nhận, chỉ báo admin kiểm tra tay**, khi:
- chuyển thiếu tiền (NMG cũng được báo để nhắc khách chuyển thêm);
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

- Căn đang có booking trên Zalo không bị dữ liệu web app ghi đè. Nếu web app cũng giữ, cọc, bán hoặc khoá đúng căn đó, admin và người hỗ trợ của NMG nhận cảnh báo "⚠️ Căn … web app đang ghi …" (mỗi trường hợp báo một lần).
- Căn đang có booking trên Zalo mà web app xoá đi thì vẫn giữ lại để booking không mất.
- Muốn chắc chắn không trùng thì phải ghi booking Zalo sang web app (qua API của web app). Việc này chưa làm.

Tin bot gửi và trang admin gọi người bán hàng là **NMG** (nhà môi giới), kể cả 5 câu hỏi cơ bản lên M1 (trên Tablen còn ghi CTV: khi chép lại từ Tablen thì đổi thành NMG). Bot tự đổi chữ CTV thành NMG trong mọi tin gửi đi, trừ lời do người viết. Trong mã nguồn vai trò vẫn tên là `ctv`.

Danh thiếp Zalo: bot đọc tên và số trong danh thiếp như người dùng tự gõ (đăng ký, giữ chỗ, ghi khách). Zalo giấu số thì bot nhờ gõ số.

Cách gọi anh / chị: lấy từ hồ sơ Zalo; Zalo không có thì nhớ theo cách người đó tự xưng khi trò chuyện; gõ `XUNG ANH` / `XUNG CHI` để chọn lại.

## Cập nhật từ Tablen SSOT

Nguồn chính của Villa Ny'ah là bàn Tablen "Villa Ny'ah SSOT". `node scripts/ssot.js` cho biết bàn có gì mới so với lần đọc trước (chỉ đọc, cần Google Drive for Desktop); cập nhật bot xong thì `node scripts/ssot.js luu`. Bot không tự đọc Tablen.

## Kiến thức cho AI

Đặt file `.md` / `.txt` (bảng giá, chính sách, FAQ) vào thư mục `knowledge/`. Bot đọc mọi file trong thư mục này, nên chỉ để tài liệu thật, đã duyệt. Tài liệu mẫu **số liệu giả** nằm ở `test/knowledge/`, chỉ dùng cho test.

## Nối Zalo cá nhân (thử nghiệm)

> Dùng thư viện không chính thức `zca-js`, **trái điều khoản Zalo, tài khoản có thể bị khoá**. Dùng SIM riêng, quy mô nhỏ.

1. `npm install zca-js@2.2.0`
2. Trong `.env`: `ZALO_ENABLED=1`, đổi `ADMIN_CODE`, đặt `ZALO_BOT_PHONE`
3. `npm start` (PowerShell chặn npm thì chạy `node --env-file-if-exists=.env src/index.js`), mở http://localhost:3300/zalo, quét mã QR bằng Zalo của tài khoản trợ lý. Phiên đăng nhập được lưu, lần sau không phải quét.
4. Từ Zalo của bạn, nhắn cho tài khoản AI: `ADMIN <mã admin>` rồi `MOI` để lấy mã mời người hỗ trợ

- **Tự nối lại**: mất kết nối thì bot tự đăng nhập lại, chờ tăng dần 15 giây → tối đa 10 phút (số bot bị mở ở Zalo Web / Zalo PC thì chờ ít nhất 2 phút). Tin chưa gửi được giữ lại gửi sau. Phiên hỏng hẳn thì /zalo hiện mã QR mới. **Đừng mở số trợ lý trên Zalo Web / Zalo PC.**
- Xưng hô "anh" / "chị" theo giới tính trong hồ sơ Zalo; NMG tự đổi bằng `XƯNG ANH` / `XƯNG CHỊ`.
- Người hỗ trợ gõ `QR` nhận ảnh mã QR mời NMG ngay trong Zalo.
- Lời chào đăng ký không nói tên đội / người hỗ trợ với NMG (chỉ người hỗ trợ và trang admin thấy). Có SĐT rồi mới gửi câu "Chúc mừng … đã trở thành NMG chính thức của Villa Ny'ah".
- Người mới chưa gửi câu đăng ký: bot chào và hỏi một câu có muốn làm NMG không, đồng ý là đăng ký luôn, không hỏi ai giới thiệu; admin phân người hỗ trợ sau. Tự nhắn tên người hỗ trợ (hoặc mã) thì vào đúng đội.
- Người lạ từ chối lần đầu thì bot nêu một lý do nên làm NMG và mời tìm hiểu thêm; từ chối lần nữa thì chào khéo rồi thôi. Có `BUYER_ZALO` thì người tìm mua được giới thiệu sang Zalo dành cho khách mua.
- Người lạ (chưa đăng ký) nhắn liên tục chỉ nhận lời chào 1 lần / 6 giờ, tránh 2 bot trả lời nhau thành vòng lặp.

Trong nhóm Zalo, AI chỉ trả lời khi tin nhắn bắt đầu bằng `@AI` / `AI ơi`, hoặc khi được tag. Trong nhóm chỉ dùng được câu hỏi chung, `GIO`, `CAN`; các lệnh có dữ liệu riêng (SĐT khách, hoa hồng, danh sách đội) phải nhắn riêng.

## Cấu trúc

- `src/core.js`: lõi (đội, NMG, phân quyền, chuyển câu hỏi). Không phụ thuộc Zalo.
- `src/booking.js`: giỏ hàng, giữ chỗ, cọc, hoa hồng.
- `src/ai.js`: Claude API, hoặc chế độ offline.
- `src/sim.js` + `public/`: kênh giả lập.
- `src/zalo-personal.js`: kênh Zalo cá nhân. Sau này thêm `zalo-oa.js` cùng giao diện `sendUser()` là chuyển sang OA.
- `src/quiz.js` + `scripts/import-quiz.js`: bài kiểm tra cơ bản, chép câu hỏi từ web app.
- `src/levels.js`: điều kiện từng hạng, ảnh NMG gửi. `src/nmg.js`: phí theo hạng, căn độc quyền, khách quan tâm, data 15 phút.
- `src/profile.js`: lý lịch làm nghề của NMG, trợ lý hỏi dần sau khi đăng ký.
- `src/invite.js`: link mời, mã QR, thống kê lượt quét (cổng công khai riêng).
- `src/chatlog.js`: nhật ký trò chuyện cho `LS` / `LSNMG`.
- `data/db.json`, `data/chatlog/`: dữ liệu (không đưa lên git).
- `test/`: `npm test`.
