// Chặn người ngoài vào cổng nội bộ (PORT, mặc định 3300).
// Trang giả lập cho nhắn thay bất kỳ ai, kể cả admin, nên chỉ được mở trên chính máy chạy bot.
// Hai ngoại lệ, mỗi cái có khoá riêng:
//   - POST /api/bank: điện thoại trong cùng wifi chuyển tin ngân hàng tới, phải có BANK_TOKEN
//   - /admin: xem từ xa được khi đã đặt ADMIN_WEB_PASSWORD (admin.js tự hỏi mật khẩu)
const LOOPBACK = /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

// yêu cầu đến từ trình duyệt / chương trình trên chính máy này
export function isLocalRequest(req) {
  const h = req.headers;
  if (!LOOPBACK.test(String(req.socket?.remoteAddress || ""))) return false;
  if (h["cf-connecting-ip"] || h["x-forwarded-for"]) return false; // đi qua tunnel / proxy
  // trang web lạ mở trên máy này cũng gọi được localhost: chặn theo tên máy chủ và nguồn gọi
  if (!LOCAL_HOST.test(String(h.host || ""))) return false;
  return !h.origin || LOCAL_ORIGIN.test(h.origin);
}

export function localGate({ adminPassword = "" } = {}) {
  return (req, res, next) => {
    if (req.path === "/api/bank") return next();
    if (adminPassword && /^\/(admin|api\/admin)(\/|$)/.test(req.path)) return next();
    if (isLocalRequest(req)) return next();
    return res.status(403).send("Trang này chỉ mở trên máy chạy bot.");
  };
}
