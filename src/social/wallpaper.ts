import Dexie, { type Table } from "dexie";
import { useEffect, useState } from "react";
/**
 * Player-chosen home wallpaper (appearance, kept apart from story saves).
 * Choice is in localStorage per work; a custom image lives in IndexedDB.
 * Presets are the soft gradients of the visual reference (CSS, no images).
 */
export const WALLPAPER_PRESETS = [
  { id: "pearl", name: "珍珠霧光" },
  { id: "peach", name: "蜜桃粉霧" },
  { id: "sky", name: "晴空淡藍" },
  { id: "dusk", name: "暮色紫" },
] as const;
export type WallpaperChoice = { kind: "work" | "preset" | "custom"; preset: string };
export const DEFAULT_WALLPAPER: WallpaperChoice = { kind: "preset", preset: "pearl" };
const key = (workId: string) => "foundphone-wallpaper-v1:" + workId;
const EVENT = "foundphone-wallpaper";
export function readWallpaper(workId: string): WallpaperChoice {
  try {
    const v = JSON.parse(localStorage.getItem(key(workId)) || "null");
    if (v && ["work", "preset", "custom"].includes(v.kind)) {
      const preset = WALLPAPER_PRESETS.some((p) => p.id === v.preset) ? v.preset : "pearl";
      return { kind: v.kind, preset };
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_WALLPAPER;
}
export function writeWallpaper(workId: string, c: WallpaperChoice) {
  localStorage.setItem(key(workId), JSON.stringify(c));
  window.dispatchEvent(new Event(EVENT));
}
class AppearanceDb extends Dexie {
  images!: Table<{ id: string; blob: Blob }, string>;
  constructor() {
    super("foundphone-appearance");
    this.version(1).stores({ images: "id" });
  }
}
let db: AppearanceDb | null = null;
const getDb = () => (db ??= new AppearanceDb());
export const WALLPAPER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export async function saveCustomWallpaper(workId: string, file: File) {
  if (!WALLPAPER_TYPES.includes(file.type)) throw Error("僅支援 PNG、JPEG、WebP 圖片");
  if (file.size > 12 * 1024 * 1024) throw Error("圖片需小於 12MB");
  await getDb().images.put({ id: "wallpaper:" + workId, blob: file });
  writeWallpaper(workId, { kind: "custom", preset: readWallpaper(workId).preset });
}
export function useWallpaper(workId: string, fallback: string) {
  const [choice, setChoice] = useState(() => readWallpaper(workId));
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setChoice(readWallpaper(workId));
    window.addEventListener(EVENT, sync);
    sync();
    return () => window.removeEventListener(EVENT, sync);
  }, [workId]);
  useEffect(() => {
    if (choice.kind !== "custom") return;
    let live = true,
      made = "";
    void getDb()
      .images.get("wallpaper:" + workId)
      .then((r) => {
        if (!live || !r) return;
        made = URL.createObjectURL(r.blob);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [choice, workId]);
  const className =
    choice.kind === "work"
      ? "wallpaper-" + fallback
      : choice.kind === "custom" && url
        ? "wallpaper-custom"
        : "wallpaper-soft-" + choice.preset;
  return {
    choice,
    className,
    style: choice.kind === "custom" && url ? { backgroundImage: `url(${url})` } : undefined,
  };
}
