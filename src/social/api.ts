import { z } from "zod";
import { parseStoryEvents, type MainlineSocialUpdate, type StoryEvent } from "./model";
/**
 * Optional, player-configured AI endpoints (OpenAI-compatible
 * /chat/completions). Stored only in this browser, never in a story or save.
 * Nothing is called unless the player configures it.
 */
export const AI_KEY = "foundphone-ai-v1";
export const AI_KEY_V2 = "foundphone-ai-v2";
const endpoint = z.object({
  baseUrl: z.string().max(300).default(""),
  apiKey: z.string().max(500).default(""),
  model: z.string().max(120).default(""),
});
/** Legacy single-config format (v1), migrated on first load. */
export const aiConfigSchema = z.object({
  story: endpoint.default({ baseUrl: "", apiKey: "", model: "" }),
  chat: endpoint.default({ baseUrl: "", apiKey: "", model: "" }),
  chatUsesStory: z.boolean().default(false),
});
export type Endpoint = z.infer<typeof endpoint>;
export const profileSchema = endpoint.extend({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
  name: z.string().max(60).default("未命名"),
});
export type ApiProfile = z.infer<typeof profileSchema>;
/** Multiple profiles; each use (主线 / 消息) is assigned explicitly. */
export const aiSettingsSchema = z.object({
  version: z.literal(2).default(2),
  profiles: z.array(profileSchema).max(30).default([]),
  assignments: z
    .object({
      story: z.string().nullable().default(null),
      message: z.string().nullable().default(null),
    })
    .default({ story: null, message: null }),
  messageFallbackToStory: z.boolean().default(false),
});
export type AiConfig = z.infer<typeof aiSettingsSchema>;
export const emptyAi = (): AiConfig => aiSettingsSchema.parse({});
export const newProfileId = () =>
  "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function migrateV1(raw: unknown): AiConfig {
  const v1 = aiConfigSchema.parse(raw ?? {});
  const out = emptyAi();
  const has = (e: Endpoint) => !!(e.baseUrl || e.model || e.apiKey);
  if (has(v1.story)) {
    out.profiles.push({ id: "migrated-story", name: "主線（遷移）", ...v1.story });
    out.assignments.story = "migrated-story";
  }
  if (has(v1.chat) && !v1.chatUsesStory) {
    out.profiles.push({ id: "migrated-chat", name: "訊息（遷移）", ...v1.chat });
    out.assignments.message = "migrated-chat";
  }
  out.messageFallbackToStory = v1.chatUsesStory;
  return out;
}
export function loadAi(): AiConfig {
  try {
    const v2 = localStorage.getItem(AI_KEY_V2);
    if (v2) return aiSettingsSchema.parse(JSON.parse(v2));
    const v1 = localStorage.getItem(AI_KEY);
    if (v1) {
      const m = migrateV1(JSON.parse(v1));
      localStorage.setItem(AI_KEY_V2, JSON.stringify(m));
      return m;
    }
  } catch {
    /* corrupt settings fall back to empty */
  }
  return emptyAi();
}
export function saveAi(c: AiConfig) {
  localStorage.setItem(AI_KEY_V2, JSON.stringify(aiSettingsSchema.parse(c)));
}
export const configured = (e: Endpoint | undefined | null) =>
  !!e && /^https?:\/\/\S+$/.test(e.baseUrl.trim()) && !!e.model.trim();
const byId = (c: AiConfig, id: string | null) =>
  id ? c.profiles.find((p) => p.id === id) : undefined;
export const storyEndpoint = (c: AiConfig): Endpoint | null => {
  const p = byId(c, c.assignments.story);
  return configured(p) ? p! : null;
};
export const chatEndpoint = (c: AiConfig): Endpoint | null => {
  const p = byId(c, c.assignments.message);
  if (configured(p)) return p!;
  return c.assignments.message == null && c.messageFallbackToStory
    ? storyEndpoint(c)
    : null;
};
/** A real minimal request against the profile, used by 编辑／测试. */
export async function testEndpoint(e: Endpoint, signal?: AbortSignal) {
  return complete(e, [{ role: "user", content: "请只回复：OK" }], signal);
}
async function complete(
  e: Endpoint,
  messages: {
    role: "system" | "user";
    content: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];
  }[],
  signal?: AbortSignal,
) {
  const res = await fetch(e.baseUrl.trim().replace(/\/+$/, "") + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(e.apiKey ? { Authorization: "Bearer " + e.apiKey } : {}),
    },
    body: JSON.stringify({ model: e.model, messages, temperature: 0.8 }),
    signal,
  });
  if (!res.ok) throw Error(`API 請求失敗（HTTP ${res.status}）`);
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim())
    throw Error("API 未返回內容");
  return content;
}
function json(text: string): unknown {
  const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(body);
  } catch {
    throw Error("API 返回的不是有效 JSON");
  }
}
export type StoryContext = {
  title: string;
  owner: string;
  step: number;
  trace: string;
  log: string;
  apps: { id: string; name: string }[];
  ownPosts: { id: string; app: string; body: string }[];
  worldBook?: string;
};
export async function requestStoryEvents(
  e: Endpoint,
  ctx: StoryContext,
  signal?: AbortSignal,
): Promise<{ events: StoryEvent[]; rejected: number }> {
  const content = await complete(
    e,
    [
      {
        role: "system",
        content:
          '你是互动叙事“捡手机”的主线剧情引擎。根据剧情进度与玩家在社交 App 中的互动，生成少量合理的 App 事件。只输出 JSON：{"events":[{"id":"唯一短ID","app":"App ID","type":"post|story|comment|chat|notification","author":"角色名","body":"内容","thread":"聊天对象(仅chat)","target":"被评论的帖子ID(仅comment)"}]}。只使用给出的 App ID；只把内容放进合适的 App；不要编造玩家的发言。story 仅用于 instagram 的限时动态。' + (ctx.worldBook ? `\n\n【玩家匯入的世界書／劇情約束】\n${ctx.worldBook}` : ""),
      },
      {
        role: "user",
        content: JSON.stringify({
          作品: ctx.title,
          机主: ctx.owner,
          剧情步骤: ctx.step,
          剧情轨迹: ctx.trace,
          可用App: ctx.apps,
          玩家帖子: ctx.ownPosts.slice(-10),
          玩家互动记录: ctx.log,
        }),
      },
    ],
    signal,
  );
  return parseStoryEvents(json(content));
}
export async function requestChatReply(
  e: Endpoint,
  ctx: {
    app: string;
    thread: string;
    owner: string;
    /** Characters who may answer: the DM peer, or the group members. */
    members: string[];
    group: boolean;
    personas: Record<string, { 资料: string; 回复语言: string }>;
    history: { author: string; body: string; own: boolean }[];
    log: string;
    mainlineTranscript?: string;
    worldBook?: string;
  },
  signal?: AbortSignal,
): Promise<{ author: string; body: string }[]> {
  const rule = ctx.group
    ? `这是群聊「${ctx.thread}」，成员：${ctx.members.join("、")}。由一位或多位成员按各自人设回复机主${ctx.owner}（不必每人都回）。只输出 JSON：{"replies":[{"author":"成员名","body":"内容"}]}。`
    : `你扮演角色“${ctx.members[0]}”，与机主${ctx.owner}私聊。只输出 JSON：{"replies":[{"author":"${ctx.members[0]}","body":"回复内容"}]}。`;
  const content = await complete(
    e,
    [
      {
        role: "system",
        content: `你在手机模拟器的 ${ctx.app} 中扮演故事角色。${rule}保持角色口吻与已知剧情一致，简短自然，不要替机主发言。每个角色必须使用角色资料中「回复语言」所写的语言与字体（例如简体中文角色只用简体字），不要跟随玩家界面的繁体中文或玩家消息的字体。${ctx.worldBook ? `\n\n【玩家匯入的世界書／劇情約束】\n${ctx.worldBook}` : ""}`, 
      },
      {
        role: "user",
        content: JSON.stringify({
          角色资料: ctx.personas,
          最近聊天记录: ctx.history.slice(-20),
          主线与玩家互动记录: ctx.log,
          linkedAppMessages: ctx.mainlineTranscript,
        }),
      },
    ],
    signal,
  );
  const item = z.object({ author: z.string().max(60).optional(), body: z.string().trim().min(1).max(2000) });
  const r = z
    .union([
      z.object({ replies: z.array(item).min(1).max(8) }),
      z.object({ reply: z.string().trim().min(1).max(2000) }).transform((x) => ({ replies: [{ body: x.reply }] })),
    ])
    .safeParse(json(content));
  if (!r.success) throw Error("API 回覆格式無效");
  return r.data.replies.map((x: { author?: string; body: string }) => ({ author: x.author ?? "", body: x.body }));
}

const mainlineApps = ["wechat", "qq", "weibo", "douyin", "bilibili"] as const;
export type MainlineMessage = { characterId: string; app: typeof mainlineApps[number]; body: string };
/** Backward-compatible numbered choice extraction for models that put 1–5 in narrative only. */
export function extractMainlineChoices(narrative: string, declared: string[] = []): { narrative: string; choices: string[] } {
  const lines = narrative.split(/\r?\n/);
  const marker = (line: string) => {
    const match = line.match(/^\s*(?:[-*]\s*)?([1-5])[.．、)]\s*(.+?)\s*$/);
    return match ? { number: Number(match[1]), text: match[2] } : undefined;
  };
  const heading = /(此刻|你可以|可以選|可選|選項|選擇|請選|以下選項|choose|options)/i;
  for (let start = 0; start < lines.length; start++) {
    if (marker(lines[start])?.number !== 1) continue;
    const parsed: string[] = [];
    let current = marker(lines[start])!.text;
    let expected = 2;
    let end = start;
    let nextIndex = start + 1;
    for (; nextIndex < lines.length && expected <= 5; nextIndex++) {
      const m = marker(lines[nextIndex]);
      if (m?.number === expected) {
        parsed.push(current);
        current = m.text;
        expected++;
        end = nextIndex;
        continue;
      }
      if (m) break;
      if (!lines[nextIndex].trim()) break;
      if (/^\s*(?:---+|___+)\s*$/.test(lines[nextIndex])) break;
      current += ` ${lines[nextIndex].trim()}`;
      end = nextIndex;
    }
    parsed.push(current);
    if (parsed.length < 2) continue;
    const hasHeading = lines.slice(Math.max(0, start - 3), start).some(line => heading.test(line));
    const hasTrailingText = lines.slice(end + 1).some(line => line.trim());
    if (!hasHeading && !(parsed.length >= 3 && !hasTrailingText)) continue;
    let removeFrom = start;
    if (hasHeading) {
      for (let i = start - 1; i >= Math.max(0, start - 3); i--) {
        if (heading.test(lines[i])) { removeFrom = i; break; }
      }
    }
    const clean = (s: string) => s.replace(/\*{1,2}/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
    const choices = declared.length ? declared : parsed.map(clean).filter(Boolean).slice(0, 5);
    const cleanedNarrative = [...lines.slice(0, removeFrom), ...lines.slice(end + 1)]
      .join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return { narrative: cleanedNarrative || narrative.trim(), choices };
  }
  return { narrative: narrative.trim(), choices: declared.slice(0, 5) };
}
const mainlineAppIds = ["wechat", "qq", "weibo", "douyin", "bilibili", "twitter", "instagram", "threads", "tiktok", "facebook", "youtube", "line", "messenger", "discord"] as const;
/** A confirmed mainline turn; this endpoint is never called by opening the library or editing drafts. */
export async function requestMainlineTurn(
  e: Endpoint,
  ctx: {
    script: unknown;
    action: string;
    previousRounds: { round: number | string; action: string; narrative: string }[];
    currentStats: Record<string, number>;
    currentAffinities: Record<string, number>;
    linkedMessages?: { app: string; thread: string; author: string; body: string; own: boolean }[];
    installedApps?: string[];
    availablePosts?: { id: string; app: string; author: string; body: string }[];
    dmInstructions?: string;
    worldBook?: string;
  },
  signal?: AbortSignal,
): Promise<{ narrative: string; choices: string[]; statChanges: Record<string, number>; affinityChanges: Record<string, number>; messages: MainlineMessage[]; appUpdates: MainlineSocialUpdate[] }> {
  const raw = await complete(e, [
    {
      role: "system",
      content: `你是互動文字主線主持人，請全程使用繁體中文，尊重玩家劇本、人物設定與互動邊界。只補充劇本尚未設定的內容，不要覆蓋已填資料。根據玩家行動與同一存檔的 App 聊天自然推進故事，不替玩家決定行動，也不替玩家做選擇。角色直接說話請獨立換行，使用「角色姓名：台詞」格式，姓名須與劇本角色設定一致，讓介面能辨識並呈現角色發言框；旁白另起行，不要把角色台詞混在旁白段落中。每回合請另外提供 1 至 5 個可選擇的下一步 choices，內容要具體、可多選，由介面編號顯示；選項只放在 choices 陣列，不要在 narrative 重複列出編號選項。角色的聊天訊息放進 messages，只能使用 wechat、qq、weibo、douyin、bilibili；中國角色不得使用海外 App。若且唯若本回合劇情明確發生社群／App 操作（例如玩家發文、角色留言、角色回覆），才寫入 appUpdates，不要憑空新增未在劇情發生的操作。appUpdates 的 app 必須在已安裝清單中；玩家可使用任一已安裝 App，NPC 僅可使用 wechat、qq、weibo、douyin、bilibili。appUpdates 支援 post（actor 為 player 或角色ID）、comment、like；post/comment 需要 body，comment/like 的 targetId 必須是可用貼文 ID 或本回合新貼文的 update:<id>。只輸出 JSON：{"narrative":"劇情回覆","choices":["選項文字"],"statChanges":{"數值ID":數字增減量},"affinityChanges":{"角色ID":數字增減量},"messages":[{"characterId":"攻略角色ID","app":"wechat","body":"角色訊息"}],"appUpdates":[{"id":"本回合唯一ID","type":"post","app":"twitter","actor":"player","body":"發文內容"},{"id":"回覆ID","type":"comment","app":"twitter","actor":"角色ID","targetId":"update:本回合唯一ID","body":"留言內容"}]}。沒有變化時回傳空物件／空陣列。數值變化必須是有限數字；只能使用劇本中已存在的角色ID和數值ID。${ctx.dmInstructions ? `\n\n【玩家的 DM 修正指示】\n${ctx.dmInstructions}\n本指示必須優先遵守，不要再輸出玩家明確排除的內容。` : ""}${ctx.worldBook ? `\n\n【玩家匯入的世界書／劇情約束】\n${ctx.worldBook}` : ""}`,
    },
    {
      role: "user",
      content: JSON.stringify({劇本: ctx.script, 玩家行動: ctx.action, 前幾回合: ctx.previousRounds.slice(-8), 目前通用數值: ctx.currentStats, 目前好感度: ctx.currentAffinities, 同一存檔App聊天: ctx.linkedMessages?.slice(-40) ?? [], 已安裝App: ctx.installedApps ?? [], 可供引用的貼文: ctx.availablePosts?.slice(-50) ?? []}),
    },
  ], signal);
  const parsed = z.object({
    narrative: z.string().trim().min(1).max(20_000),
    choices: z.array(z.string().trim().min(1).max(500)).max(5).default([]),
    statChanges: z.record(z.string().max(80), z.number().finite()).default({}),
    affinityChanges: z.record(z.string().max(80), z.number().finite()).default({}),
    messages: z.array(z.object({ characterId: z.string().max(80), app: z.string().max(40), body: z.string().trim().min(1).max(2000) })).max(12).default([]),
    appUpdates: z.array(z.object({ id: z.string().trim().min(1).max(80), type: z.enum(["post", "comment", "like"]), app: z.string().max(40), actor: z.string().max(80).default("player"), targetId: z.string().max(120).optional(), body: z.string().trim().max(2000).optional() })).max(20).default([]),
  }).safeParse(json(raw));
  if (!parsed.success) throw Error("主線 API 回傳格式無效；請確認模型能依 JSON 格式回覆");
  const messages = parsed.data.messages.filter((m): m is MainlineMessage => (mainlineApps as readonly string[]).includes(m.app));
  const appUpdates = parsed.data.appUpdates.filter((u): u is MainlineSocialUpdate => (mainlineAppIds as readonly string[]).includes(u.app));
  const separated = extractMainlineChoices(parsed.data.narrative, parsed.data.choices);
  return { ...parsed.data, ...separated, messages, appUpdates };
}

/** Describes a sticker image (meaning + emotion) with the 讯息 API, OpenAI-style image_url. */
export async function describeSticker(e: Endpoint, image: string, name: string, signal?: AbortSignal) {
  if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(image)) throw Error("貼圖圖片格式無效");
  const content = await complete(
    e,
    [
      { role: "system", content: "你是聊天貼圖辨識助手。用一句話（30字以內）描述這張貼圖要表達的含義與情緒，例如「開心地點頭表示同意」。只輸出描述本身。" },
      { role: "user", content: [{ type: "text", text: `貼圖名稱：${name}` }, { type: "image_url", image_url: { url: image } }] },
    ],
    signal,
  );
  const d = content.trim().replace(/^["「『]|["」』]$/g, "").slice(0, 80);
  if (!d) throw Error("API 未返回描述");
  return d;
}
