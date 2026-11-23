import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./store.js";
import { createCore } from "./core.js";
import { createAI } from "./ai.js";
import { createSimAdapter, startSimServer } from "./sim.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;

const store = new Store(path.join(root, env.DATA_DIR || "data", "db.json"));
const aiMode = env.AI_MODE || (env.ANTHROPIC_API_KEY ? "claude" : "offline");
const ai = createAI({ knowledgeDir: path.join(root, "knowledge"), mode: aiMode, model: env.CLAUDE_MODEL || "claude-opus-5-5" });

const adapters = {};
const core = createCore({ store, ai, adapters, adminCode: env.ADMIN_CODE || "" });

const sim = createSimAdapter();
adapters.sim = sim;
if (!store.db.members.length) core.seedDemo("sim");
const bank = {
  token: env.BANK_TOKEN || "",
  senders: (env.BANK_SENDERS || "").split(",").map((s) => s.trim()).filter(Boolean),
  allowSim: env.ZALO_ENABLED !== "1",
};
startSimServer({ core, store, sim, ai, port: Number(env.PORT || 3300), bank });
if (!bank.token) console.log("[bank] Chưa đặt BANK_TOKEN: cổng nhận tin ngân hàng /api/bank đang tắt.");

if (env.ZALO_ENABLED === "1") {
  const { startZaloPersonal } = await import("./zalo-personal.js");
  adapters.zalo = await startZaloPersonal({ core, root, env });
}

setInterval(() => core.expireHolds().catch(console.error), 60000);
setInterval(() => core.remindOpenQuestions(Number(env.REMIND_AFTER_MIN || 120) * 60000).catch(console.error), 10 * 60000);

console.log(`[app] AI: ${ai.mode}${ai.mode === "claude" ? " (" + ai.model + ")" : " – chưa có ANTHROPIC_API_KEY, dùng tìm kiếm tài liệu đơn giản"}`);
