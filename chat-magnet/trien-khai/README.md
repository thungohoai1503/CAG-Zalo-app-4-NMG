# Đưa Chat Magnet lên chat-magnet.nhadat.company

Cần một máy chủ Ubuntu 24.04 mới, 1 CPU, 1 GB RAM, chưa chạy trang web nào khác (bước 6 ghi đè cấu hình Caddy). Chạy từng lệnh, theo thứ tự.

1. **DNS:** ở nơi quản lý `nhadat.company`, thêm bản ghi `A`, tên `chat-magnet`, trỏ tới IP máy chủ. Làm trước để Caddy xin được chứng chỉ HTTPS.
2. **Cài phần mềm:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   ```
   ```bash
   sudo apt install -y nodejs caddy git ufw
   ```
3. **Tường lửa:** chỉ mở SSH, 80 và 443. Nhà cung cấp có tường lửa riêng thì mở ở đó nữa.
   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw --force enable
   ```
4. **Code:** khi nhánh này đã gộp vào `main` thì bỏ phần `-b …`.
   ```bash
   sudo git clone -b claude/peaceful-planck-nq2b2h https://github.com/thungohoai1503/CAG-Zalo-app-4-NMG.git /opt/chat-magnet
   ```
   ```bash
   sudo useradd --system --home /opt/chat-magnet chatmagnet
   ```
5. **Nhân sự:** danh sách này chỉ nằm trên máy chủ, không đưa lên GitHub.
   ```bash
   sudo install -d -m 700 -o chatmagnet -g chatmagnet /var/lib/chat-magnet
   ```
   ```bash
   sudo nano /var/lib/chat-magnet/nhan-su.json
   ```
   ```json
   [
     { "id": "ql1", "name": "Dung", "role": "manager", "xung": "chị" },
     { "id": "nmg1", "name": "Hương", "role": "nmg", "xung": "chị" }
   ]
   ```
   ```bash
   sudo chown chatmagnet: /var/lib/chat-magnet/nhan-su.json
   ```
   Giữ nguyên `id` khi đổi tên. Bỏ một người khỏi danh sách rồi khởi động lại là họ mất quyền, khách của họ báo manager giao lại.
6. **Chạy:**
   ```bash
   sudo cp /opt/chat-magnet/chat-magnet/trien-khai/chat-magnet.service /etc/systemd/system/
   ```
   ```bash
   sudo cp /opt/chat-magnet/chat-magnet/trien-khai/Caddyfile /etc/caddy/Caddyfile
   ```
   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now chat-magnet && sudo systemctl reload caddy
   ```
7. **Đăng nhập:** lấy link của manager bằng lệnh dưới. Link của NMG do manager nhắn "Mời Hương đăng nhập" trong khung Magnet. Mỗi link dùng một lần, trong 24 giờ. Mất điện thoại thì nhắn "Khóa máy của Hương".
   ```bash
   sudo journalctl -u chat-magnet -n 20 --no-pager
   ```

Cập nhật bản mới:
```bash
sudo git -C /opt/chat-magnet pull && sudo systemctl restart chat-magnet
```

Kiểm tra: `https://chat-magnet.nhadat.company/khoe` trả về `{"ok":true}`.

Dữ liệu ở `/var/lib/chat-magnet`, mỗi ngày một bản sao trong `sao-luu-chat/`, giữ 14 bản. Bản sao nằm cùng máy, nên cần thêm sao lưu máy chủ của nhà cung cấp.

**Chưa nhận được khách thật** cho tới khi nối Zalo OA: ở chế độ này Zalo giả đã tắt.
