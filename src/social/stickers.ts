import Dexie, { type Table } from "dexie";
/**
 * WeChat custom stickers. Images live in their own IndexedDB database (not
 * localStorage, not the save), resized to a small thumbnail. They are only
 * shown inside the simulator and never uploaded anywhere.
 */
export type Sticker = {
  id: string;
  name: string;
  group: string;
  type: string;
  data: string; // data:image/...;base64 thumbnail
  created: number;
  /** Which app's library: WeChat and LINE keep separate sets in one store. */
  lib?: StickerLib;
  favorite?: boolean;
  /** 描述/含義: what the sticker means; given to character replies. */
  desc?: string;
};
/** How a sent sticker reads in chat history, logs and the reply prompt. */
export const stickerText = (s: Pick<Sticker, "desc">) => (s.desc?.trim() ? `[貼圖：${s.desc.trim().slice(0, 80)}]` : "[貼圖]");
export type StickerLib = "wechat" | "line";
class StickerDb extends Dexie {
  stickers!: Table<Sticker, string>;
  constructor() {
    super("foundphone-stickers");
    this.version(1).stores({ stickers: "id,created,group" });
    this.version(2)
      .stores({ stickers: "id,created,group,lib" })
      .upgrade((tx) =>
        tx.table("stickers").toCollection().modify((s: Sticker) => {
          s.lib ??= "wechat";
        }),
      );
  }
}
let db: StickerDb | null = null;
const getDb = () => (db ??= new StickerDb());
export const STICKER_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const STICKER_MAX_BYTES = 5 * 1024 * 1024;
export const STICKER_MAX_COUNT = 300;
/** Checks the declared type, the size and the real file signature (magic bytes). */
export function sniffImage(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  )
    return "image/webp";
  return null;
}
export async function validateStickerFile(file: File): Promise<string> {
  if (!STICKER_TYPES.includes(file.type)) throw Error(`${file.name}：僅支援 PNG、JPEG、WebP、GIF`);
  if (file.size > STICKER_MAX_BYTES) throw Error(`${file.name}：檔案超過 5MB`);
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const real = sniffImage(head);
  if (!real || real !== file.type) throw Error(`${file.name}：檔案內容不是有效圖片`);
  return real;
}
const readDataUrl = (blob: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => bad(Error("讀取圖片失敗"));
    r.readAsDataURL(blob);
  });
/** Downscale to <=240px. GIFs are kept as-is (small ones) to preserve animation. */
export async function makeThumbnail(file: File, type: string, max = 240): Promise<string> {
  if (type === "image/gif") {
    if (file.size > 1024 * 1024) throw Error(`${file.name}：GIF 表情需小於 1MB`);
    return readDataUrl(file);
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL(type === "image/jpeg" ? "image/jpeg" : "image/webp", 0.85);
}
export const isStickerData = (v: string) =>
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
export async function listStickers(lib: StickerLib = "wechat"): Promise<Sticker[]> {
  const all = await getDb().stickers.orderBy("created").toArray();
  return all.filter((s) => (s.lib ?? "wechat") === lib);
}
export async function addStickers(entries: Omit<Sticker, "id" | "created">[], lib: StickerLib = "wechat") {
  const count = (await listStickers(lib)).length;
  if (count + entries.length > STICKER_MAX_COUNT) throw Error(`最多儲存 ${STICKER_MAX_COUNT} 個表情`);
  const now = Date.now();
  const rows = entries
    .filter((e) => isStickerData(e.data))
    .map((e, i) => ({
      ...e,
      name: e.name.trim().slice(0, 30) || "表情",
      group: e.group.trim().slice(0, 20) || "預設",
      lib,
      favorite: false,
      id: "sticker-" + crypto.randomUUID(),
      created: now + i,
    }));
  await getDb().stickers.bulkAdd(rows);
  return rows;
}
export async function updateSticker(id: string, patch: Partial<Pick<Sticker, "name" | "group" | "favorite" | "desc">>) {
  await getDb().stickers.update(id, {
    ...(patch.desc !== undefined ? { desc: patch.desc.trim().slice(0, 80) } : {}),
    ...(patch.favorite !== undefined ? { favorite: patch.favorite } : {}),
    ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 30) || "表情" } : {}),
    ...(patch.group !== undefined ? { group: patch.group.trim().slice(0, 20) || "預設" } : {}),
  });
}
export async function deleteSticker(id: string) {
  await getDb().stickers.delete(id);
}
export async function getSticker(id: string) {
  return getDb().stickers.get(id);
}
