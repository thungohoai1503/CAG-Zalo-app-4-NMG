// Đọc tin báo biến động số dư (SMS hoặc thông báo app ngân hàng) do điện thoại giữ tài khoản chuyển tới.
// Chỉ lấy tiền VÀO (dấu +). Mã booking lấy từ nội dung chuyển khoản, ví dụ "BK8 Tran Van Tam".
//
// Mẫu tin thường gặp:
//   VCB:  "SD TK 0071000123456 +100,000,000VND luc 23-11-2026 10:15:30. SD 250,000,000VND. Ref MBVCB.123456.BK8 TRAN VAN TAM"
//   TCB:  "TK 1903xxxx So tien GD:+100,000,000 So du:250,000,000 ND: BK8 Tran Van Tam"
//   MB:   "TK 0123xxx|GD: +100.000.000VND 23/11/26 10:15|SD: 250.000.000VND|ND: BK8 COC CAN B05"
//   BIDV: "TK123 tai BIDV +100,000,000VND vao 10:15 23/11/2026; So du: 250,000,000VND; ND: BK8"
//   VPBank: "TK VPBank 1234...5678 tang +100,000,000VND ND:BK8 TRAN VAN TAM vao luc 15:13 04/11. So du ..."
//   BIDV app: "Thông báo BIDV Thời gian giao dịch: ... Số tiền GD: +10,000 VND Số dư cuối: ... Nội dung giao dịch: ... BK1 test-0200... Mã giao dịch: ..."

const AMOUNT_RE = /\+\s?(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?:\s?(?:VND|VNĐ|đ|d)\b)?/i;
const CONTENT_RE = /(?:\bND|N[oộ]i dung(?: giao d[iị]ch| GD)?|\bRef|Di[eễ]n gi[aả]i)\s*[:.]?\s*(.+)$/i;
// bank hay bỏ khoảng trắng: "BK8TRANVANTAM", ".BK8 ", "BK 8"
const BOOKING_RE = /(?:^|[^A-Z0-9])BK\s?0*(\d{1,6})(?!\d)/i;

// Thẻ tín dụng ("The VPBank 5203...8553 tang +2,000,000VND ... Han muc con lai") là trả nợ thẻ / hoàn tiền,
// không phải tiền cọc vào tài khoản công ty -> bỏ qua để không báo nhầm admin.
export const isCardMessage = (raw) => /^\s*Th[eẻ]\b|H[aạ]n m[uứ]c (con lai|còn lại)/i.test(String(raw || ""));

export function parseBankMessage(raw) {
  const text = String(raw || "").normalize("NFC").replace(/\s+/g, " ").trim();
  const a = text.match(AMOUNT_RE);
  if (!a) return null; // không phải tin tiền vào
  const amount = Number(a[1].replace(/[.,]/g, ""));
  // bỏ phần giờ / số dư VPBank hay gắn sau nội dung
  const content = (text.match(CONTENT_RE) || [, text])[1].replace(/\s+(vao luc|vào lúc|luc \d|So du|Số dư|Han muc|Hạn mức|Ma giao dich|Mã giao dịch|Ma GD|Mã GD)\b.*$/i, "").trim();
  const bk = content.match(BOOKING_RE) || text.match(BOOKING_RE);
  return { amount, content, bookingId: bk ? `BK${bk[1]}` : null, text };
}
