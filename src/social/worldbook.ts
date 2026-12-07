export type WorldBook = { fileName: string; content: string };

const prefix = "foundphone-worldbook-v1:";
const MAX_CONTENT = 80_000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function worldBookKey(workId: string) {
  return prefix + workId;
}

export function readWorldBook(workId: string): WorldBook {
  try {
    const raw = localStorage.getItem(worldBookKey(workId));
    if (!raw) return { fileName: "", content: "" };
    const value = JSON.parse(raw) as Partial<WorldBook>;
    if (typeof value.content === "string") {
      return {
        fileName: typeof value.fileName === "string" ? value.fileName.slice(0, 200) : "",
        content: value.content.slice(0, MAX_CONTENT),
      };
    }
  } catch {
    // Invalid or unavailable local settings are treated as an empty book.
  }
  return { fileName: "", content: "" };
}

export function saveWorldBook(workId: string, book: WorldBook) {
  const content = book.content.trim();
  if (content.length > MAX_CONTENT) throw Error("世界書內容太長，請控制在 80,000 字元內");
  localStorage.setItem(worldBookKey(workId), JSON.stringify({
    fileName: book.fileName.slice(0, 200),
    content,
  }));
}

/** Read text locally; importing never triggers an AI or network request. */
export async function importWorldBook(file: File): Promise<WorldBook> {
  if (file.size > MAX_FILE_BYTES) throw Error("檔案需小於 2 MB");
  const ext = file.name.toLowerCase().split(".").at(-1);
  if (ext !== "json" && ext !== "txt") throw Error("請選擇 JSON 或 TXT 檔案");
  const source = await file.text();
  let content = source;
  if (ext === "json") {
    try {
      const parsed: unknown = JSON.parse(source);
      content = typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2);
    } catch {
      throw Error("JSON 格式無效，請先修正檔案再匯入");
    }
  }
  if (!content.trim()) throw Error("檔案內容是空的");
  if (content.length > MAX_CONTENT) throw Error("匯入內容超過 80,000 字元，請先精簡檔案");
  return { fileName: file.name, content };
}

/** Bounded, explicitly labeled context to append to an AI request. */
export function worldBookPrompt(workId: string) {
  const { content } = readWorldBook(workId);
  return content.trim()
    ? `\n\n【玩家匯入的世界書／最高優先約束】\n${content.slice(0, 24_000)}\n\n請遵守世界書內容；若其與玩家當前明確設定衝突，以玩家當前設定為準。`
    : "";
}
