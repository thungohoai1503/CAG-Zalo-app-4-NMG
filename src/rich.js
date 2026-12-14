// Kiểu chữ trong tin nhắn: đánh dấu [[b,big,green]]chữ[[/]] trong nội dung, kênh nào hỗ trợ thì đổi thành kiểu chữ thật.
//  - Zalo: chữ đậm / nghiêng / to / màu (styles của zca-js)
//  - Trang giả lập: hiện bằng HTML
//  - Kênh khác (và nhật ký): bỏ dấu đánh, giữ chữ
const RICH_RE = /\[\[([a-z,]+)\]\]([\s\S]*?)\[\[\/\]\]/g;

// tên kiểu -> mã kiểu chữ của Zalo
export const ZALO_STYLE = {
  b: "b",
  i: "i",
  u: "u",
  big: "f_18",
  small: "f_13",
  red: "c_db342e",
  orange: "c_f27806",
  yellow: "c_f7b503",
  green: "c_15a85f",
};

export const hasRich = (t) => typeof t === "string" && t.includes("[[");
export const stripRich = (t) => (hasRich(t) ? t.replace(RICH_RE, "$2") : t);

// -> { text: chữ đã bỏ dấu đánh, styles: [{ start, len, st }] } (vị trí tính theo chuỗi đã bỏ dấu)
export function parseRich(t) {
  if (!hasRich(t)) return { text: t, styles: [] };
  const styles = [];
  let text = "";
  let last = 0;
  for (const m of t.matchAll(RICH_RE)) {
    text += t.slice(last, m.index);
    const start = text.length;
    text += m[2];
    for (const name of m[1].split(",")) if (ZALO_STYLE[name]) styles.push({ start, len: m[2].length, st: ZALO_STYLE[name] });
    last = m.index + m[0].length;
  }
  text += t.slice(last);
  return { text, styles };
}
