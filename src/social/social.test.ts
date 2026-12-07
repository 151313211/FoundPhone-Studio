import { describe, it, expect } from "vitest";
import {
  addChat,
  addComment,
  applyMainlineSocialUpdates,
  addPost,
  applyStoryEvents,
  deletePost,
  editPost,
  emptySocial,
  parseStoryEvents,
  readSocial,
  socialAppIds,
  socialItems,
  toggleReaction,
  SOCIAL_APPS,
} from "./model";
import { chatEndpoint, emptyAi, migrateV1, storyEndpoint } from "./api";
import { sniffImage } from "./stickers";
const T = "09:41";
describe("local social simulator", () => {
  it("covers exactly the 14 supported apps", () => {
    expect(socialAppIds.sort()).toEqual(
      ["bilibili","discord","douyin","facebook","instagram","line","messenger","qq","threads","tiktok","twitter","wechat","weibo","youtube"].sort(),
    );
  });
  it.each(socialAppIds)("%s: post, edit, comment, like, favorite, chat, delete", (app) => {
    let s = addPost(emptySocial(), app, "我", "第一条", T);
    const id = s.posts[0].id;
    s = editPost(s, id, "改过的", T);
    s = addComment(s, app, id, "我", "评论", T);
    s = toggleReaction(s, app, id, "liked", "x", T);
    s = toggleReaction(s, app, id, "favorite", "x", T);
    s = addChat(s, app, "小林", "我", "你好", T);
    expect(s.posts[0]).toMatchObject({ body: "改过的", edited: true, own: true });
    expect(s.comments).toHaveLength(1);
    expect(s.reactions[id]).toEqual({ liked: true, favorite: true });
    expect(s.chats[0]).toMatchObject({ app, thread: "小林", own: true });
    expect(s.log.map((l) => l.action)).toEqual(["post", "edit", "comment", "like", "favorite", "chat"]);
    s = deletePost(s, id, T);
    expect(s.posts).toHaveLength(0);
    expect(s.comments).toHaveLength(0);
    // chats surface as items only in native messaging apps
    expect(socialItems(s, app).length).toBe(SOCIAL_APPS[app].native ? 1 : 0);
  });
  it("routes mainline posts and replies into the installed app, while blocking overseas NPC access", () => {
    const result = applyMainlineSocialUpdates(emptySocial(), [
      { id: "post-1", app: "twitter", type: "post", actor: "player", body: "今天遇見她。" },
      { id: "reply-1", app: "twitter", type: "comment", actor: "npc-1", targetId: "update:post-1", body: "我也在附近。" },
      { id: "reply-2", app: "weibo", type: "comment", actor: "npc-1", targetId: "update:post-1", body: "錯誤平台，不應寫入。" },
    ], {
      mainlineId: "script-a", roundKey: "round-1", owner: "玩家", time: T,
      installed: ["twitter", "weibo"], characters: [{ id: "npc-1", name: "小林" }],
      basePostIds: [], npcApps: ["wechat", "qq", "weibo", "douyin", "bilibili"],
    });
    expect(result.applied).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.state.posts[0]).toMatchObject({ app: "twitter", author: "玩家", own: true });
    expect(result.state.comments).toHaveLength(0);
    expect(socialItems(result.state, "twitter")[0].body).toBe("今天遇見她。");
    const duplicate = applyMainlineSocialUpdates(result.state, [
      { id: "post-1", app: "twitter", type: "post", actor: "player", body: "今天遇見她。" },
    ], {
      mainlineId: "script-a", roundKey: "round-1", owner: "玩家", time: T,
      installed: ["twitter"], characters: [], basePostIds: [], npcApps: [],
    });
    expect(duplicate.applied).toBe(0);
  });
  it("records NPC comments and reaction counts on an allowed installed timeline", () => {
    const result = applyMainlineSocialUpdates(emptySocial(), [
      { id: "p", app: "weibo", type: "post", actor: "player", body: "新的貼文" },
      { id: "c", app: "weibo", type: "comment", actor: "npc-1", targetId: "update:p", body: "看到啦。" },
      { id: "l", app: "weibo", type: "like", actor: "npc-1", targetId: "update:p" },
    ], {
      mainlineId: "story-1", roundKey: "r1", owner: "玩家", time: T,
      installed: ["weibo"], characters: [{ id: "npc-1", name: "小林" }],
      basePostIds: [], npcApps: ["weibo"],
    });
    const post = result.state.posts[0];
    expect(post.mainlineId).toBe("story-1");
    expect(result.state.comments[0]).toMatchObject({ targetId: post.id, author: "小林", mainlineId: "story-1" });
    expect(result.state.reactionCounts[post.id]).toBe(1);
    expect(result.state.reactionMainlineIds[post.id]).toEqual(["story-1"]);
    expect(result.applied).toBe(3);
  });
  it("links narrative NPC messages to a save and prevents duplicate delivery", () => {
    const first = addChat(emptySocial(), "wechat", "小林・劇本A", "小林", "你看到了嗎？", T, { own: false, source: "story", mainlineId: "script-a", mainlineKey: "script-a:round-1:0" });
    const duplicate = addChat(first, "wechat", "小林・劇本A", "小林", "你看到了嗎？", T, { own: false, source: "story", mainlineId: "script-a", mainlineKey: "script-a:round-1:0" });
    expect(first.chats).toHaveLength(1);
    expect(duplicate.chats).toHaveLength(1);
    expect(first.chats[0]).toMatchObject({ mainlineId: "script-a", source: "story", own: false });
  });
  it("cannot edit or delete NPC content and ignores empty input", () => {
    const r = applyStoryEvents(emptySocial(), [{ id: "e1", app: "weibo", type: "post", author: "阿青", body: "hi" }], ["weibo"], T);
    const id = r.state.posts[0].id;
    expect(editPost(r.state, id, "x", T)).toBe(r.state);
    expect(deletePost(r.state, id, T)).toBe(r.state);
    expect(addPost(r.state, "weibo", "我", "   ", T)).toBe(r.state);
  });
});
describe("story events", () => {
  it("validates payloads and drops invalid entries without repairing them", () => {
    const { events, rejected } = parseStoryEvents({
      events: [
        { id: "a1", app: "qq", type: "chat", author: "阿青", body: "在吗", thread: "阿青" },
        { id: "bad id!", app: "qq", type: "chat", author: "x", body: "y" },
        { id: "a2", app: "notanapp", type: "post", author: "x", body: "y" },
        { id: "a3", app: "weibo", type: "post", author: "x", body: "y", script: "<x>" },
      ],
    });
    expect(events).toHaveLength(1);
    expect(rejected).toBe(3);
    expect(() => parseStoryEvents({ nope: 1 })).toThrow();
  });
  it("routes each event only to its own app and dedupes by id", () => {
    const evts = parseStoryEvents([
      { id: "p1", app: "weibo", type: "post", author: "阿青", body: "热搜" },
      { id: "c1", app: "line", type: "chat", author: "Ken", body: "hello", thread: "Ken" },
      { id: "n1", app: "discord", type: "notification", author: "bot", body: "ping" },
      { id: "x1", app: "tiktok", type: "post", author: "a", body: "not installed" },
    ]).events;
    const installed = ["weibo", "line", "discord"];
    const r1 = applyStoryEvents(emptySocial(), evts, installed, T);
    expect(r1.applied).toBe(3);
    expect(r1.skipped).toBe(1);
    expect(r1.state.posts.map((p) => p.app)).toEqual(["weibo"]);
    expect(r1.state.chats.map((c) => c.app)).toEqual(["line"]);
    expect(r1.notifications).toHaveLength(1);
    expect(r1.state.unread).toEqual({ weibo: 1, line: 1, discord: 1 });
    expect(socialItems(r1.state, "wechat")).toHaveLength(0);
    const r2 = applyStoryEvents(r1.state, evts, installed, T);
    expect(r2.applied).toBe(0);
    expect(r2.state.posts).toHaveLength(1);
    expect(r2.state.log.filter((l) => l.action.startsWith("npc"))).toHaveLength(2);
  });
  it("comment events need an existing target in the same app", () => {
    const base = applyStoryEvents(emptySocial(), [{ id: "p", app: "weibo", type: "post", author: "a", body: "b" }], ["weibo", "qq"], T).state;
    const pid = base.posts[0].id;
    const r = applyStoryEvents(base, [
      { id: "c1", app: "weibo", type: "comment", author: "b", body: "ok", target: pid },
      { id: "c2", app: "qq", type: "comment", author: "b", body: "wrong app", target: pid },
    ], ["weibo", "qq"], T);
    expect(r.applied).toBe(1);
    expect(r.state.comments.map((c) => c.app)).toEqual(["weibo"]);
  });
});
describe("isolation, persistence and config", () => {
  it("state round-trips through JSON (IndexedDB save) and is per Runtime", () => {
    const a = addPost(emptySocial(), "qq", "我", "A存档", T);
    const restored = readSocial(JSON.parse(JSON.stringify(a)));
    expect(restored.posts[0].body).toBe("A存档");
    expect(readSocial(undefined).posts).toHaveLength(0);
  });
  it("treats missing endpoints as unconfigured; fallback only when checked", () => {
    const c = emptyAi();
    expect(storyEndpoint(c)).toBeNull();
    expect(chatEndpoint(c)).toBeNull();
    c.profiles.push({ id: "a", name: "A", baseUrl: "https://x.test/v1", apiKey: "", model: "m" });
    c.assignments.story = "a";
    expect(storyEndpoint(c)?.model).toBe("m");
    expect(chatEndpoint(c)).toBeNull();
    c.messageFallbackToStory = true;
    expect(chatEndpoint(c)?.model).toBe("m");
    c.profiles.push({ id: "b", name: "B", baseUrl: "https://y.test/v1", apiKey: "", model: "chat" });
    c.assignments.message = "b";
    expect(chatEndpoint(c)?.model).toBe("chat");
  });
  it("migrates the v1 single config into profiles + assignments", () => {
    const m = migrateV1({ story: { baseUrl: "https://s.test/v1", apiKey: "k", model: "s" }, chat: { baseUrl: "https://c.test/v1", apiKey: "", model: "c" } });
    expect(m.profiles.map((p) => p.model)).toEqual(["s", "c"]);
    expect(storyEndpoint(m)?.model).toBe("s");
    expect(chatEndpoint(m)?.model).toBe("c");
    const shared = migrateV1({ story: { baseUrl: "https://s.test/v1", apiKey: "", model: "s" }, chatUsesStory: true });
    expect(shared.profiles).toHaveLength(1);
    expect(chatEndpoint(shared)?.model).toBe("s");
  });
  it("sniffs real image signatures for stickers", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(sniffImage(new Uint8Array([0x4d, 0x5a, 0, 0]))).toBeNull();
  });
});
describe("instagram stories", () => {
  it("player stories are separate from feed; NPC stories only for instagram and deduped", async () => {
    const { addMediaPost, storiesOf, feedOf } = await import("./model");
    let s = addMediaPost(emptySocial(), "instagram", "我", "快拍", T, { kind: "story", media: "javascript:alert(1)" });
    expect(storiesOf(s, "instagram")).toHaveLength(1);
    expect(storiesOf(s, "instagram")[0].media).toBeUndefined();
    expect(feedOf(s, "instagram")).toHaveLength(0);
    const ev = parseStoryEvents([
      { id: "s1", app: "instagram", type: "story", author: "Mia", body: "hi" },
      { id: "s2", app: "weibo", type: "story", author: "x", body: "no" },
    ]).events;
    s = applyStoryEvents(s, ev, ["instagram", "weibo"], T).state;
    s = applyStoryEvents(s, ev, ["instagram", "weibo"], T).state;
    expect(storiesOf(s, "instagram")).toHaveLength(2);
    expect(storiesOf(s, "weibo")).toHaveLength(0);
  });
});
describe("group chats", () => {
  it("creates groups only for group apps, rejects duplicates, filters reply authors", async () => {
    const { createGroup, groupOf, acceptReplies } = await import("./model");
    let s = createGroup(emptySocial(), "wechat", "小队", ["阿青", "Ken", "阿青", ""], T);
    expect(groupOf(s, "wechat", "小队")?.members).toEqual(["阿青", "Ken"]);
    expect(createGroup(s, "wechat", "小队", ["X"], T)).toBe(s);
    expect(createGroup(s, "weibo", "g", ["X"], T)).toBe(s);
    expect(createGroup(s, "line", "g", [], T)).toBe(s);
    s = createGroup(s, "line", "g", ["Aki"], T);
    expect(s.groups).toHaveLength(2);
    expect(acceptReplies([{ author: "阿青", body: "hi" }, { author: "外人", body: "x" }, { author: "Ken", body: " " }], ["阿青", "Ken"])).toEqual([{ author: "阿青", body: "hi" }]);
    expect(acceptReplies([{ author: "", body: "dm" }], ["Mia"])).toEqual([{ author: "Mia", body: "dm" }]);
  });
});
describe("reply language hint", () => {
  it("follows the character's own lines; defaults to Simplified", async () => {
    const { languageHint } = await import("./model");
    expect(languageHint([])).toBe("简体中文");
    expect(languageHint(["你们这边怎么样？"])).toBe("简体中文");
    expect(languageHint(["你們這邊還好嗎？"])).toBe("繁体中文");
    expect(languageHint(["おはよう！"])).toBe("日语");
    expect(languageHint(["안녕하세요"])).toBe("韩语");
    expect(languageHint(["see you tonight"])).toBe("English");
  });
  it("sticker text uses the description", async () => {
    const { stickerText } = await import("./stickers");
    expect(stickerText({ desc: "開心點頭" })).toBe("[貼圖：開心點頭]");
    expect(stickerText({})).toBe("[貼圖]");
  });
});
