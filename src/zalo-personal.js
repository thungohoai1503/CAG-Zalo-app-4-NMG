// Kênh ZALO CÁ NHÂN (thử nghiệm) qua thư viện không chính thức zca-js.
// CẢNH BÁO: trái điều khoản Zalo, tài khoản có thể bị khoá. Dùng SIM riêng, quy mô nhỏ.
// Cài: npm install zca-js   — rồi đặt ZALO_ENABLED=1 trong .env
//
// - Tin nhắn riêng (1-1) với tài khoản AI: xử lý như mọi tin.
// - Tin trong NHÓM: chỉ xử lý khi bắt đầu bằng "@AI" hoặc "AI ơi" (hoặc tag tài khoản AI); trả lời ngay trong nhóm.
// - Gửi tin đi được xếp hàng, cách nhau ZALO_SEND_DELAY_MS (mặc định 4 giây) để giảm nguy cơ bị coi là spam.
import fs from "node:fs";
import path from "node:path";

const GROUP_TRIGGER = /^\s*(@\s*AI\b|AI\s+ơi\b|AI\s+oi\b)[\s,:]*/i;

export async function startZaloPersonal({ core, root, env }) {
  let zca;
  try {
    zca = await import("zca-js");
  } catch {
    throw new Error("Chưa cài zca-js. Chạy: npm install zca-js");
  }
  const { Zalo, ThreadType } = zca;
  const dataDir = path.join(root, env.DATA_DIR || "data");
  const credFile = path.join(dataDir, "zalo-credentials.json");
  const zalo = new Zalo({ selfListen: false, logging: false });

  let api;
  if (fs.existsSync(credFile)) {
    try {
      api = await zalo.login(JSON.parse(fs.readFileSync(credFile, "utf8")));
      console.log("[zalo] Đăng nhập lại bằng phiên đã lưu.");
    } catch (e) {
      console.warn("[zalo] Phiên cũ hết hạn, chuyển sang quét QR:", e.message);
    }
  }
  if (!api) {
    const qrPath = path.join(dataDir, "zalo-qr.png");
    console.log(`[zalo] Mở file ${qrPath} và quét bằng Zalo của tài khoản AI (SIM riêng).`);
    api = await zalo.loginQR({ qrPath }, (event) => {
      // Lưu cookie/imei/userAgent để lần sau không phải quét lại
      const d = event?.data;
      if (d && d.cookie && d.imei && d.userAgent) {
        fs.writeFileSync(credFile, JSON.stringify({ cookie: d.cookie, imei: d.imei, userAgent: d.userAgent }));
        console.log("[zalo] Đã lưu phiên đăng nhập.");
      }
      // Trả về undefined để thư viện xử lý mặc định (lưu ảnh QR ra qrPath)
    });
  }
  const selfId = String(api.getOwnId?.() ?? "");

  // Hàng đợi gửi tin
  const delay = Number(env.ZALO_SEND_DELAY_MS || 4000);
  const queue = [];
  let running = false;
  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const { threadId, type, text } = queue.shift();
      try {
        await api.sendMessage({ msg: text }, threadId, type);
      } catch (e) {
        console.error("[zalo] gửi lỗi:", e.message);
      }
      await new Promise((r) => setTimeout(r, delay));
    }
    running = false;
  }
  const enqueue = (threadId, type, text) => {
    queue.push({ threadId: String(threadId), type, text });
    pump();
  };

  api.listener.on("message", async (message) => {
    try {
      if (message.isSelf) return;
      const content = message.data?.content;
      if (typeof content !== "string") return; // bỏ qua ảnh, sticker… trong prototype
      const fromId = String(message.data?.uidFrom || message.threadId);
      const displayName = message.data?.dName || "";
      let text = content;
      let reply;
      if (message.type === ThreadType.Group) {
        const mentioned = (message.data?.mentions || []).some((m) => String(m.uid) === selfId);
        if (!GROUP_TRIGGER.test(text) && !mentioned) return;
        text = text.replace(GROUP_TRIGGER, "").trim();
        const name = displayName ? `@${displayName} ` : "";
        reply = (t) => enqueue(message.threadId, ThreadType.Group, name + t);
      } else {
        reply = (t) => enqueue(message.threadId, ThreadType.User, t);
      }
      const isGroup = message.type === ThreadType.Group;
      await core.handle({ channel: "zalo", userId: fromId, displayName, text, reply, isGroup });
    } catch (e) {
      console.error("[zalo] xử lý tin lỗi:", e);
    }
  });
  api.listener.on("closed", () => console.warn("[zalo] Listener đã dừng (có thể do mở Zalo Web ở nơi khác)."));
  api.listener.start();
  console.log("[zalo] Đang nghe tin nhắn Zalo cá nhân.");

  return {
    name: "zalo",
    async sendUser(userId, text) {
      enqueue(userId, ThreadType.User, text);
    },
  };
}
