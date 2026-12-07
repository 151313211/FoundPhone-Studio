import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import type { Work } from "../schema";
import { useSocial } from "./context";
type WidgetScript = { id: string; name?: string };
type WidgetRound = { round: number | "序章"; at?: string };
type WidgetSave = { scriptId: string; startedAt?: string; rounds: WidgetRound[] };
const widgetProgressEvent = "foundphone-mainline-progress";
function readMainlineProgress(workId: string) {
  try {
    const scriptsRaw: unknown = JSON.parse(localStorage.getItem(`foundphone-mainline-scripts-v1:${workId}`) || "[]");
    const savesRaw: unknown = JSON.parse(localStorage.getItem(`foundphone-mainline-saves-v1:${workId}`) || "{}");
    const scripts = Array.isArray(scriptsRaw) ? scriptsRaw.filter((x): x is WidgetScript => !!x && typeof x === "object" && typeof (x as WidgetScript).id === "string") : [];
    const saves = savesRaw && typeof savesRaw === "object" ? Object.values(savesRaw as Record<string, unknown>).filter((x): x is WidgetSave => !!x && typeof x === "object" && typeof (x as WidgetSave).scriptId === "string" && Array.isArray((x as WidgetSave).rounds) && (x as WidgetSave).rounds.length > 0) : [];
    const latest = saves.sort((a,b) => Date.parse(b.rounds.at(-1)?.at ?? b.startedAt ?? "") - Date.parse(a.rounds.at(-1)?.at ?? a.startedAt ?? ""))[0];
    if (!latest) return { scriptName: "", roundLabel: "尚未開始" };
    const name = scripts.find(s => s.id === latest.scriptId)?.name?.trim() || "未命名主線";
    const round = latest.rounds.at(-1)?.round;
    return { scriptName: name, roundLabel: round === "序章" ? "序章" : typeof round === "number" ? `第 ${round} 回合` : "進行中" };
  } catch {
    return { scriptName: "", roundLabel: "尚未開始" };
  }
}
/**
 * Glass main-story card on the home screen (widget type "story"). Shows the
 * most recently played mainline, its latest round, and the current local date.
 */
export function StoryCard({
  work,
  open,
  homeKey,
  onLongPress,
}: {
  work: Work;
  open: (id: string) => void;
  homeKey: string;
  onLongPress: () => void;
}) {
  const s = useSocial();
  const [progress, setProgress] = useState(() => readMainlineProgress(work.id));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setProgress(readMainlineProgress(work.id));
    refresh();
    window.addEventListener(widgetProgressEvent, refresh);
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => { window.removeEventListener(widgetProgressEvent, refresh); window.clearInterval(timer); };
  }, [work.id]);
  const today = new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "numeric", day: "numeric" }).format(now);
  // The home pager captures the pointer for swipes; keep taps on the card.
  const keep = (e: React.PointerEvent<HTMLButtonElement>) =>
    e.currentTarget.setPointerCapture(e.pointerId);
  const unread = s ? Object.values(s.state.unread).reduce((a, b) => a + b, 0) : 0;
  return (
    <div
      className="story-glass-card"
      data-home-key={homeKey}
      onContextMenu={(e) => {
        e.preventDefault();
        onLongPress();
      }}
    >
      <button
        className="story-glass-main"
        aria-label="開啟主線劇本庫"
        onPointerDown={keep}
        onClick={() => open("mainline")}
      >
        <span className="story-glass-eyebrow">主線劇情 · {today}</span>
        <strong>{progress.roundLabel}</strong>
        <small>{progress.scriptName ? `正在遊玩：${progress.scriptName}` : "目前尚未開始主線劇本"}</small>
      </button>
      <div className="story-glass-actions">
        <button
          className="story-glass-btn"
          onPointerDown={keep}
          onClick={() => open("mainline")}
        >
          <BookOpen size={14} /> 劇本庫
        </button>
        {unread > 0 && <span className="story-glass-unread">{unread} 未讀</span>}
      </div>
    </div>
  );
}
