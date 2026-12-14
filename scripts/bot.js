// Chạy bot ở chế độ nền, không cần mở cửa sổ terminal:
//   node scripts/bot.js bat              bật (đang chạy rồi thì thôi)
//   node scripts/bot.js tat              tắt hẳn
//   node scripts/bot.js khoi-dong-lai    chạy lại, dùng sau khi sửa code hoặc .env
//   node scripts/bot.js xem              đang chạy không, và các dòng nhật ký cuối
//
// "giam-sat" là tiến trình nền: giữ bot chạy, bot lỗi thoát ra thì tự chạy lại. Lệnh điều khiển đi qua một
// named pipe, nên không cần nhớ số tiến trình và không bao giờ tắt nhầm chương trình khác.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const root = path.join(path.dirname(self), "..");
const logDir = path.join(root, "data", "logs");
const PIPE = `\\\\.\\pipe\\ai-zalo-ctv-${crypto.createHash("sha1").update(root.toLowerCase()).digest("hex").slice(0, 10)}`;
const PORT = Number(process.env.PORT || 3300);
const KEEP_LOG_DAYS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

// gửi lệnh tới tiến trình nền; null = chưa có tiến trình nào
const ask = (cmd) =>
  new Promise((ok) => {
    let out = "";
    const c = net.connect(PIPE, () => c.write(cmd));
    c.setEncoding("utf8");
    c.on("data", (d) => (out += d));
    c.on("end", () => ok(out));
    c.on("error", () => ok(null));
  });
const portBusy = () =>
  new Promise((ok) => {
    const c = net.connect(PORT, "127.0.0.1", () => (c.destroy(), ok(true)));
    c.on("error", () => ok(false));
  });

function supervise() {
  fs.mkdirSync(logDir, { recursive: true });
  const write = (t) => fs.appendFileSync(path.join(logDir, `bot-${today()}.log`), t);
  const note = (t) => write(`[nen] ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} ${t}\n`);
  const prune = () => {
    const old = fs.readdirSync(logDir).filter((f) => /^bot-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().slice(0, -KEEP_LOG_DAYS);
    for (const f of old) fs.rmSync(path.join(logDir, f), { force: true });
  };
  let child = null;
  let startedAt = 0;
  let restarts = 0;
  let wait = 5000;
  let timer = null;
  let stopping = false;

  function run() {
    timer = null;
    prune();
    startedAt = Date.now();
    child = spawn(process.execPath, ["--env-file-if-exists=.env", "src/index.js"], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    note(`bật bot (tiến trình ${child.pid})`);
    child.stdout.on("data", write);
    child.stderr.on("data", write);
    child.on("exit", (code) => {
      child = null;
      if (stopping) return;
      // chạy được lâu rồi mới lỗi thì thử lại nhanh; lỗi liên tục thì giãn dần, tối đa 1 phút
      if (Date.now() - startedAt > 60000) wait = 5000;
      restarts++;
      note(`bot dừng (mã ${code}), chạy lại sau ${wait / 1000} giây`);
      timer = setTimeout(run, wait);
      wait = Math.min(wait * 2, 60000);
    });
  }
  const stopChild = () =>
    new Promise((ok) => {
      clearTimeout(timer);
      if (!child) return ok();
      child.once("exit", () => ok());
      child.kill();
    });

  const server = net.createServer((c) => {
    c.setEncoding("utf8");
    c.on("error", () => {});
    c.once("data", async (cmd) => {
      if (cmd === "xem") return c.end(JSON.stringify({ dang_chay: !!child, tu: startedAt, so_lan_tu_chay_lai: restarts }));
      if (cmd === "tat") {
        stopping = true;
        await stopChild();
        note("đã tắt theo lệnh");
        c.end("ok");
        return setTimeout(() => process.exit(0), 100);
      }
      if (cmd === "khoi-dong-lai") {
        stopping = true;
        await stopChild();
        stopping = false;
        wait = 5000;
        run();
        return c.end("ok");
      }
      c.end("?");
    });
  });
  server.on("error", () => process.exit(0)); // đã có tiến trình nền khác
  server.listen(PIPE, run);
}

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    if (await portBusy()) return true;
    await sleep(500);
  }
  return false;
}

const cmd = process.argv[2];
if (cmd === "giam-sat") supervise();
else if (cmd === "bat") {
  if ((await ask("xem")) !== null) console.log("Bot đang chạy rồi.");
  else if (await portBusy()) console.log(`Cổng ${PORT} đang có chương trình khác dùng (có thể bot đang chạy trong một cửa sổ terminal). Tắt nó trước rồi bật lại.`);
  else {
    spawn(process.execPath, [self, "giam-sat"], { cwd: root, detached: true, windowsHide: true, stdio: "ignore" }).unref();
    console.log((await waitUp()) ? `Đã bật bot: http://localhost:${PORT}` : "Bot chưa lên, gõ: node scripts/bot.js xem");
  }
} else if (cmd === "tat") console.log((await ask("tat")) === null ? "Bot không chạy ở chế độ nền." : "Đã tắt bot.");
else if (cmd === "khoi-dong-lai") {
  if ((await ask("khoi-dong-lai")) === null) console.log("Bot chưa chạy ở chế độ nền. Bật: node scripts/bot.js bat");
  else console.log((await waitUp()) ? "Đã chạy lại bot." : "Bot chưa lên, gõ: node scripts/bot.js xem");
} else if (cmd === "xem") {
  const s = await ask("xem");
  if (s === null) console.log("Bot không chạy ở chế độ nền.");
  else {
    const j = JSON.parse(s);
    console.log(`${j.dang_chay ? "Đang chạy" : "Đang chờ chạy lại"} từ ${new Date(j.tu).toLocaleString("vi-VN")}, tự chạy lại ${j.so_lan_tu_chay_lai} lần.`);
  }
  const f = path.join(logDir, `bot-${today()}.log`);
  if (fs.existsSync(f)) console.log("--- nhật ký hôm nay ---\n" + fs.readFileSync(f, "utf8").trimEnd().split("\n").slice(-15).join("\n"));
} else console.log("Cách dùng: node scripts/bot.js bat | tat | khoi-dong-lai | xem");
