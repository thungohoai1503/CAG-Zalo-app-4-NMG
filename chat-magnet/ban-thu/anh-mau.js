// Hội thoại mẫu có ảnh, tệp, vị trí, ghi âm, sticker. Ảnh là hình vẽ, thông tin là bịa: chỉ dùng để thử, không gửi khách thật.
const svg = (w, h, s) => ({ w, h, src: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`)}` });
const cay = (x, y, r, m) => `<rect x="${x - 4}" y="${y}" width="8" height="${r * 1.3}" fill="#6b4a32"/><circle cx="${x}" cy="${y}" r="${r}" fill="${m}"/>`;
// Ảnh đại diện mẫu: người vẽ, không phải người thật
const mat = (nen, da, toc, ao, sau, truoc, them = "") => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 100 100"><rect width="100" height="100" fill="${nen}"/><g fill="${toc}">${sau}</g><path d="M42 58h16v16q-8 7-16 0z" fill="${da}"/><path d="M42 64q8 7 16 0v5q-8 6-16 0z" opacity=".14"/><path d="M14 104q2-30 28-33 8 7 16 0 26 3 28 33z" fill="${ao}"/><ellipse cx="50" cy="45" rx="17.500" ry="21" fill="${da}"/><g fill="${toc}">${truoc}</g><g fill="#2b2320"><circle cx="43" cy="46" r="1.900"/><circle cx="57" cy="46" r="1.900"/></g><g fill="none" stroke-linecap="round"><path d="M39.500 41q3.500-2 6.500-.5M54 40.500q3-1.500 6.500.5" stroke="${toc}" stroke-width="1.600"/><path d="M50 47v5h-1.500" stroke="#000" stroke-opacity=".22" stroke-width="1.300"/><path d="M44 57q6 5 12 0" stroke="#b4483f" stroke-width="1.900"/></g>${them}</svg>`)}`;
const NGAN = '<path d="M31 45q-3-26 19-26t19 26q-2-9-6-13-13 3-24-1-6 5-8 14z"/>', KINH = '<g fill="none" stroke="#33404f" stroke-width="1.500"><circle cx="43" cy="46" r="5.500"/><circle cx="57" cy="46" r="5.500"/><path d="M48.500 46h3"/></g>';
export const NGUOI = {
  "Minh Anh": mat("#cfe3f5", "#f3cfb3", "#2a1d1a", "#e9786f", '<path d="M50 16q-25 0-25 30v32q12 6 25 6t25-6V46q0-30-25-30z"/>', '<path d="M31 47q0-25 21-25 17 0 17 25-5-14-15-17-9 11-23 17z"/>'),
  "Chị Hoa": mat("#f7dfd6", "#f0c6a4", "#4a2c20", "#3f8f86", '<path d="M50 17q-24 0-24 27 0 16 4 22h40q4-6 4-22 0-27-24-27z"/>', '<path d="M31 45q1-23 19-23t19 23q-4-9-8-11-12 3-22 0-6 4-8 11z"/>'),
  "Cô Lan": mat("#e6e0f3", "#edc3a1", "#5d5550", "#7a5aa6", '<circle cx="50" cy="17" r="9"/><path d="M30 46q-2-27 20-27t20 27l-3 8H33z"/>', '<path d="M31 45q1-22 19-22t19 22q-6-13-19-14-13 1-19 14z"/>', KINH),
  "Anh Nam": mat("#d5ebdd", "#e6b48c", "#1f1a19", "#2f5f9e", "", NGAN),
  "Anh Phong": mat("#fbe8c8", "#efc39c", "#2d2320", "#4b5563", "", NGAN, KINH),
  "Anh Khánh": mat("#dbe4ee", "#d9a47b", "#171414", "#c2703a", "", '<path d="M31 44q-2-25 19-25 22 0 19 25l-4-10q-9-6-15-5-9 0-15 5z"/>'),
  "Chú Bình": mat("#e3e8d8", "#e3b18a", "#9a9a98", "#55703f", "", '<path d="M31 46q-3-25 19-26 22 1 19 26l-3-12q-6-7-16-7t-16 7z"/>', KINH),
};
export const ANH = {
  villa: svg(960, 720, `<defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#5b8fc7"/><stop offset="1" stop-color="#f6d3a6"/></linearGradient></defs><rect width="960" height="720" fill="url(#a)"/><circle cx="760" cy="210" r="52" fill="#fff1cf"/><path d="M0 430q240-90 480-20t480-30v340H0z" fill="#7fa37a"/><rect y="560" width="960" height="160" fill="#5f8d5c"/><rect x="230" y="300" width="330" height="260" fill="#f7f3ea"/><rect x="560" y="380" width="230" height="180" fill="#e7dfd0"/><path d="M200 300h390v-26H200zM540 380h280v-20H540z" fill="#4b4038"/><rect x="262" y="335" width="120" height="80" fill="#ffd98f"/><rect x="408" y="335" width="120" height="80" fill="#ffd98f"/><rect x="262" y="450" width="170" height="110" fill="#8fb7cc"/><rect x="456" y="450" width="72" height="110" fill="#7a5a42"/><rect x="590" y="410" width="170" height="150" fill="#9cc3d6"/><path d="M590 485h170M675 410v150M347 450v110" stroke="#fff" stroke-width="5"/><path d="M300 640h520l60 80H240z" fill="#58b3cf"/><path d="M340 664h420M320 690h500" stroke="#a6dcea" stroke-width="5"/>${cay(120, 440, 70, "#3f7350")}${cay(870, 450, 60, "#4b8259")}${cay(180, 500, 44, "#578f62")}`),
  khach: svg(960, 720, `<rect width="960" height="720" fill="#efe6d8"/><rect y="520" width="960" height="200" fill="#b98d63"/><path d="M0 580h960M0 650h960" stroke="#a47a52" stroke-width="4"/><rect x="90" y="90" width="430" height="350" fill="#a9d3e6"/><path d="M90 330q200-70 430-10v120H90z" fill="#7fae82"/><path d="M305 90v350M90 265h430" stroke="#fff" stroke-width="12"/><rect x="90" y="90" width="430" height="350" fill="none" stroke="#fff" stroke-width="16"/><rect x="600" y="130" width="230" height="170" fill="#fff"/><path d="M620 280l70-90 50 60 34-34 40 64z" fill="#d39a6a"/><rect x="380" y="400" width="470" height="110" rx="26" fill="#5d7f86"/><rect x="350" y="450" width="530" height="110" rx="26" fill="#6f959c"/><rect x="420" y="420" width="120" height="70" rx="14" fill="#f0c987"/><rect x="160" y="560" width="260" height="22" rx="10" fill="#6b4a32"/><path d="M190 580v70M390 580v70" stroke="#6b4a32" stroke-width="12"/><path d="M880 210v340" stroke="#3a332d" stroke-width="8"/><path d="M830 210h100l-22-80h-56z" fill="#ffe0a0"/>`),
  song: svg(960, 720, `<rect width="960" height="720" fill="#bfe0ee"/><circle cx="210" cy="150" r="56" fill="#fff6d8"/><path d="M0 330q180-110 340-40t300-50 320 60v120H0z" fill="#6f9f86"/><path d="M0 380q300-50 960 0v340H0z" fill="#4d9dbb"/><path d="M80 460h240M420 500h300M160 570h380M600 610h260M60 660h220" stroke="#9ed3e4" stroke-width="7" stroke-linecap="round"/><path d="M560 440h190l-34 46H598z" fill="#7a4b34"/><path d="M650 440V300l84 130z" fill="#fff"/><rect y="640" width="960" height="80" fill="#c79a6b"/><path d="M0 640h960M120 640v-70M320 640v-70M520 640v-70M720 640v-70M900 640v-70M0 584h960" stroke="#8a6240" stroke-width="10"/>`),
  matbang: svg(900, 1100, `<rect width="900" height="1100" fill="#fff"/><g fill="none" stroke="#25364a" stroke-width="14"><path d="M90 130h720v840H90zM90 520h330M420 130v250M420 520v450M560 520h250M420 740h390"/></g><path d="M420 380v140M420 520h140" stroke="#fff" stroke-width="18"/><path d="M420 380a140 140 0 0 1 140 140" fill="none" stroke="#7c8b9c" stroke-width="4"/><g fill="#dfe9f3" stroke="#7c8b9c" stroke-width="4"><rect x="130" y="180" width="180" height="230" rx="10"/><rect x="560" y="200" width="200" height="90" rx="10"/><rect x="140" y="600" width="200" height="260" rx="10"/><rect x="600" y="790" width="160" height="130" rx="10"/></g><g font-family="Arial" font-size="34" fill="#25364a" text-anchor="middle"><text x="255" y="475">Ngủ 1</text><text x="620" y="420">Khách</text><text x="255" y="930">Ngủ 2</text><text x="620" y="640">Bếp</text><text x="510" y="930">WC</text><text x="450" y="1045" font-size="30">Mặt bằng mẫu, không phải thật</text></g>`),
};
// PDF một trang, đủ để mở thử
export function pdfMau() {
  const o = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 595]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>", "<</Length 62>>stream\nBT /F 20 Tf 60 500 Td (Tai lieu mau, khong phai that) Tj ET  \nendstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let s = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; }), x = s.length;
  return `data:application/pdf;base64,${btoa(`${s}xref\n0 6\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`)}`;
}
// tiếng ngân nga thay cho giọng người
export function ghiAmMau(giay = 4) {
  const r = 8000, n = r * giay, d = new Uint8Array(44 + n), v = new DataView(d.buffer), chu = (p, s) => [...s].forEach((c, i) => (d[p + i] = c.charCodeAt()));
  chu(0, "RIFF"); v.setUint32(4, 36 + n, true); chu(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, r, true); v.setUint32(28, r, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); chu(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) { const t = i / r; d[44 + i] = 128 + 42 * Math.abs(Math.sin(t * 7)) * Math.sin(2 * Math.PI * (170 + 40 * Math.sin(t * 3)) * t); }
  let s = ""; for (const b of d) s += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(s)}`;
}
export const KHACH_GUI = {
  "Gửi ảnh": () => ({ loai: "anh", ds: [ANH.matbang] }),
  "Gửi vị trí": () => ({ loai: "vitri", ten: "Quán cà phê Bờ Sông (mẫu)", diachi: "12 Đường Mẫu, TP.HCM", lat: 10.7769, lng: 106.7009 }),
  "Ghi âm": () => ({ loai: "thoai", giay: 4, src: ghiAmMau() }),
  Sticker: () => ({ loai: "sticker", hinh: "👍" }),
};
// nạp hội thoại của một khách; trả về mã khách
export function napMau(core, ql, nmgId, now, zid = "zm", ten = "Anh Nam") {
  const id = core.incoming(zid, ten, "Em cho anh xem hình Villa với"), a = core.agent(nmgId), l = core.db.msgs[id];
  if (core.db.customers.find((c) => c.id === id).owner !== nmgId) core.transfer(ql, id, nmgId);
  const luc = (phut) => (l.at(-1).at = now - phut * 60000), D = 1440;
  const kh = (phut, text, kem) => { core.incoming(zid, ten, text, kem); luc(phut); }, nv = (phut, text, kem) => { core.send(a, id, text, undefined, kem); luc(phut); };
  luc(2 * D + 95);
  nv(2 * D + 92, "", { loai: "anh", ds: [ANH.villa, ANH.khach, ANH.song] });
  core.khachTha(zid, l.at(-1).n, "😍");
  nv(2 * D + 91, "", { loai: "tep", ten: "Bảng giá Villa (mẫu).pdf", nang: 482000, src: pdfMau() });
  kh(2 * D + 88, "Đẹp quá em");
  kh(D + 40, "", KHACH_GUI["Gửi ảnh"]());
  kh(D + 39, "Phòng ngủ 1 này mấy mét em?");
  nv(D + 36, "Dạ phòng ngủ 1 rộng 18 m² ạ");
  kh(28, "", { loai: "link", ten: "Kinh nghiệm chọn Villa ven sông (mẫu)", url: "https://example.com/villa-ven-song", anh: ANH.song.src });
  kh(27, "", KHACH_GUI["Ghi âm"]());
  kh(26, "Anh đang ngồi đây, qua dự án xa không em?", KHACH_GUI["Gửi vị trí"]());
  nv(24, "Dạ khoảng 20 phút chạy xe, em đón anh ở cổng chính nhé");
  kh(23, "", KHACH_GUI.Sticker());
  nv(22, "Dạ em hẹn gặp anh ạ");
  core.datHinh?.(zid, NGUOI[ten]);
  return id;
}
