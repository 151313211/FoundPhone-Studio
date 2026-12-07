import { z } from "zod";
import { makeItem, type Item } from "../schema";
/**
 * Local social simulator state. Stored inside the player Runtime (one save per
 * work), so posts, comments, chats, unread counts and the interaction log are
 * isolated per save and restored on reload. Nothing is sent to real platforms.
 */
export const SOCIAL_APPS = {
  wechat: { post: "朋友圈", chat: "聊天", folder: "朋友圈", native: true },
  douyin: { post: "视频", chat: "私信", folder: "", native: false },
  qq: { post: "空间动态", chat: "聊天", folder: "空间", native: true },
  weibo: { post: "微博", chat: "私信", folder: "", native: false },
  bilibili: { post: "动态", chat: "私信", folder: "", native: false },
  instagram: { post: "帖子", chat: "私信", folder: "", native: false },
  tiktok: { post: "视频", chat: "私信", folder: "", native: false },
  discord: { post: "频道消息", chat: "频道聊天", folder: "", native: true },
  youtube: { post: "社区帖子", chat: "直播聊天室", folder: "", native: false },
  line: { post: "贴文", chat: "聊天", folder: "", native: true },
  facebook: { post: "动态", chat: "私信", folder: "", native: false },
  messenger: { post: "便签", chat: "聊天", folder: "", native: true },
  threads: { post: "串文", chat: "私信", folder: "", native: false },
} as const;
export type SocialAppId = keyof typeof SOCIAL_APPS;
export const socialAppIds = Object.keys(SOCIAL_APPS) as SocialAppId[];
export const isSocialApp = (id: string): id is SocialAppId =>
  Object.prototype.hasOwnProperty.call(SOCIAL_APPS, id);
export type Source = "player" | "story";
export type SocialPost = {
  id: string;
  app: SocialAppId;
  author: string;
  body: string;
  time: string;
  own: boolean;
  source: Source;
  edited?: boolean;
  /** "story" = 24h-style story (Instagram 限时动态); default is a feed post. */
  kind?: "post" | "story";
  /** Optional local image (validated data:image URL, downscaled). */
  media?: string;
};
export type SocialComment = {
  id: string;
  targetId: string;
  app: SocialAppId;
  author: string;
  body: string;
  time: string;
  own: boolean;
  source: Source;
};
export type SocialChat = {
  id: string;
  app: SocialAppId;
  thread: string;
  author: string;
  body: string;
  time: string;
  own: boolean;
  source: Source;
  kind: "text" | "sticker";
  sticker?: string;
  /** Links chat turns to one isolated mainline save when the conversation originated from it. */
  mainlineId?: string;
  mainlineKey?: string;
};
export type LogEntry = {
  id: string;
  app: SocialAppId;
  action:
    | "post"
    | "edit"
    | "delete"
    | "comment"
    | "like"
    | "favorite"
    | "chat"
    | "npc-post"
    | "story"
    | "npc-story"
    | "npc-comment"
    | "npc-chat"
    | "notification";
  text: string;
  time: string;
};
export type SocialState = {
  version: 1;
  posts: SocialPost[];
  comments: SocialComment[];
  chats: SocialChat[];
  reactions: Record<string, { liked?: boolean; favorite?: boolean }>;
  log: LogEntry[];
  unread: Record<string, number>;
  eventIds: string[];
  syncedSteps: number[];
  /** Local group chats (WeChat, LINE, QQ, Messenger). Thread name = group name. */
  groups: SocialGroup[];
};
export type SocialGroup = {
  id: string;
  app: SocialAppId;
  name: string;
  members: string[];
  time: string;
};
export const GROUP_APPS: SocialAppId[] = ["wechat", "line", "qq", "messenger"];
export const emptySocial = (): SocialState => ({
  version: 1,
  posts: [],
  comments: [],
  chats: [],
  reactions: {},
  log: [],
  unread: {},
  eventIds: [],
  syncedSteps: [],
  groups: [],
});
export const readSocial = (v: SocialState | undefined): SocialState =>
  v && v.version === 1 ? { ...emptySocial(), ...v } : emptySocial();
let counter = 0;
export const socialId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const clean = (s: string, max = 2000) => s.trim().slice(0, max);
function log(
  s: SocialState,
  app: SocialAppId,
  action: LogEntry["action"],
  text: string,
  time: string,
) {
  s.log = [
    ...s.log,
    { id: socialId("log"), app, action, text: text.slice(0, 300), time },
  ].slice(-300);
}
export function addPost(
  prev: SocialState,
  app: SocialAppId,
  author: string,
  body: string,
  time: string,
): SocialState {
  const text = clean(body);
  if (!text) return prev;
  const s = structuredClone(prev);
  s.posts.push({
    id: socialId("post-" + app),
    app,
    author,
    body: text,
    time,
    own: true,
    source: "player",
  });
  log(s, app, "post", `${author}发布${SOCIAL_APPS[app].post}：${text}`, time);
  return s;
}
export const isImageData = (v: string) =>
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 1_500_000;
/** Player post or story with optional image (Instagram create sheet). */
export function addMediaPost(
  prev: SocialState,
  app: SocialAppId,
  author: string,
  body: string,
  time: string,
  opts: { kind?: "post" | "story"; media?: string } = {},
): SocialState {
  const text = clean(body);
  const media = opts.media && isImageData(opts.media) ? opts.media : undefined;
  if (!text && !media) return prev;
  const kind = opts.kind ?? "post";
  const s = structuredClone(prev);
  s.posts.push({
    id: socialId((kind === "story" ? "story-" : "post-") + app),
    app,
    author,
    body: text,
    time,
    own: true,
    source: "player",
    kind,
    ...(media ? { media } : {}),
  });
  log(s, app, kind === "story" ? "story" : "post", `${author}发布${kind === "story" ? "快拍" : SOCIAL_APPS[app].post}：${text || "[图片]"}`, time);
  return s;
}
export const storiesOf = (s: SocialState, app: string) =>
  s.posts.filter((p) => p.app === app && p.kind === "story");
export const feedOf = (s: SocialState, app: string) =>
  s.posts.filter((p) => p.app === app && p.kind !== "story");
export function editPost(
  prev: SocialState,
  id: string,
  body: string,
  time: string,
): SocialState {
  const text = clean(body);
  const post = prev.posts.find((p) => p.id === id);
  if (!post || !post.own || !text) return prev;
  const s = structuredClone(prev);
  const p = s.posts.find((p) => p.id === id)!;
  p.body = text;
  p.edited = true;
  log(s, p.app, "edit", `${p.author}编辑了${SOCIAL_APPS[p.app].post}：${text}`, time);
  return s;
}
export function deletePost(
  prev: SocialState,
  id: string,
  time: string,
): SocialState {
  const post = prev.posts.find((p) => p.id === id);
  if (!post || !post.own) return prev;
  const s = structuredClone(prev);
  s.posts = s.posts.filter((p) => p.id !== id);
  s.comments = s.comments.filter((c) => c.targetId !== id);
  delete s.reactions[id];
  log(s, post.app, "delete", `${post.author}删除了${SOCIAL_APPS[post.app].post}：${post.body}`, time);
  return s;
}
export function addComment(
  prev: SocialState,
  app: SocialAppId,
  targetId: string,
  author: string,
  body: string,
  time: string,
  source: Source = "player",
): SocialState {
  const text = clean(body, 1000);
  if (!text || !targetId) return prev;
  const s = structuredClone(prev);
  s.comments.push({
    id: socialId("comment-" + app),
    targetId,
    app,
    author,
    body: text,
    time,
    own: source === "player",
    source,
  });
  log(
    s,
    app,
    source === "player" ? "comment" : "npc-comment",
    `${author}评论：${text}`,
    time,
  );
  return s;
}
export function deleteComment(prev: SocialState, id: string): SocialState {
  const c = prev.comments.find((c) => c.id === id);
  if (!c || !c.own) return prev;
  return { ...prev, comments: prev.comments.filter((x) => x.id !== id) };
}
export function toggleReaction(
  prev: SocialState,
  app: SocialAppId,
  targetId: string,
  kind: "liked" | "favorite",
  label: string,
  time: string,
): SocialState {
  const s = structuredClone(prev);
  const r = (s.reactions[targetId] ??= {});
  r[kind] = !r[kind];
  if (r[kind])
    log(s, app, kind === "liked" ? "like" : "favorite", `${kind === "liked" ? "点赞" : "收藏"}了：${label.slice(0, 80)}`, time);
  return s;
}
export function addChat(
  prev: SocialState,
  app: SocialAppId,
  thread: string,
  author: string,
  body: string,
  time: string,
  opts: { own?: boolean; source?: Source; sticker?: string; mainlineId?: string; mainlineKey?: string } = {},
): SocialState {
  const text = opts.sticker ? clean(body || "[貼圖]", 90) : clean(body);
  const room = clean(thread, 60);
  if (!text || !room) return prev;
  if (opts.mainlineKey && prev.chats.some(c => c.mainlineKey === opts.mainlineKey)) return prev;
  const own = opts.own ?? true;
  const s = structuredClone(prev);
  s.chats.push({
    id: socialId("chat-" + app),
    app,
    thread: room,
    author,
    body: text,
    time,
    own,
    source: opts.source ?? "player",
    kind: opts.sticker ? "sticker" : "text",
    ...(opts.sticker ? { sticker: opts.sticker } : {}),
    ...(opts.mainlineId ? { mainlineId: opts.mainlineId } : {}),
    ...(opts.mainlineKey ? { mainlineKey: opts.mainlineKey } : {}),
  });
  log(s, app, own ? "chat" : "npc-chat", `[${room}] ${author}：${text}`, time);
  return s;
}
export function createGroup(
  prev: SocialState,
  app: SocialAppId,
  name: string,
  members: string[],
  time: string,
): SocialState {
  const room = clean(name, 60);
  const people = [...new Set(members.map((m) => clean(m, 40)).filter(Boolean))].slice(0, 30);
  if (!GROUP_APPS.includes(app) || !room || !people.length) return prev;
  if (prev.groups.some((g) => g.app === app && g.name === room)) return prev;
  const s = structuredClone(prev);
  s.groups.push({ id: socialId("group-" + app), app, name: room, members: people, time });
  log(s, app, "chat", `创建群聊「${room}」：${people.join("、")}`, time);
  return s;
}
export const groupOf = (s: SocialState, app: string, thread: string) =>
  s.groups.find((g) => g.app === app && g.name === thread);
/** Validates generated replies: authors must be the DM peer or group members. */
export function acceptReplies(
  replies: { author?: string; body: string }[],
  allowed: string[],
): { author: string; body: string }[] {
  const out = replies
    .map((r) => ({
      author: (r.author ?? "").trim() || (allowed.length === 1 ? allowed[0] : ""),
      body: clean(r.body),
    }))
    .filter((r) => r.body && allowed.includes(r.author))
    .slice(0, 5);
  return out;
}
export function markRead(prev: SocialState, app: string): SocialState {
  if (!prev.unread[app]) return prev;
  const unread = { ...prev.unread };
  delete unread[app];
  return { ...prev, unread };
}
export const storyEventSchema = z
  .object({
    id: z
      .string()
      .regex(/^[A-Za-z0-9_.:-]{1,80}$/),
    app: z.enum(socialAppIds as [SocialAppId, ...SocialAppId[]]),
    type: z.enum(["post", "story", "comment", "chat", "notification"]),
    author: z.string().trim().min(1).max(40),
    body: z.string().trim().min(1).max(2000),
    thread: z.string().trim().max(60).optional(),
    target: z.string().max(120).optional(),
  })
  .strict();
export type StoryEvent = z.infer<typeof storyEventSchema>;
/** Validate an untrusted API payload. Invalid entries are dropped, never repaired into fake content. */
export function parseStoryEvents(raw: unknown): {
  events: StoryEvent[];
  rejected: number;
} {
  const list =
    raw && typeof raw === "object" && Array.isArray((raw as { events?: unknown }).events)
      ? (raw as { events: unknown[] }).events
      : Array.isArray(raw)
        ? raw
        : null;
  if (!list) throw Error("主线 API 返回格式无效：缺少 events 数组");
  const events: StoryEvent[] = [];
  let rejected = 0;
  for (const e of list.slice(0, 30)) {
    const r = storyEventSchema.safeParse(e);
    if (r.success) events.push(r.data);
    else rejected++;
  }
  return { events, rejected };
}
/**
 * Route validated story events to their own app only. Events are deduplicated
 * by `app:id`, so retries, reloads and navigation never apply an event twice.
 */
export function applyStoryEvents(
  prev: SocialState,
  events: StoryEvent[],
  installed: string[],
  time: string,
  appName: (id: string) => string = (id) => id,
): { state: SocialState; notifications: string[]; applied: number; skipped: number } {
  let s = structuredClone(prev);
  const notifications: string[] = [];
  let applied = 0,
    skipped = 0;
  for (const e of events) {
    const key = `${e.app}:${e.id}`;
    if (s.eventIds.includes(key) || !installed.includes(e.app)) {
      skipped++;
      continue;
    }
    if (e.type === "story" && e.app !== "instagram") {
      skipped++;
      continue;
    }
    if (e.type === "story") {
      s.posts.push({
        id: `evt-${e.app}-${e.id}`,
        app: e.app,
        author: e.author,
        body: e.body,
        time,
        own: false,
        source: "story",
        kind: "story",
      });
      log(s, e.app, "npc-story", `${e.author}发布快拍：${e.body}`, time);
    } else if (e.type === "post") {
      s.posts.push({
        id: `evt-${e.app}-${e.id}`,
        app: e.app,
        author: e.author,
        body: e.body,
        time,
        own: false,
        source: "story",
      });
      log(s, e.app, "npc-post", `${e.author}发布${SOCIAL_APPS[e.app].post}：${e.body}`, time);
    } else if (e.type === "comment") {
      const target = e.target ?? "";
      const exists =
        s.posts.some((p) => p.id === target && p.app === e.app) ||
        target.startsWith("item:");
      if (!exists) {
        skipped++;
        continue;
      }
      s = addComment(s, e.app, target.replace(/^item:/, ""), e.author, e.body, time, "story");
    } else if (e.type === "chat") {
      s = addChat(s, e.app, e.thread || e.author, e.author, e.body, time, {
        own: false,
        source: "story",
      });
    } else {
      notifications.push(`${appName(e.app)}：${e.author} ${e.body}`.slice(0, 300));
      log(s, e.app, "notification", `${e.author}：${e.body}`, time);
    }
    s.unread[e.app] = (s.unread[e.app] ?? 0) + 1;
    s.eventIds = [...s.eventIds, key].slice(-2000);
    applied++;
  }
  return { state: s, notifications, applied, skipped };
}
/** Local content rendered by each original app skin as ordinary items. */
export function socialItems(s: SocialState, app: string): Item[] {
  if (!isSocialApp(app)) return [];
  const cfg = SOCIAL_APPS[app];
  // Posts render through SocialFeed inside each original skin (with
  // actions); only native messaging apps receive chats as ordinary items.
  const chats = cfg.native
    ? s.chats
        .filter((c) => c.app === app)
        .map((c) =>
          makeItem({
            id: c.id,
            title: c.thread,
            body: c.body,
            sender: c.own ? "我" : c.author,
            time: c.time,
            outgoing: c.own,
            read: true,
            folder: app === "discord" ? discordChannel(c.thread) : "",
            meta: {
              local: "true",
              source: c.source,
              ...(app === "discord" && c.thread.includes("/")
                ? { server: c.thread.split("/")[0] }
                : {}),
              ...(c.sticker ? { sticker: c.sticker } : {}),
            },
          }),
        )
    : [];
  return chats;
}
/** Discord threads are stored as "server/channel"; plain names are channels. */
export const discordChannel = (thread: string) =>
  thread.includes("/") ? thread.slice(thread.indexOf("/") + 1) : thread;
export function logSummary(s: SocialState, limit = 30) {
  return s.log
    .slice(-limit)
    .map((l) => `${l.time} [${l.app}] ${l.text}`)
    .join("\n");
}

// Characters common in one script but not the other, for a cheap script guess.
const SIMP = "们这说时对会为发过还没让给吗么来个国后见里话问当经开关门东车长马鸟鱼书现实点学觉谢爱头们边变欢应";
const TRAD = "們這說時對會為發過還沒讓給嗎麼來個國後見裡話問當經開關門東車長馬鳥魚書現實點學覺謝愛頭們邊變歡應";
/**
 * Language hint for a character's replies, from their own existing lines:
 * kana → Japanese, Hangul → Korean, otherwise Simplified vs Traditional
 * Chinese by marker characters, then Latin → English. Defaults to
 * Simplified Chinese (mainland characters) when nothing is known.
 */
export function languageHint(lines: string[]): string {
  const t = lines.join("");
  if (/[\u3040-\u30ff]/.test(t)) return "日语";
  if (/[\uac00-\ud7af]/.test(t)) return "韩语";
  let simp = 0,
    trad = 0;
  for (const ch of t) {
    if (SIMP.includes(ch) && !TRAD.includes(ch)) simp++;
    else if (TRAD.includes(ch) && !SIMP.includes(ch)) trad++;
  }
  if (trad > simp) return "繁体中文";
  if (simp > 0 || /\p{Script=Han}/u.test(t)) return "简体中文";
  if (/[A-Za-z]{3,}/.test(t)) return "English";
  return "简体中文";
}
