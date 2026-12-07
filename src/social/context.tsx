import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import type { Runtime, Work } from "../schema";
import {
  addChat,
  applyMainlineSocialUpdates,
  acceptReplies,
  languageHint,
  createGroup,
  groupOf,
  addComment,
  addPost,
  addMediaPost,
  applyStoryEvents,
  deleteComment,
  deletePost,
  editPost,
  isSocialApp,
  logSummary,
  markRead,
  readSocial,
  toggleReaction,
  type MainlineSocialUpdate,
  type SocialAppId,
  type SocialState,
} from "./model";
import { worldBookPrompt } from "./worldbook";
import {
  chatEndpoint,
  loadAi,
  requestChatReply,
  requestStoryEvents,
  storyEndpoint,
  type AiConfig,
  type MainlineMessage,
} from "./api";
/**
 * Bridges the per-save social simulator state (Runtime.social) to the original
 * app skins. Every mutation goes through `update`, so it is persisted with the
 * current save and never shared between works.
 */
export type SocialApi = {
  enabled: boolean;
  state: SocialState;
  owner: string;
  time: string;
  installed: string[];
  ai: AiConfig;
  reloadAi: () => void;
  openSettings: () => void;
  post: (app: SocialAppId, body: string) => void;
  publish: (app: SocialAppId, body: string, opts: { kind?: "post" | "story"; media?: string }) => void;
  edit: (id: string, body: string) => void;
  remove: (id: string) => void;
  comment: (app: SocialAppId, target: string, body: string) => void;
  removeComment: (id: string) => void;
  react: (app: SocialAppId, target: string, kind: "liked" | "favorite", label: string) => void;
  /** Resolves true when the message (and AI reply, if configured) was saved. */
  chat: (app: SocialAppId, thread: string, body: string, sticker?: string) => Promise<boolean>;
  createGroup: (app: SocialAppId, name: string, members: string[]) => void;
  syncMainlineMessages: (mainlineId: string, scriptName: string, roundKey: string, characters: { id: string; name: string }[], messages: MainlineMessage[]) => void;
  syncMainlineUpdates: (mainlineId: string, roundKey: string, characters: { id: string; name: string }[], updates: MainlineSocialUpdate[]) => void;
  availablePosts: { id: string; app: string; author: string; body: string }[];
  /** Story characters known to this app (contacts + senders in its records). */
  contacts: (app: SocialAppId) => string[];
  generating: Record<string, boolean>;
  errors: Record<string, string>;
  clearError: (key: string) => void;
  advanceStory: () => Promise<void>;
  markRead: (app: string) => void;
};
const SocialContext = createContext<SocialApi | null>(null);
// NPC platform access follows the requested China-local setting; overseas apps remain installed and browseable by the player.
const npcAllowedApps = new Set<SocialAppId>(["wechat", "qq", "weibo", "douyin", "bilibili"]);
export const useSocial = () => useContext(SocialContext);
export function SocialProvider({
  work,
  runtime,
  update,
  enabled,
  openSettings,
  children,
}: {
  work: Work;
  runtime: () => Runtime;
  update: (next: Runtime) => void;
  enabled: boolean;
  openSettings: () => void;
  children: ReactNode;
}) {
  const [ai, setAi] = useState(loadAi);
  const [generating, setGenerating] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const busy = useRef(new Set<string>());
  const current = runtime();
  const state = readSocial(current.social);
  const time = current.time || work.phone.time;
  const owner = work.phone.owner || "机主";
  const installed = work.apps.filter((a) => a.installed).map((a) => a.id);
  const availablePosts = [
    ...Object.entries(work.data).flatMap(([app, items]) => items
      .filter(i => i.kind === "post" && isSocialApp(app))
      .map(i => ({ id: i.id, app, author: i.sender, body: i.body }))),
    ...state.posts.map(p => ({ id: p.id, app: p.app, author: p.author, body: p.body })),
  ].slice(-80);
  const appName = (id: string) => work.apps.find((a) => a.id === id)?.name ?? id;
  const set = (fn: (s: SocialState) => SocialState, extra?: (r: Runtime) => Runtime) => {
    if (!enabled) return;
    const r = runtime();
    const next = { ...r, social: fn(readSocial(r.social)) };
    update(extra ? extra(next) : next);
  };
  const contactsFor = (app: string) => {
    const names = [
      ...(work.data.contacts ?? []).map((i) => i.title),
      ...(work.data[app] ?? []).flatMap((i) => [i.sender, i.title]),
      ...state.chats.filter((c) => c.app === app && !c.own).map((c) => c.author),
    ];
    return [...new Set(names.map((n) => n.trim()).filter((n) => n && n !== owner && n !== "我" && n.length <= 40))].slice(0, 60);
  };
  /** Persona notes for each character: contact card + their own lines in the app. */
  const personas = (app: string, members: string[]) =>
    Object.fromEntries(
      members.map((m) => {
        const card = (work.data.contacts ?? []).find((i) => i.title === m);
        const lines = (work.data[app] ?? []).filter((i) => i.sender === m).slice(-5).map((i) => i.body);
        const said = [
          ...lines,
          ...readSocial(runtime().social).chats.filter((c) => c.app === app && !c.own && c.author === m).slice(-5).map((c) => c.body),
        ];
        const info = [card?.body, ...Object.values(card?.meta ?? {}), ...lines].filter(Boolean).join("；");
        return [m, { 资料: info.slice(0, 600) || "（无额外资料）", 回复语言: languageHint(said) }];
      }),
    );
  const flag = (key: string, on: boolean) => {
    if (on) busy.current.add(key);
    else busy.current.delete(key);
    setGenerating((g) => ({ ...g, [key]: on }));
  };
  const fail = (key: string, e: unknown) =>
    setErrors((x) => ({
      ...x,
      [key]: e instanceof Error ? e.message : "請求失敗",
    }));
  const advanceStory = async () => {
    const endpoint = storyEndpoint(loadAi());
    if (!enabled || busy.current.has("story")) return;
    if (!endpoint) {
      setErrors((x) => ({ ...x, story: "未配置主線 API：請在 設定 → 模擬器設定 → API 設定 中指派" }));
      return;
    }
    flag("story", true);
    setErrors((x) => ({ ...x, story: "" }));
    try {
      const r = runtime();
      const s = readSocial(r.social);
      const res = await requestStoryEvents(endpoint, {
        title: work.title,
        owner,
        step: r.trace.length,
        trace: r.trace.slice(-12).join("\n"),
        log: logSummary(s),
        apps: work.apps
          .filter((a) => a.installed && npcAllowedApps.has(a.id as SocialAppId))
          .map((a) => ({ id: a.id, name: a.name })),
        ownPosts: s.posts.filter((p) => p.own).map((p) => ({ id: p.id, app: p.app, body: p.body })),
        worldBook: worldBookPrompt(work.id),
      });
      const latest = runtime();
      const applied = applyStoryEvents(
        readSocial(latest.social),
        res.events,
        installed.filter((id) => npcAllowedApps.has(id as SocialAppId)),
        latest.time || work.phone.time,
        appName,
      );
      update({
        ...latest,
        social: applied.state,
        notifications: [...latest.notifications, ...applied.notifications],
      });
      if (!applied.applied && res.events.length + res.rejected > 0)
        setErrors((x) => ({ ...x, story: "主線 API 返回的事件均無效或重複，未寫入任何內容" }));
    } catch (e) {
      fail("story", e);
    } finally {
      flag("story", false);
    }
  };
  const api: SocialApi = {
    enabled,
    state,
    owner,
    time,
    installed,
    ai,
    reloadAi: () => setAi(loadAi()),
    openSettings,
    post: (app, body) => set((s) => addPost(s, app, owner, body, time)),
    publish: (app, body, opts) => set((s) => addMediaPost(s, app, owner, body, time, opts)),
    edit: (id, body) => set((s) => editPost(s, id, body, time)),
    remove: (id) => set((s) => deletePost(s, id, time)),
    comment: (app, target, body) => set((s) => addComment(s, app, target, owner, body, time)),
    removeComment: (id) => set((s) => deleteComment(s, id)),
    react: (app, target, kind, label) =>
      set((s) => toggleReaction(s, app, target, kind, label, time)),
    chat: async (app, thread, body, sticker) => {
      const key = `chat:${app}:${thread}`;
      if (!enabled || busy.current.has(key)) return false;
      setErrors((x) => ({ ...x, [key]: "" }));
      if (!npcAllowedApps.has(app)) {
        // Let the player inspect and use the app locally, but do not give Chinese NPCs accounts there or spend API calls.
        set((s) => addChat(s, app, thread, owner, body, time, { sticker }));
        setErrors((x) => ({ ...x, [key]: "這個海外 App 可以自由瀏覽，但目前主線 NPC 不會在此平台互動；請改用微信、QQ、微博、抖音或哔哩哔哩。" }));
        return true;
      }
      const linkedState = readSocial(runtime().social);
      const mainlineId = linkedState.chats.find(c => c.app === app && c.thread === thread && c.mainlineId)?.mainlineId;
      const endpoint = chatEndpoint(loadAi());
      if (!endpoint) {
        // Without a messaging API the player's own message is still saved
        // locally; nobody answers, and no reply is invented.
        set((s) => addChat(s, app, thread, owner, body, time, { sticker, mainlineId }));
        setErrors((x) => ({ ...x, [key]: "未配置訊息回覆 API，訊息僅儲存在本地，不會有回覆。可在 設定 → 模擬器設定 → API 設定 配置" }));
        return true;
      }
      flag(key, true);
      try {
        const s = readSocial(runtime().social);
        const group = groupOf(s, app, thread);
        const peer = thread.includes("・") ? thread.split("・")[0] : thread.includes("/") ? thread.split("/").pop()! : thread;
        const members = group ? group.members : [peer];
        const history = [
          ...s.chats.filter((c) => c.app === app && c.thread === thread),
          { author: owner, body, own: true },
        ].map((c) => ({ author: c.author, body: c.body, own: c.own }));
        const raw = await requestChatReply(endpoint, {
          app: appName(app),
          thread,
          owner,
          members,
          group: !!group,
          personas: personas(app, members),
          history,
          log: logSummary(s),
          mainlineTranscript: mainlineId ? s.chats.filter(c => c.mainlineId === mainlineId).slice(-40).map(c => `${c.author}：${c.body}`).join("\n") : "",
          worldBook: worldBookPrompt(work.id),
        });
        const replies = acceptReplies(raw, members);
        if (!replies.length) throw Error("API 回覆中沒有有效的角色發言");
        set((s) => {
          const t = runtime().time || work.phone.time;
          let next = addChat(s, app, thread, owner, body, t, { sticker, mainlineId });
          for (const r of replies) next = addChat(next, app, thread, r.author, r.body, t, { own: false, source: "story", mainlineId });
          return next;
        });
        return true;
      } catch (e) {
        fail(key, e);
        return false;
      } finally {
        flag(key, false);
      }
    },
    createGroup: (app, name, members) => set((s) => createGroup(s, app, name, members, time)),
    syncMainlineMessages: (mainlineId, scriptName, roundKey, characters, messages) => {
      if (!enabled || !messages.length) return;
      set((state) => {
        let next = state;
        messages.forEach((m, index) => {
          if (!npcAllowedApps.has(m.app) || !installed.includes(m.app)) return;
          const person = characters.find(c => c.id === m.characterId);
          if (!person?.name.trim()) return;
          const thread = `${person.name}・${scriptName}`.slice(0, 60);
          next = addChat(next, m.app, thread, person.name, m.body, runtime().time || work.phone.time, {
            own: false,
            source: "story",
            mainlineId,
            mainlineKey: `${mainlineId}:${roundKey}:${index}`,
          });
        });
        return next;
      });
    },
    syncMainlineUpdates: (mainlineId, roundKey, characters, updates) => {
      if (!enabled || !updates.length) return;
      set((socialState) => applyMainlineSocialUpdates(socialState, updates, {
        mainlineId,
        roundKey,
        owner,
        time: runtime().time || work.phone.time,
        installed,
        characters,
        npcApps: [...npcAllowedApps],
        basePostIds: Object.entries(work.data).flatMap(([app, items]) => items
          .filter(i => i.kind === "post")
          .map(i => ({ app, id: i.id }))),
      }).state);
    },
    availablePosts,
    contacts: (app) => contactsFor(app),
    generating,
    errors,
    clearError: (key) => setErrors((x) => ({ ...x, [key]: "" })),
    advanceStory,
    markRead: (app) => {
      if (readSocial(runtime().social).unread[app]) set((s) => markRead(s, app));
    },
  };
  return <SocialContext.Provider value={enabled ? api : null}>{children}</SocialContext.Provider>;
}
