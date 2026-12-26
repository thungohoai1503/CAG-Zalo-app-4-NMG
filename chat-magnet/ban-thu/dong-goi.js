// Gộp lõi + giao diện thành MỘT file HTML bấm thử, không cần máy chủ: node chat-magnet/ban-thu/dong-goi.js <file ra>
import fs from "node:fs";
const doc = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
const js = (f) => doc(f).replace(/^export /gm, "");
const html = doc("mau.html").replace("/*CSS*/", () => doc("../public/app.css")).replace("/*CORE*/", () => js("../core.js")).replace("/*APP*/", () => js("../public/app.js"));
fs.writeFileSync(process.argv[2], html);
console.log(`${process.argv[2]}: ${(html.length / 1024).toFixed(1)} KB`);
