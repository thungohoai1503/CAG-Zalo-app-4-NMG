# Magnet: requirements

Phần của Magnet trong cặp Dash App và Magnet. Bản gốc của tài liệu chung nằm bên Dash App (`dash-oa-requirements.md`); file này chỉ ghi điều Magnet phải theo.
Đối chiếu lần cuối với Dash: 27/12/2026, Rule 1 đến Rule 12. Repo này công khai: không ghi giá, tên khách, danh sách nhân sự hay khóa vào đây.

## Roles

| | Dash App (DA) | Magnet |
|---|---|---|
| Đối diện với | Khách mua (KH) | NMG, qua đó có tương tác với KH |
| Quản lý OA | Dash OA, nơi KH tìm đến NHD | Magnet OA, nơi NMG tìm đến NHD để bán CAG |
| Đội AI agent riêng | Phục vụ KH | Phục vụ NMG (H·ai là một agent của đội này) |
| Với khách hàng | Giao khách hàng cho Magnet | Nhận khách, chia cho NMG |

## Rules

Số trong ngoặc là Rule tương ứng bên Dash.

- M1. KH chỉ nhắn qua Dash OA. Magnet OA chỉ để nói chuyện với NMG (Rule 1, 6).
- M2. DA giao **khách hàng** cho Magnet khi điểm quan tâm đạt x, không phải giao việc (Rule 3, 10).
- M3. Tin của KH tới Magnet qua DA. Tin của NMG, manager và agent của Magnet tới KH được đăng vào Dash OA (Rule 4, 5).
- M4. Những gì Magnet làm với KH thì DA đều biết (Rule 2, 10).
- M5. Mỗi app quản lý một đội AI agent của riêng mình (Rule 11).
- M6. Tài liệu chung thường được viết ở hội thoại Dash App. Viết ở hội thoại Magnet thì phải kiểm tra sự phù hợp với Dash trước (Rule 12).
- M7. Hai app là hai mặt của một đồng tiền, bên này phải biết bên kia đang làm gì (Rule 9).
- M8. Cả hai app không xin SĐT của KH lúc mới tiếp cận; chỉ xin khi booking hoặc hẹn xem dự án (người phụ trách quyết 27/12/2026, áp dụng cho cả Dash).
- M9. Sau khi giao khách cho Magnet, trợ lý của DA chỉ theo dõi, không tự trả lời KH; phía Magnet trả lời qua Dash OA (người phụ trách quyết 27/12/2026).
- M10. Hai app dùng chung một project trên Vercel và một database trên Supabase (người phụ trách quyết 27/12/2026).

## Cách kiểm tra với Dash (M6)

1. Đọc bản mới nhất của `dash-oa-requirements.md` và các tin mới trong hội thoại Dash App.
2. So từng điều. Trùng ý thì dẫn số Rule, không chép thành luật thứ hai.
3. Trái nhau thì không tự chọn: ghi vào bảng dưới và hỏi người phụ trách.
4. Cập nhật ngày đối chiếu ở đầu file.

## Chỗ chưa khớp

| Việc | Dash | Magnet | Trạng thái |
|---|---|---|---|
| Đường vào của tin KH | Dash OA | Bản chạy thử còn giả lập KH nhắn "OA Magnet" | Magnet sửa khi làm phần nối |
| Đường nối hai app | Chưa có | Chưa có | Đi qua database chung (M10), chưa làm |
| Nơi chạy và lưu dữ liệu | Đang ghi: dữ liệu ở máy văn phòng, Vercel chỉ đứng trước | Vercel và Supabase chung (M10) | Dash cần sửa theo M10 |
| Tên trạng thái lô | `not_open, for_sale, on_hold, deposited, sold` | Bot NMG: `available, held, deposited, sold, locked` | Cần một bảng chung |
