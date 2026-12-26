# Chat Magnet (chạy thử, Zalo giả)

Khách nhắn OA Magnet, NMG hạng M3 trả lời trên trang web này, manager xem và phụ. Tách hẳn khỏi bot đang chạy, chưa nối Zalo OA thật.

- Chạy: `node chat-magnet/server.js`, không cần cài gì. Màn hình in link Zalo giả và link đăng nhập từng người (dùng một lần, máy đó nhớ 30 ngày).
- Gộp thành một file bấm thử: `node chat-magnet/ban-thu/dong-goi.js <file ra>`.
- `core.js`: luật chia khách và quyền xem. `server.js`: đăng nhập, đẩy tin. `public/`: giao diện, không dùng thư viện.

## Luật
- NMG chỉ đọc được khách đang giữ. Chuyển đi là mất quyền ngay, cả đoạn cũ; chỉ manager giao lại được. Hệ thống tự chuyển thì bỏ qua người đã từng giữ.
- Điểm CSKH và các mốc (15 phút, 3 người, 2 giờ, 8:00–21:00) nằm ở `RULE` trong `core.js`.
- NMG không thấy SĐT khách gõ trong chat; manager thấy.

## Trước khi chạy thật
Thay `/gia/*` bằng webhook và API của OA (không mở các đường dẫn này ra Internet), chạy sau HTTPS và thêm `Secure` cho cookie, nối báo khách mới qua bot, thay danh sách NMG mẫu bằng M3 thật.
