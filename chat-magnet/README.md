# Chat Magnet (chạy thử, Zalo giả)

Khách nhắn OA Magnet, NMG hạng M3 trả lời trên trang web này, manager xem và phụ. Tách hẳn khỏi bot đang chạy, chưa nối Zalo OA thật.

- Chạy: `node chat-magnet/server.js`, không cần cài gì. Màn hình in link Zalo giả và link đăng nhập từng người (dùng một lần, máy đó nhớ 30 ngày).
- Gộp thành một file bấm thử: `node chat-magnet/ban-thu/dong-goi.js <file ra>`.
- `core.js`: luật chia khách và quyền xem. `server.js`: đăng nhập, đẩy tin. `public/`: giao diện, không dùng thư viện.

## Luật
- NMG chỉ đọc được khách đang giữ. Chuyển đi là mất quyền ngay, cả đoạn cũ; chỉ manager giao lại được. Hệ thống tự chuyển thì bỏ qua người đã từng giữ.
- Điểm CSKH và các mốc (15 phút, 3 người, 2 giờ, 8:00–21:00) nằm ở `RULE` trong `core.js`.
- NMG không thấy SĐT khách gõ trong chat; manager thấy.

## Trợ lý nhắn NMG (`tro-ly.js`)
Khách hỏi, trợ lý soạn sẵn và nhắn NMG: nhắn OK để gửi, nhắn câu khác để sửa, hoặc mở link chat trực tiếp.
- Mỗi lúc chỉ hỏi về một khách, luôn kèm tên. Chưa OK thì không gửi gì cho khách.
- Tin gửi khách luôn có chữ ký nằm cùng hàng với chữ cuối câu, sau 2 khoảng trắng: câu trợ lý soạn ký `—H·ai` (kể cả khi NMG duyệt), lời NMG tự gõ ký `—Hương`, manager ký `—Dung`. Hai người trùng tên thì ký cả họ tên, hoặc đặt `sign` trong danh sách nhân sự.
- Không có thông tin thì nói không có, không đoán. Câu nào hỏi giá cũng hỏi lại NMG.
- NMG mở link hoặc tự nhắn thì trợ lý thôi soạn cho khách đó 30 phút.
- Mọi tính năng chat dùng chung một model là Sonnet, cài ở `CLAUDE_MODEL` như bot. Có `ANTHROPIC_API_KEY` thì H·ai soạn bằng Sonnet (`soan-ai.js`): `node --env-file=.env chat-magnet/server.js`. Không có khoá, và ở trang bấm thử, H·ai dùng câu mẫu.
- H·ai chỉ đọc tài liệu dành cho khách: các file `.md`, `.txt` trong `data/tai-lieu-khach/`. Không đọc `knowledge/` vì có hoa hồng và chính sách nội bộ. Chưa có file nào thì dùng thông tin lô BỊA (`LO_MAU`).
- Câu soạn có con số không nằm trong tài liệu hay lời NMG thì bỏ, hỏi lại NMG.
- H·ai nhắn NMG qua Zalo hiện chỉ chạy khi có Zalo giả.
- Tin có thể kèm ảnh (tối đa 9), tệp PDF, vị trí, link, ghi âm, sticker và cảm xúc. NMG và manager gửi được ảnh và PDF (tối đa 10 MB); ảnh được thu nhỏ ngay trên máy và bỏ vị trí chụp. Tệp nằm ở `data/tep/` (bản thử) hoặc `data/tep-that/`, chỉ người đang giữ khách và manager tải được. **Bản sao lưu hằng ngày chưa gồm hai thư mục này.**
- Ảnh trong bản thử (`ban-thu/anh-mau.js`) là hình vẽ, thông tin là bịa.
- Trên trang chat, bấm logo Magnet (góc phải, mũi tên "<") thì khung chat với Magnet màu cam kéo ra. Trong khung chỉ có chat, không có nút lệnh: nhờ "Soạn câu trả lời", dặn thêm ý, rồi nhắn "OK" thì H·ai mới gửi cho khách, hoặc "Để tôi sửa" để đưa câu vào ô nhập. Khách vừa nhắn thêm thì H·ai hỏi lại trước khi gửi. Câu H·ai soạn ký `—H·ai`, câu giữ nguyên lời người dặn thì ký tên người đó. Nhắn "Xem ảnh, tệp, link" để xem lại đồ đã gửi. Manager nhắn được "Chuyển khách cho Tuấn", "Khách đã tham quan", "Khách đã cọc" (luôn hỏi lại, chờ OK) và "Mời Tuấn đăng nhập". Khung chat với khách chỉ để nhắn khách, không có tab: manager nhắn riêng NMG đang giữ khách bằng "Nhắc Hương hỏi ngân sách nhé", NMG ghi kết quả bằng "Báo kết quả: khách cần 3 phòng ngủ"; cả hai hiện màu vàng trong đoạn chat, khách không thấy. Các câu hiểu được nằm ở hàm `hieu` trong `public/app.js`. Chạy thật thì cần khoá API và tài liệu khách thật, không bao giờ dùng câu mẫu. Bấm ">" hoặc title của khách để đóng. Lời trao đổi trong khung chưa lưu trên máy chủ, tải lại trang là hết.
- Ở trang danh sách khách, bấm logo thì chat với Magnet về cả danh sách: "Ai đang chờ trả lời?", "Khách nào quá 2 giờ?", "Tình hình hôm nay", "Mở Minh Anh", "Soạn cho Minh Anh". Manager hỏi thêm được "Khách nào chưa giao?", "Tuấn đang giữ mấy khách?", "Điểm của các NMG", và nhờ "Giao Chú Bình cho Hà". Magnet chỉ trả lời từ những khách người đó được xem. Mẫu câu nằm ở hàm `hieuDs`.
- Logo có chấm cam khi Magnet cần nhắc: khách chờ từ 5 phút, còn 5 phút là chuyển người khác, chờ quá 2 giờ; manager được nhắc khi khách chưa có ai trả lời hoặc chờ quá 2 giờ.

## Chạy thật
Đặt `CHAT_PUBLIC_URL` là Zalo giả tự tắt, cookie chỉ đi qua HTTPS, dùng nhân sự thật. Các bước ở [trien-khai/README.md](trien-khai/README.md).

Còn thiếu: nối webhook và API của Zalo OA, nối trợ lý vào Zalo của bot và AI, nạp danh sách lô thật, tự lấy danh sách M3 từ bot.
