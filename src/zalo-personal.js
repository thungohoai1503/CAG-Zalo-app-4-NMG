// Kênh ZALO CÁ NHÂN (thử nghiệm) qua thư viện không chính thức zca-js.
// CẢNH BÁO: trái điều khoản Zalo, tài khoản có thể bị khoá. Dùng SIM riêng, quy mô nhỏ.
// Cài: npm install zca-js@2.2.0   — rồi đặt ZALO_ENABLED=1 trong .env. Quét QR tại http://localhost:3300/zalo
//
// - Tin nhắn riêng (1-1) với tài khoản AI: xử lý như mọi tin.
// - Tin trong NHÓM: chỉ xử lý khi bắt đầu bằng "@AI" hoặc "AI ơi" (hoặc tag tài khoản AI); trả lời ngay trong nhóm.
// - Gửi tin đi được xếp hàng, cách nhau ZALO_SEND_DELAY_MS (mặc định 4 giây) để giảm nguy cơ bị coi là spam.
// - Mất kết nối thì tự nối lại, giãn cách tăng dần (15 giây → tối đa 10 phút). Phiên đăng nhập hỏng hẳn thì hiện mã QR mới ở /zalo.
import fs from "node:fs";
import path from "node:path";
import { parseRich } from "./rich.js";

const GROUP_TRIGGER = /^\s*(@\s*AI\b|AI\s+ơi\b|AI\s+oi\b)[\s,:]*/i;

// trạng thái đăng nhập cho trang /zalo của máy chủ giả lập
export const zaloStatus = { state: "off", note: "", name: "", at: 0, reconnects: 0, lastDrop: null };
const setStatus = (state, note = "", name = "") => Object.assign(zaloStatus, { state, note, name: name || zaloStatus.name, at: Date.now() });

// thời gian chờ trước lần nối lại thứ n (tính từ 1)
export function reconnectDelay(n, code) {
  const steps = [15, 30, 60, 120, 300, 600];
  let s = steps[Math.min(n - 1, steps.length - 1)];
  // số này vừa được mở ở Zalo Web / Zalo PC: chờ lâu hơn để không giành kết nối qua lại liên tục
  if ((code === 3000 || code === 3003) && s < 120) s = 120;
  return s * 1000;
}

export async function startZaloPersonal({ core, root, env, timers = { setTimeout } }) {
  setStatus("starting", "Đang khởi động");
  let zca;
  try {
    zca = await import("zca-js");
  } catch {
    throw new Error("Chưa cài zca-js. Chạy: npm install zca-js");
  }
  const { Zalo, ThreadType, LoginQRCallbackEventType: EV } = zca;
  const dataDir = path.join(root, env.DATA_DIR || "data");
  const credFile = path.join(dataDir, "zalo-credentials.json");
  const qrPath = path.join(dataDir, "zalo-qr.png");

  let api = null;
  let selfId = "";
  let me = "";

  // đăng nhập: phiên đã lưu trước, hỏng thì quét QR (onlySaved: chỉ thử phiên đã lưu, không mở QR)
  async function login({ onlySaved = false } = {}) {
    const zalo = new Zalo({ selfListen: false, logging: false });
    if (fs.existsSync(credFile)) {
      try {
        const a = await zalo.login(JSON.parse(fs.readFileSync(credFile, "utf8")));
        console.log("[zalo] Đăng nhập lại bằng phiên đã lưu.");
        return a;
      } catch (e) {
        console.warn("[zalo] Phiên đã lưu không dùng được:", e.message);
        // lỗi mạng thì phiên vẫn còn tốt: báo lỗi để thử lại, không bắt quét QR
        if (onlySaved || /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|network/i.test(String(e.message))) throw e;
      }
    } else if (onlySaved) throw new Error("chưa có phiên đã lưu");
    console.log("[zalo] Mở http://localhost:3300/zalo và quét mã QR bằng Zalo của tài khoản trợ lý.");
    const a = await zalo.loginQR({ qrPath }, async (event) => {
      const t = event?.type;
      if (t === EV.QRCodeGenerated) {
        await event.actions.saveToFile(qrPath); // có callback thì thư viện không tự lưu ảnh
        setStatus("qr", "Mở Zalo trên điện thoại của số trợ lý → Quét mã QR");
      } else if (t === EV.QRCodeExpired) {
        setStatus("starting", "Mã QR hết hạn, đang tạo mã mới");
        event.actions.retry();
      } else if (t === EV.QRCodeScanned) {
        setStatus("scanned", "Đã quét, bấm Đăng nhập trên điện thoại", event.data?.display_name);
      } else if (t === EV.QRCodeDeclined) {
        setStatus("starting", "Điện thoại đã từ chối, đang tạo mã mới");
        event.actions.retry();
      } else if (t === EV.GotLoginInfo) {
        // Lưu cookie/imei/userAgent để lần sau không phải quét lại (file nằm trong data/, không commit)
        const d = event.data;
        fs.writeFileSync(credFile, JSON.stringify({ cookie: d.cookie, imei: d.imei, userAgent: d.userAgent }));
        console.log("[zalo] Đã lưu phiên đăng nhập.");
      }
    });
    fs.rmSync(qrPath, { force: true });
    return a;
  }

  // ---------- hàng đợi gửi tin (giữ nguyên qua các lần nối lại; đang mất kết nối thì chờ) ----------
  const delay = Number(env.ZALO_SEND_DELAY_MS || 4000);
  // phần tiếp theo của cùng một câu trả lời (cùng người, xếp hàng gần như cùng lúc): chờ ngắn như người đang gõ tiếp
  const partDelay = Number(env.ZALO_PART_DELAY_MS || 1500);
  const queue = [];
  let running = false;
  let online = false;
  async function pump() {
    if (running || !online) return;
    running = true;
    while (queue.length && online) {
      const { threadId, type, text, image, at } = queue[0];
      try {
        const attachments = image ? [{ data: image.data, filename: image.filename, metadata: { totalSize: image.data.length, width: image.width, height: image.height } }] : undefined;
        const { text: msg, styles } = parseRich(text);
        await api.sendMessage({ msg, ...(styles.length ? { styles } : {}), ...(attachments ? { attachments } : {}) }, threadId, type);
        queue.shift();
      } catch (e) {
        console.error("[zalo] gửi lỗi:", e.message);
        if (!online) break; // mất kết nối giữa chừng: giữ tin lại, nối lại xong gửi tiếp
        queue.shift();
      }
      const next = queue[0];
      const sameReply = next && next.threadId === threadId && Math.abs((next.at || 0) - (at || 0)) < 3000;
      await new Promise((r) => setTimeout(r, sameReply ? partDelay : delay));
    }
    running = false;
  }
  const enqueue = (threadId, type, text, image) => {
    queue.push({ threadId: String(threadId), type, text, image, at: Date.now() });
    pump();
  };

  // tải ảnh CTV gửi (link ảnh trên máy chủ Zalo), tối đa 10 MB
  async function downloadImage(url) {
    if (!/^https:\/\//i.test(url || "")) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`tải ảnh lỗi ${res.status}`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > 10 * 1024 * 1024) throw new Error("ảnh quá lớn");
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > 10 * 1024 * 1024) throw new Error("ảnh quá lớn");
    return { data, mime: res.headers.get("content-type") || "image/jpeg" };
  }

  async function onMessage(message) {
    try {
      if (message.isSelf) return;
      const content = message.data?.content;
      const isPhoto = message.data?.msgType === "chat.photo" && content && typeof content === "object";
      if (typeof content !== "string" && !isPhoto) return; // bỏ qua sticker, file, giọng nói… trong prototype
      const fromId = String(message.data?.uidFrom || message.threadId);
      const displayName = message.data?.dName || "";
      let text = isPhoto ? String(content.title || content.description || "").trim() : content;
      let image = null;
      if (isPhoto) {
        if (message.type === ThreadType.Group) return; // ảnh trong nhóm: bỏ qua
        try {
          let hd = "";
          try {
            hd = JSON.parse(content.params || "{}").hd || "";
          } catch {}
          image = await downloadImage(hd || content.href || content.thumb);
        } catch (e) {
          console.warn("[zalo] không tải được ảnh:", e.message);
        }
        if (!image) return enqueue(message.threadId, ThreadType.User, "Dạ em chưa tải được ảnh này ạ, anh/chị gửi lại giúp em nhé.");
      }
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
      await core.handle({ channel: "zalo", userId: fromId, displayName, text, reply, isGroup, image });
    } catch (e) {
      console.error("[zalo] xử lý tin lỗi:", e);
    }
  }

  // ---------- kết nối + tự nối lại ----------
  let attempt = 0;
  let pendingTimer = null;
  function listen(a) {
    api = a;
    selfId = String(api.getOwnId?.() ?? "");
    api.listener.on("message", onMessage);
    api.listener.on("connected", () => {
      online = true;
      if (attempt > 0) console.log(`[zalo] Đã nối lại sau ${attempt} lần thử.`);
      attempt = 0;
      setStatus("online", "Đang nghe tin nhắn", me);
      pump();
    });
    api.listener.on("closed", (code, reason) => {
      online = false;
      zaloStatus.lastDrop = { at: Date.now(), code, reason: String(reason || "") };
      const why = code === 3000 || code === 3003 ? "số này vừa được mở ở Zalo Web / Zalo PC" : `mã ${code}`;
      console.warn(`[zalo] Mất kết nối (${why}).`);
      scheduleReconnect(code, why);
    });
    // thư viện tự thử lại vài lần với lỗi mạng thoáng qua; hết lượt thì báo "closed" và mình nối lại
    api.listener.start({ retryOnClose: true });
  }

  function scheduleReconnect(code, why) {
    if (pendingTimer) return;
    attempt++;
    zaloStatus.reconnects++;
    const wait = reconnectDelay(attempt, code);
    setStatus("reconnecting", `Mất kết nối (${why}). Tự nối lại sau ${Math.round(wait / 1000)} giây (lần ${attempt}). Đừng mở số trợ lý trên Zalo Web / Zalo PC.`);
    pendingTimer = timers.setTimeout(async () => {
      pendingTimer = null;
      try {
        try {
          api.listener.stop?.();
        } catch {}
        // phiên đã lưu thường vẫn dùng được; hỏng hẳn sau 3 lần thì chuyển sang quét QR mới
        const a = await login({ onlySaved: attempt < 3 });
        listen(a);
      } catch (e) {
        console.warn("[zalo] Nối lại chưa được:", e.message);
        scheduleReconnect(code, why);
      }
    }, wait);
  }

  listen(await login());
  try {
    const info = await api.fetchAccountInfo?.();
    me = info?.profile?.displayName || info?.displayName || "";
  } catch {}
  setStatus("online", "Đang nghe tin nhắn", me);
  online = true;
  console.log(`[zalo] Đang nghe tin nhắn Zalo cá nhân${me ? " (" + me + ")" : ""}.`);

  // hồ sơ Zalo của người nhắn: giới tính (người dùng tự chọn: 0 nam, 1 nữ) và số điện thoại.
  // Zalo thường giấu số của người chưa kết bạn / đã tắt hiện số, khi đó phone = "".
  const profileCache = new Map();
  async function profile(userId) {
    const id = String(userId);
    if (profileCache.has(id)) return profileCache.get(id);
    let out = { gender: null, phone: "" };
    try {
      const r = await api.getUserInfo(id);
      const profiles = { ...(r?.unchanged_profiles || {}), ...(r?.changed_profiles || {}) };
      const p = profiles[id] || profiles[`${id}_0`] || Object.values(profiles)[0];
      if (p && (p.gender === 0 || p.gender === 1)) out.gender = p.gender === 1 ? "female" : "male";
      // số dạng 84xxxxxxxxx hoặc 0xxxxxxxxx -> 0xxxxxxxxx; không hợp lệ thì bỏ
      const digits = String(p?.phoneNumber || "").replace(/\D/g, "").replace(/^84(?=\d{9,10}$)/, "0");
      if (/^0\d{9,10}$/.test(digits)) out.phone = digits;
      console.log(`[zalo] hồ sơ ${id}: ${out.phone ? "có số điện thoại" : "Zalo không cho xem số"}`);
    } catch (e) {
      console.warn("[zalo] không đọc được hồ sơ:", e.message);
      return null; // lỗi tạm thời (vd đang mất kết nối): không nhớ kết quả để lần sau thử lại
    }
    profileCache.set(id, out);
    return out;
  }
  const gender = async (userId) => (await profile(userId))?.gender ?? null;
  const phone = async (userId) => (await profile(userId))?.phone || "";

  return {
    name: "zalo",
    rich: true, // hiểu dấu đánh kiểu chữ [[b]]…[[/]] (src/rich.js)
    gender,
    phone,
    async sendUser(userId, text) {
      enqueue(userId, ThreadType.User, text);
    },
    // ảnh { data: Buffer, filename: "x.png", width, height } kèm chú thích
    async sendImage(userId, image, caption = "") {
      enqueue(userId, ThreadType.User, caption, image);
    },
  };
}
