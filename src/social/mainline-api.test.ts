import { afterEach, describe, expect, it, vi } from "vitest";
import { requestMainlineTurn, type Endpoint } from "./api";
const endpoint: Endpoint = { baseUrl: "https://api.example/v1", apiKey: "test", model: "story-model" };
afterEach(() => vi.unstubAllGlobals());
describe("confirmed mainline API turn", () => {
  it("sends script, action, values and world book only when explicitly called", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("story-model");
      expect(JSON.stringify(body.messages)).toContain("世界書規則");
      expect(JSON.stringify(body.messages)).toContain("選擇前進");
      expect(JSON.stringify(body.messages)).toContain("不要 OOC");
      expect(JSON.stringify(body.messages)).toContain("twitter");
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ narrative: "你推開門，走廊安靜無聲。", choices: ["走進走廊", "先回訊息"], statChanges: { focus: 2 }, affinityChanges: { npcA: 1 }, appUpdates: [{ id: "p1", type: "post", app: "twitter", actor: "player", body: "剛才在咖啡店遇到她。" }] }) } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestMainlineTurn(endpoint, {
      script: { name: "空白劇本" }, action: "選擇前進", previousRounds: [],
      currentStats: { focus: 0 }, currentAffinities: { npcA: 0 }, worldBook: "世界書規則",
      installedApps: ["twitter"], dmInstructions: "不要 OOC", availablePosts: [{ id: "p0", app: "twitter", author: "玩家", body: "既有貼文" }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ narrative: "你推開門，走廊安靜無聲。", choices: ["走進走廊", "先回訊息"], statChanges: { focus: 2 }, affinityChanges: { npcA: 1 }, messages: [], appUpdates: [{ id: "p1", type: "post", app: "twitter", actor: "player", body: "剛才在咖啡店遇到她。" }] });
  });
  it("rejects malformed AI output instead of treating it as a successful turn", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "不是 JSON" } }] }), { status: 200 })));
    await expect(requestMainlineTurn(endpoint, { script: {}, action: "繼續", previousRounds: [], currentStats: {}, currentAffinities: {} })).rejects.toThrow("不是有效 JSON");
  });
});
