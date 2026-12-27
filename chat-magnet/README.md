# Chat Magnet (chạy thử, Zalo giả)

Khách nhắn Dash OA (do Dash App quản lý), Dash App giao khách cho Magnet, NMG hạng M3 trả lời trên trang web này, manager xem và phụ. Phân vai và luật chung với Dash App: [docs/magnet-requirements.md](../docs/magnet-requirements.md). Bản chạy thử chưa nối Dash App, còn giả lập khách nhắn thẳng "OA Magnet". Tách hẳn khỏi bot đang chạy, chưa nối Zalo OA thật.

- Chạy: `node chat-magnet/server.js`, không cần cài gì. Màn hình in link Zalo giả và link đăng nhập từng người.
- Gộp thành một file bấm thử: `node chat-magnet/demo/build.js <file ra>`. Trang này chỉ có bản điện thoại: máy nhỏ thì một màn hình đầy, máy lớn thì 2 hoặc 3 khung điện thoại cạnh nhau. Màn hình chỉ có app; nhấn giữ title để đổi vai (NMG, manager, khách) hoặc cho 16 phút trôi qua.
- `core.js`: luật chia khách và quyền xem. `server.js`: đăng nhập, đẩy tin. `public/`: giao diện, không dùng thư viện.

## Luật
- NMG chỉ đọc được khách đang giữ. Chuyển đi là mất quyền ngay, cả đoạn cũ; chỉ manager giao lại được. Hệ thống tự chuyển thì bỏ qua người đã từng giữ.
- Điểm CSKH và các mốc (15 phút, 3 người, 2 giờ, 8:00–21:00) nằm ở `RULE` trong `core.js`.
- NMG không thấy SĐT khách gõ trong chat; manager thấy.

## Trợ lý nhắn NMG (`assistant.js`)
Khách hỏi, trợ lý soạn sẵn và nhắn NMG: nhắn OK để gửi, nhắn câu khác để sửa, hoặc mở link chat trực tiếp.
- Mỗi lúc chỉ hỏi về một khách, luôn kèm tên. Chưa OK thì không gửi gì cho khách.
- Tin gửi khách luôn có chữ ký nằm cùng hàng với chữ cuối câu, sau 2 khoảng trắng: câu trợ lý soạn ký `—H·ai` (kể cả khi NMG duyệt), lời NMG tự gõ ký `—Hương`, manager ký `—Dung`. Hai người trùng tên thì ký cả họ tên, hoặc đặt `sign` trong danh sách nhân sự.
- Không có thông tin thì nói không có, không đoán. Câu nào hỏi giá cũng hỏi lại NMG.
- **Đăng nhập không cần mật khẩu:** mọi link H·ai gửi đều kèm key riêng của người nhận, dùng một lần trong 24 giờ, mở ra là vào đúng khách; máy đó nhớ 30 ngày. Ứng dụng chat tải trước link để xem trước thì key vẫn còn. Link hết hạn: nhắn “mở” cho H·ai để lấy link mới. Mất điện thoại: manager nhắn “Khóa máy của Hương” trong khung Magnet, mở lại bằng “Mời Hương đăng nhập”. Khi nối Zalo thật, phải gắn đúng tài khoản Zalo của từng người trước khi H·ai gửi link.
- NMG mở link hoặc tự nhắn thì trợ lý thôi soạn cho khách đó 30 phút.
- Mọi tính năng chat dùng chung một model là Sonnet, cài ở `CLAUDE_MODEL` như bot. Có `ANTHROPIC_API_KEY` thì H·ai soạn bằng Sonnet (`ai-draft.js`): `node --env-file=.env chat-magnet/server.js`. Không có khoá, và ở trang bấm thử, H·ai dùng câu mẫu.
- H·ai chỉ đọc tài liệu dành cho khách: các file `.md`, `.txt` trong `data/buyer-docs/`. Không đọc `knowledge/` vì có hoa hồng và chính sách nội bộ. Chưa có file nào thì dùng thông tin lô BỊA (`LO_MAU`).
- Câu soạn có con số không nằm trong tài liệu hay lời NMG thì bỏ, hỏi lại NMG.
- H·ai nhắn NMG qua Zalo hiện chỉ chạy khi có Zalo giả.
- Tin có thể kèm ảnh (tối đa 9), tệp PDF, vị trí, link, ghi âm, sticker và cảm xúc. NMG và manager gửi được ảnh, PDF (tối đa 10 MB), vị trí và danh thiếp. Bảng "•••" mở dưới ô nhập như Zalo. Địa điểm dựng sẵn đọc từ `places.json` trong thư mục dữ liệu; danh thiếp lấy tên và `phone` từ `staff.json`, NMG chỉ gửi được của mình; ảnh được thu nhỏ ngay trên máy và bỏ vị trí chụp. Tệp nằm ở `data/files/` (bản thử) hoặc `data/files-live/`, chỉ người đang giữ khách và manager tải được. **Bản sao lưu hằng ngày chưa gồm hai thư mục này.**
- Ảnh trong bản thử (`demo/sample-media.js`) là hình vẽ, thông tin là bịa.
- Khung Magnet (bấm logo ở góc phải) là nhóm chat riêng của manager, NMG và H·ai, không có nút lệnh, khách không bao giờ thấy. Khung chat với khách chỉ để nhắn khách.
- Trong một khách: manager, NMG đang giữ khách và H·ai nhắn về khách đó. Tin lưu trên máy chủ, cả nhóm cùng thấy; NMG nhận khách sau không đọc được đoạn cũ, và lời nội bộ không đưa cho AI. H·ai chỉ lên tiếng khi được nhờ: "Soạn câu trả lời", "Trả lời là…", "H·ai thêm giá". Câu nháp chỉ gửi khi có người nhắn OK ngay sau nháp, hoặc nhắn "Gửi đi"; khách vừa nhắn thêm thì hỏi lại. "Để tôi sửa" đưa câu vào ô nhập. Câu H·ai soạn ký `—H·ai`, câu giữ nguyên lời người dặn thì ký tên người đó. NMG nhắn "Báo kết quả: …" để ghi kết quả.
- Việc riêng của từng người có dòng "Chỉ mình anh/chị thấy", giữ trên máy đó, tải lại trang là hết: hỏi danh sách, xem lại ảnh, và việc của manager ("Chuyển khách cho Tuấn", "Khách đã tham quan", "Khách đã cọc", luôn hỏi lại và chờ OK; "Mời Tuấn đăng nhập").
- H·ai nhắn từng tin ngắn, mỗi tin một ý, không gạch đầu dòng; nhắc tới khách nào thì gửi kèm thẻ bấm vào đoạn chat của khách đó. H·ai gọi "chị Hương", "anh Tuấn" theo `xung` trong `staff.json`, chưa có thì gọi tên.
- Khách nhắn mà chưa ai trả lời thì có vòng bụi sao bay quanh avatar ở danh sách: xanh là vừa nhắn, vàng quá 15 phút, cam quá 30, đỏ quá 60; dòng chữ ghi rõ đã chờ bao lâu. Trả lời xong thì vòng tắt.
- Khách không nhắn gì từ 3 ngày trở lên: kéo tới thì avatar và tên hiện ra, lắc lư rồi chìm xuống nước, khoảng một phút sau mới từ từ nổi lên. Tin cuối và dòng "Im lặng 4 ngày" vẫn đứng yên để biết là ai. Đang tìm khách thì tên không chìm.
- Tin chưa xem: ở danh sách, khách có tin chưa xem đứng trên, dưới vạch "Cũ" là các khách còn lại, mỗi phần xếp theo giờ. Trong đoạn chat, vạch "Mới" nằm trước tin đầu tiên chưa xem và mất khi mình trả lời. Mỗi người một mức đã xem riêng.
- H·ai có điều muốn nói thì logo Magnet nhún nhảy, mở khung ra xem thì thôi. Nhún 5 lần mà chưa ai bấm thì khung Magnet từ từ hé ra một phần tư, dừng nửa giây rồi đóng nhanh; sau đó cứ 30 giây hé một lần. Đang gõ, đang tìm hoặc đang cuộn thì không hé.
- Bấm một khách thì hàng đó bung ra thành đoạn chat, lúc về thì thu lại đúng vào hàng của khách; máy đặt giảm chuyển động thì không có hiệu ứng.
- Tìm tin trong đoạn chat như Zalo: kính lúp trên title, chữ khớp tô vàng, "Kết quả 3/12" và mũi tên lên xuống nằm trên bàn phím, lọc được theo người gửi. Gõ không dấu cũng ra chữ có dấu. Tìm được cả tin cũ hơn 50 tin đang hiện.
- Trả lời một tin như Zalo: vuốt tin sang trái, hoặc nhấn giữ rồi chọn Trả lời; câu trích hiện trên ô nhập và trong tin. Chuyển tiếp: nút mũi tên cạnh ảnh, tệp, link, vị trí, hoặc nhấn giữ tin bất kỳ (bảng này cũng có Sao chép); chọn khách nhận hoặc nhóm Magnet. Tin nội bộ chỉ chuyển được vào nhóm Magnet, SĐT trong tin của khách luôn được che. Dán ảnh hoặc PDF vào ô nhắn khách thì hiện bảng xem trước rồi mới gửi.
- Ở trang danh sách: mở ra là thấy việc cần làm ngay. Mỗi NMG có một nhóm với manager và H·ai, các NMG không thấy nhau. Manager gọi tên ("Hương ơi…") hoặc "Mọi người ơi…"; tin gửi cho ai hiện dưới bong bóng, chưa rõ thì hỏi lại. Hỏi H·ai: "Ai đang chờ trả lời?", "Tình hình hôm nay", "Mở Minh Anh", "Soạn cho Minh Anh", "Tuấn đang giữ mấy khách?", "Điểm của các NMG". Câu hỏi và câu trả lời của H·ai ở đây chỉ người hỏi thấy.
- Các mẫu câu nằm ở `hieu`, `hieuDs`, `noiVoiHai`, `goiTen` trong `public/app.js`. Chạy thật thì cần khoá API và tài liệu khách thật, không bao giờ dùng câu mẫu.
- Logo nhún nhảy khi Magnet cần nhắc: khách chờ từ 5 phút, còn 5 phút là chuyển người khác, chờ quá 2 giờ; manager được nhắc khi khách chưa có ai trả lời hoặc chờ quá 2 giờ.

## Chạy thật
Đặt `CHAT_PUBLIC_URL` là Zalo giả tự tắt, cookie chỉ đi qua HTTPS, dùng nhân sự thật. Các bước ở [deploy/README.md](deploy/README.md).

Còn thiếu: nối Dash App để nhận khách và chuyển tin hai chiều, nối Magnet OA cho NMG, nối trợ lý vào Zalo của bot và AI, nạp danh sách lô thật, tự lấy danh sách M3 từ bot.
