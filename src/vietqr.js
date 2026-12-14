// Mã QR chuyển khoản theo chuẩn VietQR (NAPAS, EMVCo). Mọi app ngân hàng ở VN quét được:
// tự điền ngân hàng, số tài khoản, số tiền và nội dung chuyển khoản. Tạo ngay trên máy, không gọi dịch vụ ngoài.

// mã BIN ngân hàng (NAPAS). Tên gõ kiểu nào cũng được: "BIDV", "Vietcombank", "VCB", "Ngân hàng Á Châu"…
const BANKS = [
  ["970436", "vietcombank", "vcb", "ngoai thuong"],
  ["970418", "bidv", "dau tu va phat trien"],
  ["970415", "vietinbank", "ctg", "cong thuong"],
  ["970405", "agribank", "nong nghiep"],
  ["970407", "techcombank", "tcb", "ky thuong"],
  ["970422", "mbbank", "mb", "quan doi"],
  ["970416", "acb", "a chau"],
  ["970432", "vpbank", "vp", "viet nam thinh vuong"],
  ["970423", "tpbank", "tp", "tien phong"],
  ["970403", "sacombank", "stb", "sai gon thuong tin"],
  ["970437", "hdbank", "hd", "phat trien tp"],
  ["970441", "vib", "quoc te"],
  ["970443", "shb", "sai gon ha noi"],
  ["970431", "eximbank", "eib", "xuat nhap khau"],
  ["970426", "msb", "maritime", "hang hai"],
  ["970448", "ocb", "phuong dong"],
  ["970440", "seabank", "dong nam a"],
  ["970449", "lpbank", "lienvietpostbank", "loc phat"],
  ["970428", "namabank", "nam a"],
  ["970409", "bacabank", "bac a"],
  ["970425", "abbank", "an binh"],
  ["970454", "bvbank", "vietcapitalbank", "ban viet"],
  ["970412", "pvcombank", "dai chung"],
  ["970429", "scb", "sai gon"],
  ["970452", "kienlongbank", "kien long"],
  ["970419", "ncb", "quoc dan"],
  ["970438", "baovietbank", "bao viet"],
  ["970427", "vietabank", "viet a"],
  ["970433", "vietbank", "viet nam thuong tin"],
  ["970424", "shinhanbank", "shinhan"],
  ["970457", "woori", "wooribank"],
  ["970458", "uob"],
];
const flat = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/ngan hang|tmcp|thuong mai co phan|\bbank\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
export function bankBin(name) {
  const n = flat(name);
  if (!n) return null;
  const tight = n.replace(/ /g, "");
  for (const [bin, ...alias] of BANKS) {
    if (alias.some((a) => tight === a.replace(/ /g, "") || tight === a.replace(/ /g, "") + "bank" || (a.includes(" ") && n.includes(a)))) return bin;
  }
  return /^\d{6}$/.test(tight) ? tight : null; // gõ thẳng mã BIN
}

// CRC-16/CCITT-FALSE theo chuẩn EMVCo
export function crc16(s) {
  let c = 0xffff;
  for (const b of Buffer.from(s, "utf8")) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}
const tlv = (id, v) => id + String(v.length).padStart(2, "0") + v;
// nội dung chuyển khoản: không dấu, chỉ chữ số và khoảng trắng (app ngân hàng hay bỏ ký tự lạ), tối đa 25 ký tự
export const transferNote = (s) => flat(s).toUpperCase().slice(0, 25).trim();

export function vietqrPayload({ bin, account, amount, note }) {
  const acc = String(account || "").replace(/\D/g, "");
  if (!bin || !acc) throw new Error("Thiếu ngân hàng hoặc số tài khoản");
  let s = tlv("00", "01") + tlv("01", amount ? "12" : "11");
  s += tlv("38", tlv("00", "A000000727") + tlv("01", tlv("00", bin) + tlv("01", acc)) + tlv("02", "QRIBFTTA"));
  s += tlv("53", "704");
  if (amount) s += tlv("54", String(Math.round(amount)));
  s += tlv("58", "VN");
  const n = transferNote(note);
  if (n) s += tlv("62", tlv("08", n));
  s += "6304";
  return s + crc16(s);
}

// tài khoản nhận cọc của dự án có đủ để tạo mã QR không
export const qrReady = (bank) => !!(bank?.account && bankBin(bank.name));
