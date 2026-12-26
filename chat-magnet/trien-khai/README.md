# Đưa Chat Magnet lên chat-magnet.nhadat.company

Cần: máy chủ Ubuntu nhỏ (1 CPU, 1 GB RAM), Node.js 20 trở lên ở `/usr/bin/node`, Caddy, git. Tường lửa chỉ mở cổng 22, 80, 443.

1. **DNS:** ở nơi quản lý `nhadat.company`, thêm bản ghi `A`, tên `chat-magnet`, trỏ tới IP máy chủ.
2. **Code:**
   ```bash
   sudo useradd --system --home /opt/chat-magnet chatmagnet
   ```
   ```bash
   sudo git clone https://github.com/thungohoai1503/CAG-Zalo-app-4-NMG.git /opt/chat-magnet
   ```
3. **Nhân sự:** tạo `/var/lib/chat-magnet/nhan-su.json`:
   ```json
   [
     { "id": "ql1", "name": "Tên manager", "role": "manager" },
     { "id": "nmg1", "name": "Tên NMG", "role": "nmg" }
   ]
   ```
   ```bash
   sudo chown -R chatmagnet: /var/lib/chat-magnet
   ```
   Giữ nguyên `id` khi đổi tên. Bỏ một người khỏi danh sách rồi khởi động lại là họ mất quyền, khách của họ báo manager giao lại.
4. **Chạy:** chép `chat-magnet.service` vào `/etc/systemd/system/`, `Caddyfile` vào `/etc/caddy/`, rồi:
   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now chat-magnet && sudo systemctl reload caddy
   ```
5. **Đăng nhập:** link của manager nằm trong `sudo journalctl -u chat-magnet`. Link của NMG do manager tạo ngay trên trang. Mỗi link dùng một lần, trong 24 giờ. Mất điện thoại thì manager nhắn “Khóa máy của …” trong khung Magnet.

Kiểm tra: `https://chat-magnet.nhadat.company/khoe` trả về `{"ok":true}`.

Dữ liệu ở `/var/lib/chat-magnet`, mỗi ngày một bản sao trong `sao-luu-chat/`, giữ 14 bản. Bản sao nằm cùng máy, nên cần thêm sao lưu máy chủ của nhà cung cấp.

**Chưa nhận được khách thật** cho tới khi nối Zalo OA: ở chế độ này Zalo giả đã tắt.
