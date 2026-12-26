import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./store.js";
import { createCore } from "./core.js";
import { createAI } from "./ai.js";
import { createChatLog } from "./chatlog.js";
import { createInvites, startInviteServer } from "./invite.js";
import { createQuiz } from "./quiz.js";
import { dailyBackup } from "./backup.js";
import { readWebapp } from "./webapp-sync.js";
import { createSimAdapter, startSimServer } from "./sim.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;

const store = new Store(path.join(root, env.DATA_DIR || "data", "db.json"));
const aiMode = env.AI_MODE || (env.ANTHROPIC_API_KEY ? "claude" : "offline");
const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: aiMode, model: env.CLAUDE_MODEL || "claude-sonnet-5-6" });

const adapters = {};
// nhật ký trò chuyện cho người hỗ trợ xem lại (LS, LSDOI), mỗi ngày một file, giữ CHATLOG_DAYS ngày
const chatlog = createChatLog({ dir: path.join(root, env.DATA_DIR || "data", "chatlog"), retentionDays: Number(env.CHATLOG_DAYS || 90) });
chatlog.prune();
// link mời + mã QR từng đội: lượt quét ghi vào data/invites.jsonl
const invites = createInvites({ file: path.join(root, env.DATA_DIR || "data", "invites.jsonl"), store, external: env.INVITE_STATIC === "1" });
const publicUrl = (env.PUBLIC_URL || "").trim();
// bài kiểm tra: câu hỏi soạn riêng (scripts/load-questions.js) và chép từ web app. Chưa đủ câu cơ bản thì người hỗ trợ duyệt như cũ.
const quiz = createQuiz({ file: path.join(root, env.DATA_DIR || "data", "quiz.json"), store });
// giỏ hàng lấy từ web app booking (chỉ đọc file SQLite của web app). Để trống WEBAPP_DB = dùng giỏ hàng mẫu.
const webappDb = (env.WEBAPP_DB || "").trim() ? path.resolve(root, env.WEBAPP_DB.trim()) : "";
const catalog = webappDb ? { read: () => readWebapp(webappDb) } : null;
const core = createCore({ store, ai, adapters, chatlog, invites, quiz, publicUrl, catalog, splitReplies: env.SPLIT_REPLIES !== "0", mergeMs: Number(env.MERGE_SECONDS ?? 4) * 1000, nextTierTeaser: env.BENEFITS_NEXT_TIER !== "0", proofDir: path.join(root, env.DATA_DIR || "data", "proofs"), relayIdleMs: Number(env.RELAY_IDLE_MIN || 30) * 60000, adminCode: env.ADMIN_CODE || "", buyerZalo: (env.BUYER_ZALO || "").trim() });

const sim = createSimAdapter();
adapters.sim = sim;
// chạy Zalo thật thì không tự dựng dữ liệu mẫu (bấm "Dựng lại dữ liệu mẫu" trên trang giả lập nếu cần)
if (!store.db.members.length && env.ZALO_ENABLED !== "1") core.seedDemo("sim");
const bank = {
  token: env.BANK_TOKEN || "",
  senders: (env.BANK_SENDERS || "").split(",").map((s) => s.trim()).filter(Boolean),
  allowSim: env.ZALO_ENABLED !== "1",
};
const publicPort = Number(env.PUBLIC_PORT || 3301);
const zaloInfo = env.ZALO_ENABLED === "1" ? { status: { state: "starting", note: "Đang khởi động" }, qrPath: path.join(root, env.DATA_DIR || "data", "zalo-qr.png") } : null;
startSimServer({ core, store, sim, ai, port: Number(env.PORT || 3300), bank, invite: { publicUrl, port: publicPort }, zalo: zaloInfo, admin: { chatlog, invites, publicUrl, password: (env.ADMIN_WEB_PASSWORD || "").trim() } });
// cổng công khai: chỉ trang mời + ảnh QR (đưa ra Internet bằng Cloudflare Tunnel). Không mở cổng PORT ra ngoài.
startInviteServer({ invites, store, port: publicPort, publicUrl, botPhone: env.ZALO_BOT_PHONE || "" });
if (!quiz.enabled()) console.log("[quiz] Chưa có đủ câu hỏi cơ bản (node scripts/load-questions.js): NMG mới chờ người hỗ trợ duyệt như cũ.");
if (!publicUrl) console.log("[moi] Chưa đặt PUBLIC_URL: lệnh QR của người hỗ trợ chưa có link mời.");
if (!bank.token) console.log("[bank] Chưa đặt BANK_TOKEN: cổng nhận tin ngân hàng /api/bank đang tắt.");

if (zaloInfo) {
  const { startZaloPersonal, zaloStatus } = await import("./zalo-personal.js");
  zaloInfo.status = zaloStatus;
  // máy vừa bật có thể chưa có mạng: chưa nối được thì thử lại, giãn dần 15 giây -> 5 phút
  const connectZalo = (wait = 15000) =>
    startZaloPersonal({ core, root, env })
      .then((a) => (adapters.zalo = a))
      .catch((e) => {
        Object.assign(zaloStatus, { state: "closed", note: `Lỗi: ${e.message}. Tự thử lại sau ${Math.round(wait / 1000)} giây`, at: Date.now() });
        console.error(`[zalo] không nối được: ${e.message}, thử lại sau ${Math.round(wait / 1000)} giây`);
        setTimeout(() => connectZalo(Math.min(wait * 2, 5 * 60000)), wait);
      });
  connectZalo();
}

if (catalog) {
  const syncNow = () =>
    core.syncCatalog().then((r) => r && console.log(`[webapp] đồng bộ: ${r.projects} dự án, ${r.units} căn, còn trống ${r.free}${r.conflicts.length ? ", căn trùng " + r.conflicts.length : ""}`), (e) => console.error("[webapp] đồng bộ lỗi:", e.message));
  await syncNow();
  setInterval(syncNow, Math.max(1, Number(env.WEBAPP_SYNC_MIN || 5)) * 60000);
} else console.log("[webapp] Chưa đặt WEBAPP_DB: dùng giỏ hàng mẫu.");
setInterval(() => chatlog.prune(), 6 * 3600 * 1000);
// sao lưu dữ liệu mỗi ngày một bản (kiểm tra lúc bật và mỗi giờ), giữ BACKUP_DAYS bản
const backupNow = () => {
  try {
    const dir = dailyBackup({ dataDir: path.join(root, env.DATA_DIR || "data"), keep: Math.max(1, Number(env.BACKUP_DAYS || 14)) });
    if (dir) console.log("[sao-luu] đã lưu bản hôm nay: " + path.relative(root, dir));
  } catch (e) {
    console.error("[sao-luu] lỗi:", e.message);
  }
};
backupNow();
setInterval(backupNow, 3600 * 1000);
// xét M3 đầu tháng (chạy mỗi giờ, mỗi tháng chỉ xét một lần)
core.monthlyEliteCheck().catch(console.error);
setInterval(() => core.monthlyEliteCheck().catch(console.error), 3600 * 1000);
setInterval(() => core.expireHolds().catch(console.error), 60000);
// cơ chế NMG: hạn 15 phút gọi data, hạn 30 ngày căn độc quyền
setInterval(() => core.nmgTick().catch(console.error), 60000);
core.expireRelays().catch(console.error); // phiên VAO quá hạn trong lúc máy chủ tắt
setInterval(() => core.expireRelays().catch(console.error), 60000);
// ảnh NMG gửi chờ quá PROOF_REMIND_MIN phút (mặc định 30) mà người hỗ trợ chưa duyệt: nhắc người hỗ trợ một lần
setInterval(() => core.remindPendingProofs(Number(env.PROOF_REMIND_MIN || 30) * 60000).catch(console.error), 60000);
setInterval(() => core.remindOpenQuestions(Number(env.REMIND_AFTER_MIN || 120) * 60000).catch(console.error), 10 * 60000);

console.log(`[app] AI: ${ai.mode}${ai.mode === "claude" ? " (" + ai.model + ")" : " – chưa có ANTHROPIC_API_KEY, dùng tìm kiếm tài liệu đơn giản"}`);
