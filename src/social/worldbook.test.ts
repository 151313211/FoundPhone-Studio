import { beforeEach, describe, expect, it } from "vitest";
import { importWorldBook, readWorldBook, saveWorldBook, worldBookPrompt } from "./worldbook";

describe("per-work world book", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    });
  });

  it("imports JSON templates as context without interpreting or executing fields", async () => {
    const book = await importWorldBook(new File([JSON.stringify({ name: "測試模板", systemPrompt: "角色需遵守設定" })], "template.json", { type: "application/json" }));
    expect(book.fileName).toBe("template.json");
    expect(book.content).toContain('"systemPrompt": "角色需遵守設定"');
  });

  it("imports plain text and persists books separately for each work", async () => {
    const book = await importWorldBook(new File(["不可覆蓋玩家已設定的人物"], "rules.txt", { type: "text/plain" }));
    saveWorldBook("work-a", book);
    expect(readWorldBook("work-a").content).toBe("不可覆蓋玩家已設定的人物");
    expect(readWorldBook("work-b").content).toBe("");
    expect(worldBookPrompt("work-a")).toContain("【玩家匯入的世界書／最高優先約束】");
  });

  it("rejects malformed JSON and unsupported file types", async () => {
    await expect(importWorldBook(new File(["{"], "broken.json"))).rejects.toThrow("JSON 格式無效");
    await expect(importWorldBook(new File(["text"], "rules.md"))).rejects.toThrow("JSON 或 TXT");
  });
});
