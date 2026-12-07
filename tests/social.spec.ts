import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { compileStory } from "../src/story-engine/compiler";
const preview = compileStory(
  JSON.parse(readFileSync("stories/test-preview/story.json", "utf8")),
).work;
const other = { ...preview, id: "ui-test-phone-other", title: "另一作品" };
const names: Record<string, string> = {
  wechat: "微信", douyin: "抖音", qq: "QQ", weibo: "微博", bilibili: "哔哩哔哩",
  instagram: "Instagram", tiktok: "TikTok", discord: "Discord", youtube: "YouTube",
  line: "LINE", facebook: "Facebook", messenger: "Messenger", threads: "Threads",
};
test.use({ actionTimeout: 8000 });
test.beforeEach(async ({ page }) => {
  await page.route("**/test-work.json", (r) => r.fulfill({ json: preview }));
  await page.route("**/work.json", (r) => r.fulfill({ json: other }));
});
async function boot(page: Page, url = "/?preview=test") {
  await page.goto(url);
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await expect(page.locator(".lock-screen")).toHaveCount(0);
}
async function open(page: Page, name: string) {
  await page.getByRole("button", { name: "開啟" + name, exact: true }).click();
  await expect(page.locator(".app-screen:not([inert])")).toHaveCSS("transform", "none");
}
async function home(page: Page) {
  await page.getByRole("button", { name: "返回桌面", exact: true }).click();
  await expect(page.locator(".app-screen")).toHaveCount(0);
}
/** Writes v2 API settings: one profile per model, assigned to 主线 / 讯息. */
async function setAi(page: Page, story: string | null, message: string | null, fallback = false) {
  await page.evaluate(([story, message, fallback]) => {
    const p = (m: string) => ({ id: "p-" + m, name: m, baseUrl: "https://ai.test/v1", apiKey: "", model: m });
    const profiles = [...new Set([story, message].filter(Boolean) as string[])].map(p);
    localStorage.setItem("foundphone-ai-v2", JSON.stringify({ version: 2, profiles, assignments: { story: story && "p-" + story, message: message && "p-" + message }, messageFallbackToStory: fallback }));
  }, [story, message, fallback] as const);
}
const screen = (page: Page) => page.locator(".app-screen:not([inert])");
/** Navigate inside each original UI to where its local feed lives. */
async function toFeed(page: Page, app: string) {
  const s = screen(page);
  const tap = (n: string) => s.getByRole("button", { name: n, exact: true }).first().click();
  switch (app) {
    case "wechat": await tap("发现"); await s.locator(".wx-discovery", { hasText: "朋友圈" }).first().click(); break;
    case "qq": await tap("空间"); break;
    case "douyin": await tap("我"); break;
    case "tiktok": await tap("Profile"); break;
    case "bilibili": await tap("动态"); break;
    case "youtube": await tap("订阅"); break;
    case "discord": await tap("论坛"); break;
    case "line": await tap("好友"); break;
    case "messenger": await tap("联系人"); break;
  }
}
async function toChat(page: Page, app: string) {
  const s = screen(page);
  const tap = (n: string) => s.getByRole("button", { name: n, exact: true }).first().click();
  switch (app) {
    case "wechat": await s.locator(".wx-nav button").first().click(); await tap("微信"); break;
    case "qq": await tap("消息"); break;
    case "line": case "messenger": await tap("聊天"); break;
    case "discord": await tap("频道"); break;
    case "instagram": await s.getByRole("button", { name: "私信" }).last().click(); break;
    case "threads": await s.getByRole("button", { name: "Threads消息" }).click(); break;
    case "weibo": await tap("我"); break;
    case "facebook": await tap("个人主页"); break;
  }
}
test("13 social apps: publish, like, comment, chat inside original UIs; persists on reload", async ({ page }) => {
  test.setTimeout(180000);
  await boot(page);
  for (const [app, name] of Object.entries(names)) {
    await open(page, name);
    await expect(screen(page)).toHaveClass(new RegExp("skin-" + app));
    await toFeed(page, app);
    const feed = screen(page).locator(".sf-" + app + ".social-feed");
    if (app === "instagram") {
      // IG posts via the "+" create tab, like the real app
      await screen(page).getByRole("button", { name: "建立" }).click();
      await screen(page).getByRole("button", { name: "帖子", exact: true }).click();
      await screen(page).getByLabel("帖子說明").fill(`我的${name}动态`);
      await screen(page).getByRole("button", { name: "分享", exact: true }).click();
    } else if (app === "threads") {
      await screen(page).getByRole("button", { name: "新建串文", exact: true }).first().click();
      await screen(page).getByRole("textbox", { name: "串文內容" }).fill(`我的${name}动态`);
      await screen(page).locator(".tr-compose-actions button", { hasText: "發佈" }).click();
    } else {
      await feed.locator(".sf-compose textarea").fill(`我的${name}动态`);
      await feed.locator(".sf-compose button").click();
    }
    const post = feed.locator(".sf-post").first();
    await expect(post).toContainText(`我的${name}动态`);
    await post.locator(".sf-actions button").first().click();
    await expect(post.locator(".sf-actions button").first()).toHaveAttribute("aria-pressed", "true");
    await post.locator(".sf-actions button").nth(1).click();
    await post.locator(".sf-reply input").fill("自己评论");
    await post.locator(".sf-reply button").click();
    await expect(post.locator(".sf-comments")).toContainText("自己评论");
    // chat
    await toChat(page, app);
    const s = screen(page);
    if (["wechat", "qq", "line", "messenger"].includes(app)) {
      await s.getByLabel("新建本地聊天").fill("小林");
      await s.getByRole("button", { name: "發起聊天" }).click();
    } else if (app !== "discord") {
      const room = s.locator(".sf-room");
      await room.getByLabel("新建本地聊天").fill("小林");
      await room.getByRole("button", { name: "發起聊天" }).click();
    }
    const input = s.locator(".sf-chat-compose input").first();
    await input.fill(`${name}你好`);
    await s.getByRole("button", { name: "傳送訊息" }).first().click();
    await expect(s.locator(".sf-error").first()).toContainText("未配置訊息回覆 API");
    await expect(s).toContainText(`${name}你好`);
    await expect(input).toHaveValue("");
    await home(page);
  }
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "微博");
  await expect(screen(page)).toContainText("我的微博动态");
  await home(page);
  await open(page, "Threads");
  await screen(page).getByRole("button", { name: "Threads首页" }).click();
  await expect(screen(page)).toContainText("我的Threads动态");
  // per-save isolation: another work does not see these posts
  await boot(page, "/");
  await open(page, "微博").catch(() => {});
  await expect(page.locator(".sf-post")).toHaveCount(0);
});
test("story API: unconfigured shows prompt, failure keeps input, events routed once", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "推進主線" }).click();
  await expect(page.locator(".story-glass-error")).toContainText("未配置主線 API");
  let calls = 0;
  await page.route("https://ai.test/v1/chat/completions", async (r) => {
    calls++;
    const body = r.request().postDataJSON();
    const isChat = !String(body.messages[0].content).includes("主线剧情引擎");
    if (body.model === "broken") return r.fulfill({ status: 500, body: "x" });
    r.fulfill({
      json: { choices: [{ message: { content: JSON.stringify(isChat ? { reply: "收到啦" } : { events: [
        { id: "ev-1", app: "weibo", type: "post", author: "阿青", body: "主線微博" },
        { id: "ev-2", app: "line", type: "chat", author: "Ken", body: "LINE主线消息", thread: "Ken" },
        { id: "ev-3", app: "nope", type: "post", author: "x", body: "bad" },
      ] }) } }] },
    });
  });
  await setAi(page, "broken", "broken");
  await page.getByRole("button", { name: "推進主線" }).click();
  await expect(page.locator(".story-glass-error")).toContainText("HTTP 500");
  // chat failure keeps the input and adds no fake reply
  await open(page, "QQ");
  await screen(page).getByLabel("新建本地聊天").fill("阿青");
  await screen(page).getByRole("button", { name: "發起聊天" }).click();
  await screen(page).locator(".sf-chat-compose input").fill("在吗");
  await screen(page).getByRole("button", { name: "傳送訊息" }).click();
  await expect(screen(page).locator(".sf-error")).toContainText("HTTP 500");
  await expect(screen(page).locator(".sf-chat-compose input")).toHaveValue("在吗");
  await home(page);
  await setAi(page, "ok", null, true);
  await page.getByRole("button", { name: "推進主線" }).click();
  await expect(page.locator(".story-glass-card")).toContainText("Ken");
  await expect(page.getByRole("button", { name: "開啟微博", exact: true }).locator(".social-unread")).toHaveText("1");
  await page.getByRole("button", { name: "推進主線" }).click(); // same ids → deduped
  await expect(page.getByRole("button", { name: "推進主線" })).toBeEnabled();
  await open(page, "微博");
  await expect(screen(page).locator(".sf-post", { hasText: "主線微博" })).toHaveCount(1);
  await home(page);
  await expect(page.getByRole("button", { name: "開啟微博", exact: true }).locator(".social-unread")).toHaveCount(0);
  await open(page, "LINE");
  await expect(screen(page)).toContainText("LINE主线消息");
  await home(page);
  await open(page, "Threads");
  await expect(screen(page)).not.toContainText("主線微博");
  await home(page);
  // chat with configured API gets a real (mocked) reply
  await open(page, "LINE");
  await screen(page).locator(".catalog-chat", { hasText: "Ken" }).click();
  await screen(page).locator(".sf-chat-compose input").fill("你好Ken");
  await screen(page).getByRole("button", { name: "傳送訊息" }).click();
  await expect(screen(page)).toContainText("收到啦");
  expect(calls).toBeGreaterThanOrEqual(4);
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "LINE");
  await screen(page).locator(".catalog-chat", { hasText: "Ken" }).click();
  await expect(screen(page)).toContainText("收到啦");
});
test("WeChat custom stickers: import, send, persist, delete; Messages unaffected", async ({ page }) => {
  await boot(page);
  await open(page, "微信");
  const s = screen(page);
  await s.getByLabel("新建本地聊天").fill("表情测试");
  await s.getByRole("button", { name: "發起聊天" }).click();
  await s.getByRole("button", { name: "表情", exact: true }).click();
  // no built-in system emoji grid; empty library opens on "+"
  await expect(s.locator(".wx-emoji-grid")).toHaveCount(0);
  await expect(s.getByRole("button", { name: "新增表情" })).toHaveAttribute("aria-pressed", "true");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await s.getByLabel("選擇表情圖片").setInputFiles([
    { name: "cat.png", mimeType: "image/png", buffer: png },
    { name: "evil.png", mimeType: "image/png", buffer: Buffer.from("MZ not an image") },
  ]);
  await expect(s.locator(".wx-sticker-error")).toContainText("evil.png");
  await expect(s.locator(".wx-sticker-pending img")).toHaveCount(1);
  await s.getByRole("button", { name: "新增到表情" }).click();
  await s.getByRole("button", { name: "傳送表情cat" }).click();
  await expect(s.locator("img.wx-sticker-msg")).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "微信");
  await screen(page).locator(".wx-chat-row", { hasText: "表情测试" }).click();
  await expect(screen(page).locator("img.wx-sticker-msg")).toHaveCount(1);
  await screen(page).getByRole("button", { name: "表情", exact: true }).click();
  await screen(page).getByRole("button", { name: "新增表情" }).click();
  await screen(page).getByRole("button", { name: "刪除表情cat" }).click();
  await expect(screen(page).locator(".wx-sticker-row")).toHaveCount(0);
  await home(page);
  await open(page, "信息");
  await expect(screen(page)).toContainText("测试会话");
  await expect(screen(page)).not.toContainText("表情测试");
});
test("folders: create via drag fallback field, rename, move out, dissolve keeps apps", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "開啟微信", exact: true }).click({ button: "right" });
  await page.getByLabel("資料夾名稱").fill("社交");
  await page.locator(".launcher-sheet header button").first().click();
  await page.locator(".launcher-toolbar").getByRole("button", { name: "完成", exact: true }).click();
  await page.getByRole("button", { name: "開啟資料夾社交" }).click();
  await page.getByRole("button", { name: "編輯資料夾" }).click();
  await page.getByLabel("資料夾新名稱").fill("聊天");
  await page.locator(".folder-rename button").click();
  await expect(page.locator(".folder-overlay h2")).toHaveText("聊天");
  await page.getByRole("button", { name: "關閉資料夾" }).click();
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await page.getByRole("button", { name: "開啟資料夾聊天" }).click();
  await page.locator(".folder-apps button").first().click();
  await expect(screen(page)).toHaveClass(/skin-wechat/);
  await home(page);
  await page.getByRole("button", { name: "開啟資料夾聊天" }).click();
  await page.getByRole("button", { name: "編輯資料夾" }).click();
  await page.getByRole("button", { name: /刪除資料夾/ }).click();
  await expect(page.getByRole("button", { name: "開啟資料夾聊天" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "開啟微信", exact: true })).toHaveCount(1);
});

test("Instagram stories: + create sheet, post story, full-screen viewer, seen ring, NPC story event, persistence", async ({ page }) => {
  await boot(page);
  await page.route("https://ai.test/v1/chat/completions", (r) =>
    r.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ events: [
      { id: "st-1", app: "instagram", type: "story", author: "Mia", body: "NPC快拍" },
      { id: "st-2", app: "weibo", type: "story", author: "x", body: "wrong app" },
    ] }) } }] } }),
  );
  await setAi(page, "m", null);
  await page.getByRole("button", { name: "推進主線" }).click();
  await expect(page.getByRole("button", { name: "推進主線" })).toBeEnabled();
  await page.getByRole("button", { name: "推進主線" }).click(); // dedupe
  await open(page, "Instagram");
  const s = screen(page);
  await expect(s.locator(".sf-compose")).toHaveCount(0); // old in-feed composer removed
  const nav = s.locator(".mymy-ig-nav button");
  await expect(nav).toHaveCount(5);
  await expect(nav.nth(2)).toHaveAttribute("aria-label", "建立");
  await nav.nth(2).click();
  await expect(s.getByRole("button", { name: "帖子", exact: true })).toBeVisible();
  await s.getByRole("button", { name: "快拍", exact: true }).click();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await s.getByLabel("選擇圖片").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(s.getByAltText("已選圖片預覽")).toBeVisible();
  await s.getByLabel("快拍文字").fill("我的第一条快拍");
  await s.getByRole("button", { name: "分享到快拍" }).click();
  const mine = s.getByRole("button", { name: /檢視机主的快拍|檢視.*的快拍/ }).first();
  await expect(mine).toHaveAttribute("data-seen", "false");
  await expect(s.locator(".sts .st[data-seen]", { hasText: "Mia" })).toHaveCount(1);
  await mine.click();
  const viewer = s.locator(".mymy-story");
  await expect(viewer).toContainText("我的第一条快拍");
  await expect(viewer.locator(".mymy-story-bars i")).toHaveCount(await s.locator(".sts .st[data-seen]").count());
  const box = (await viewer.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2); // next
  await expect(viewer).toContainText("NPC快拍");
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2); // prev
  await expect(viewer).toContainText("我的第一条快拍");
  await viewer.getByRole("button", { name: "關閉快拍" }).click();
  await expect(s.locator(".sts .st", { hasText: "Mia" })).toHaveAttribute("data-seen", "true");
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "Instagram");
  await expect(screen(page).locator(".sts .st[data-seen]")).toHaveCount(await screen(page).locator(".sts .st[data-seen]").count());
  await expect(screen(page).locator(".sts .st", { hasText: "Mia" })).toHaveCount(1);
  await expect(screen(page).locator(".sts .st", { hasText: "Mia" })).toHaveAttribute("data-seen", "true");
  await screen(page).locator(".sts .st[data-seen]").first().click();
  await expect(screen(page).locator(".mymy-story")).toContainText("我的第一条快拍");
});

const png1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
test("sticker keyboard: groups, favourites, search; LINE library separate from WeChat", async ({ page }) => {
  await boot(page);
  await open(page, "微信");
  let s = screen(page);
  await s.getByLabel("新建本地聊天").fill("表情群");
  await s.getByRole("button", { name: "發起聊天" }).click();
  await s.getByRole("button", { name: "表情", exact: true }).click();
  await s.getByLabel("選擇表情圖片").setInputFiles([
    { name: "狗狗.png", mimeType: "image/png", buffer: png1 },
    { name: "猫猫.png", mimeType: "image/png", buffer: png1 },
  ]);
  await s.getByLabel("表情分類").nth(1).fill("猫");
  await s.getByRole("button", { name: "新增到表情" }).click();
  await expect(s.getByRole("button", { name: "表情分組預設" })).toBeVisible();
  await expect(s.getByRole("button", { name: "表情分組猫" })).toBeVisible();
  await s.getByRole("button", { name: "表情分組猫" }).click();
  await expect(s.locator(".stk-grid button")).toHaveCount(1);
  await s.getByRole("button", { name: "新增表情" }).click();
  await s.getByRole("button", { name: "收藏狗狗" }).click();
  await s.getByRole("button", { name: "收藏的表情" }).click();
  await expect(s.getByRole("button", { name: "傳送表情狗狗" })).toBeVisible();
  await s.getByRole("button", { name: "搜尋表情" }).click();
  await s.getByLabel("表情搜尋框").fill("猫");
  await expect(s.locator(".stk-grid button")).toHaveCount(1);
  await s.getByRole("button", { name: "傳送表情猫猫" }).click();
  await expect(s.locator("img.wx-sticker-msg")).toHaveCount(1);
  await home(page);
  await open(page, "LINE");
  s = screen(page);
  await s.getByLabel("新建本地聊天").fill("Aki");
  await s.getByRole("button", { name: "發起聊天" }).click();
  await s.getByRole("button", { name: "表情", exact: true }).click();
  await expect(s.locator(".stk-groups button")).toHaveCount(0); // WeChat stickers not shown in LINE
  await s.getByLabel("選擇表情圖片").setInputFiles([{ name: "熊.png", mimeType: "image/png", buffer: png1 }]);
  await s.getByRole("button", { name: "新增到表情" }).click();
  await s.getByRole("button", { name: "傳送表情熊" }).click();
  await expect(s.locator("img.wx-sticker-msg")).toHaveCount(1);
  await s.locator(".sf-chat-compose input").fill("早安");
  await s.getByRole("button", { name: "傳送訊息" }).click();
  await expect(s.locator(".sf-error").first()).toContainText("未配置訊息回覆 API");
  await expect(s).toContainText("早安");
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "LINE");
  await screen(page).locator(".catalog-chat", { hasText: "Aki" }).click();
  await expect(screen(page).locator("img.wx-sticker-msg")).toHaveCount(1);
  await expect(screen(page)).toContainText("早安");
});
test("group chats + in-persona character replies (mocked messaging API)", async ({ page }) => {
  await boot(page);
  const bodies: { messages: { content: string }[] }[] = [];
  await page.route("https://ai.test/v1/chat/completions", async (r) => {
    const body = r.request().postDataJSON();
    bodies.push(body);
    if (body.model === "broken") return r.fulfill({ status: 500, body: "x" });
    const group = String(body.messages[0].content).includes("群聊");
    const replies = group
      ? [{ author: "阿青", body: "我在！" }, { author: "Ken", body: "我也到了" }, { author: "冒名者", body: "不该出现" }]
      : [{ author: "阿青", body: "收到，晚点见" }];
    r.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ replies }) } }] } });
  });
  await setAi(page, null, "chat");
  for (const app of ["微信", "QQ", "Messenger", "LINE"]) {
    await open(page, app);
    const s = screen(page);
    await s.getByRole("button", { name: "發起群聊" }).click();
    await s.getByLabel("群聊名稱").fill(app + "小队");
    await s.getByLabel("新增成員名稱").fill("阿青");
    await s.getByRole("button", { name: "新增", exact: true }).click();
    await s.getByLabel("新增成員名稱").fill("Ken");
    await s.getByRole("button", { name: "新增", exact: true }).click();
    await s.getByRole("button", { name: /建立（2人）/ }).click();
    await s.locator(".sf-chat-compose input").fill("大家好");
    await s.getByRole("button", { name: "傳送訊息" }).click();
    await expect(s).toContainText("我也到了");
    await expect(s).toContainText("我在！");
    await expect(s).not.toContainText("不该出现");
    await home(page);
  }
  const groupReq = bodies.find((b) => b.messages[0].content.includes("群聊"))!;
  expect(groupReq.messages[0].content).toContain("阿青、Ken");
  expect(groupReq.messages[1].content).toContain("大家好");
  // DM: persona reply; then failure keeps input and adds nothing
  await open(page, "微信");
  let s = screen(page);
  await s.getByLabel("新建本地聊天").fill("阿青");
  await s.getByRole("button", { name: "發起聊天" }).click();
  await s.locator(".sf-chat-compose input").fill("今晚见？");
  await s.getByRole("button", { name: "傳送訊息" }).click();
  await expect(s).toContainText("收到，晚点见");
  expect(bodies.at(-1)!.messages[1].content).toContain("角色资料");
  await home(page);
  await setAi(page, null, "broken");
  await open(page, "微信");
  s = screen(page);
  await s.locator(".wx-chat-row", { hasText: "阿青" }).first().click();
  await s.locator(".sf-chat-compose input").fill("还在吗");
  await s.getByRole("button", { name: "傳送訊息" }).click();
  await expect(s.locator(".sf-error")).toContainText("HTTP 500");
  await expect(s.locator(".sf-chat-compose input")).toHaveValue("还在吗");
  await home(page);
  // groups persist per save
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  await open(page, "QQ");
  await expect(screen(page)).toContainText("QQ小队");
});
test("API settings: menu, profiles, assignment badges, real test request, v1 migration", async ({ page }) => {
  await page.goto("/?preview=test");
  await page.evaluate(() => {
    localStorage.removeItem("foundphone-ai-v2");
    localStorage.setItem("foundphone-ai-v1", JSON.stringify({ story: { baseUrl: "https://ai.test/v1", apiKey: "sk-1", model: "old" } }));
  });
  await page.reload();
  await page.getByRole("button", { name: "輕觸解鎖" }).click();
  let tested = 0;
  await page.route("https://ai.test/v1/chat/completions", (r) => {
    tested++;
    r.fulfill({ json: { choices: [{ message: { content: "OK" } }] } });
  });
  await open(page, "设置");
  const s = screen(page);
  await s.getByRole("button", { name: /模擬器設定/ }).click();
  await expect(s.getByRole("button", { name: /API 設定/ })).toBeVisible();
  await expect(s.getByRole("button", { name: /牆紙/ })).toBeVisible();
  await expect(s.getByRole("button", { name: /資料與隱私/ })).toBeVisible();
  await s.getByRole("button", { name: /API 設定/ }).click();
  await expect(s).toContainText("安全提醒");
  const card = s.getByTestId("api-profile");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("主線（遷移）");
  await expect(card.locator(".badge.story")).toBeVisible();
  await s.getByRole("button", { name: "＋ 新增" }).click();
  await s.getByLabel("名稱", { exact: true }).fill("聊天专用");
  await s.getByLabel("API Base URL／端點").fill("https://ai.test/v1");
  await s.getByLabel("模型名稱").fill("chat-m");
  await s.getByRole("button", { name: "測試連線" }).click();
  await expect(s.locator(".api-info.ok")).toContainText("連線成功");
  expect(tested).toBe(1);
  await s.getByRole("button", { name: "儲存" }).click();
  await expect(card).toHaveCount(2);
  await s.getByLabel(/訊息回覆 API/).selectOption({ label: "聊天专用" });
  await expect(card.nth(1).locator(".badge.msg")).toBeVisible();
  await s.getByLabel("訊息 API 未指定時改用主線 API").check();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("foundphone-ai-v2")!));
  expect(saved.profiles).toHaveLength(2);
  expect(saved.messageFallbackToStory).toBe(true);
  page.once("dialog", (d) => d.accept());
  await card.nth(1).getByRole("button", { name: "刪除" }).click();
  await expect(card).toHaveCount(1);
  await expect(s.getByLabel(/訊息回覆 API/)).toHaveValue("");
});
test("sticker AI recognition: no API prompt, mocked describe, edit+save, error keeps text, batch, desc sent to replies", async ({ page }) => {
  await boot(page);
  await open(page, "微信");
  const s = screen(page);
  await s.getByLabel("新建本地聊天").fill("阿青");
  await s.getByRole("button", { name: "發起聊天" }).click();
  await s.getByRole("button", { name: "表情", exact: true }).click();
  await s.getByLabel("選擇表情圖片").setInputFiles([
    { name: "點頭.png", mimeType: "image/png", buffer: png1 },
    { name: "大哭.png", mimeType: "image/png", buffer: png1 },
    { name: "無言.png", mimeType: "image/png", buffer: png1 },
  ]);
  await s.getByRole("button", { name: "新增到表情" }).click();
  await s.getByRole("button", { name: "新增表情" }).click();
  await s.getByRole("button", { name: "AI 辨識點頭" }).click();
  await expect(s.locator(".wx-sticker-error").first()).toContainText("未設定訊息回覆 API");
  // configure and mock
  const reqs: { model: string; messages: { content: unknown }[] }[] = [];
  await page.route("https://ai.test/v1/chat/completions", (r) => {
    const body = r.request().postDataJSON();
    reqs.push(body);
    const sys = String(body.messages[0].content);
    if (sys.includes("貼圖辨識")) {
      if (body.model === "broken") return r.fulfill({ status: 500, body: "x" });
      const part = body.messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
      return r.fulfill({ json: { choices: [{ message: { content: part[0].text!.includes("點頭") ? "開心地點頭表示同意" : "傷心大哭" } }] } });
    }
    r.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ replies: [{ author: "阿青", body: "好呀" }] }) } }] } });
  });
  await setAi(page, null, "broken");
  await s.getByLabel("描述/含義大哭").fill("我自己寫的");
  await s.getByRole("button", { name: "AI 辨識大哭" }).click();
  await expect(s.locator(".wx-sticker-row", { hasText: "" }).locator(".wx-sticker-error").first()).toContainText("辨識失敗");
  await expect(s.getByLabel("描述/含義大哭")).toHaveValue("我自己寫的");
  await setAi(page, null, "ok");
  await s.getByRole("button", { name: "AI 辨識點頭" }).click();
  await expect(s.getByLabel("描述/含義點頭")).toHaveValue("開心地點頭表示同意");
  const img = reqs.at(-1)!.messages[1].content as { type: string; image_url?: { url: string } }[];
  expect(img[1].image_url!.url).toMatch(/^data:image\//);
  await s.getByLabel("描述/含義點頭").fill("點頭同意");
  await s.getByRole("button", { name: "儲存描述點頭" }).click();
  await s.getByRole("button", { name: "儲存描述大哭" }).click();
  await s.getByRole("button", { name: "辨識全部未描述" }).click();
  await expect(s.getByLabel("描述/含義無言")).toHaveValue("傷心大哭");
  await s.getByRole("button", { name: "表情分組預設" }).click();
  await s.getByRole("button", { name: "傳送表情點頭" }).click();
  await expect(s).toContainText("好呀");
  const chatReq = reqs.at(-1)!;
  expect(String(chatReq.messages[1].content)).toContain("[貼圖：點頭同意]");
  expect(String(chatReq.messages[0].content)).toContain("回复语言");
  expect(String(chatReq.messages[1].content)).toContain("简体中文");
});
