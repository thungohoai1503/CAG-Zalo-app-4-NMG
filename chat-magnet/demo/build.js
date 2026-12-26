// Gộp lõi + giao diện thành MỘT file HTML bấm thử, không cần máy chủ: node chat-magnet/demo/build.js <file ra>
import fs from "node:fs";
const doc = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
// mỗi module một khối riêng để tên biến không đụng nhau
const js = (f, ...ra) => `const { ${ra} } = (() => {\n${doc(f).replace(/^export /gm, "")}\nreturn { ${ra} };\n})();`;
const html = doc("template.html").replace("/*CSS*/", () => doc("../public/app.css")).replace("/*CORE*/", () => js("../core.js", "createCore")).replace("/*BOT*/", () => js("../assistant.js", "createAssistant", "createDraft", "soanMau")).replace("/*APP*/", () => `${js("../public/app.js", "mount", "veKem")}\n${js("sample-media.js", "napMau", "KHACH_GUI", "NGUOI")}`);
fs.writeFileSync(process.argv[2], html);
console.log(`${process.argv[2]}: ${(html.length / 1024).toFixed(1)} KB`);
