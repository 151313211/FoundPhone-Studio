import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, Check, ChevronRight, Heart, Image as ImageIcon, Loader2, Menu, Plus, Search, Settings, SlidersHorizontal, Trash2, Volume2, X } from "lucide-react";
import { loadAi, storyEndpoint, requestMainlineTurn } from "./social/api";
import { AiSettings, WorldBookSettings } from "./social/SettingsPages";
import { WALLPAPER_PRESETS, WALLPAPER_TYPES, saveCustomWallpaper, useWallpaper, writeWallpaper } from "./social/wallpaper";
import { worldBookPrompt } from "./social/worldbook";
import { useSocial } from "./social/context";
import "./mainline.css";

type Character = { id: string; name: string; intro: string; personality: string; relation: string; boundaries: string; initialAffinity: number; min: number; max: number; note: string };
type Stat = { id: string; name: string; initial: number; min: number; max: number; description: string };
type Script = { id: string; name: string; tagline: string; world: string; opening: string; extra: string; player: { name: string; identity: string; personality: string; background: string }; characters: Character[]; stats: Stat[]; updatedAt: number };
type Round = { round: number | "序章"; action: string; narrative: string; choices?: string[]; at: string; statChanges: Record<string, number>; affinityChanges: Record<string, number>; favorite: boolean };
type Save = { scriptId: string; startedAt: string; rounds: Round[]; stats: Record<string, number>; affinities: Record<string, number>; dmMemory?: string; };
type Page = "library" | "editor" | "confirm" | "play" | "records" | "round" | "status";
type DrawerPage = "menu" | "api" | "worldbook" | "background" | "reading";
type ReadingAppearance = { fontSize: number; bold: boolean; frameWidth: number; frameMinHeight: number; borderWidth: number; borderRadius: number };
const READING_APPEARANCE_KEY = "foundphone-mainline-reading-appearance-v1";
const DEFAULT_READING_APPEARANCE: ReadingAppearance = { fontSize: 14, bold: false, frameWidth: 100, frameMinHeight: 120, borderWidth: 1, borderRadius: 19 };
function readReadingAppearance(): ReadingAppearance {
  try {
    const raw = JSON.parse(localStorage.getItem(READING_APPEARANCE_KEY) || "null") as Partial<ReadingAppearance> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_READING_APPEARANCE;
    return {
      fontSize: clamp(Number(raw.fontSize) || DEFAULT_READING_APPEARANCE.fontSize, 12, 22),
      bold: raw.bold === true,
      frameWidth: clamp(Number(raw.frameWidth) || DEFAULT_READING_APPEARANCE.frameWidth, 84, 100),
      frameMinHeight: clamp(Number(raw.frameMinHeight) || DEFAULT_READING_APPEARANCE.frameMinHeight, 120, 360),
      borderWidth: clamp(Number(raw.borderWidth) || 0, 0, 5),
      borderRadius: clamp(Number(raw.borderRadius) || DEFAULT_READING_APPEARANCE.borderRadius, 6, 32),
    };
  } catch { return DEFAULT_READING_APPEARANCE; }
}
const MAINLINE_WALLPAPER_ID = "mainline-global";
const freshId = () => crypto.randomUUID();
const scriptsKey = (workId: string) => `foundphone-mainline-scripts-v1:${workId}`;
const savesKey = (workId: string) => `foundphone-mainline-saves-v1:${workId}`;
function readList<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
function emptyScript(owner: string): Script {
  return { id: freshId(), name: "未命名劇本", tagline: "", world: "", opening: "", extra: "", player: { name: owner || "玩家", identity: "", personality: "", background: "" }, characters: [], stats: [], updatedAt: Date.now() };
}
async function importScriptFile(file: File, owner: string): Promise<Script> {
  if (file.size > 2 * 1024 * 1024) throw Error("匯入檔案請小於 2 MB");
  const text = await file.text();
  const ext = file.name.toLowerCase().split(".").at(-1);
  if (ext === "txt") {
    if (!text.trim()) throw Error("TXT 檔案內容是空的");
    const script = emptyScript(owner);
    script.name = file.name.replace(/\\.txt$/i, "") || "TXT 匯入劇本";
    script.extra = text.slice(0, 80_000);
    return script;
  }
  if (ext !== "json") throw Error("請選擇 JSON 或 TXT 檔案");
  let data: Record<string, unknown>;
  try { const parsed: unknown = JSON.parse(text); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error(); data = parsed as Record<string, unknown>; }
  catch { throw Error("JSON 格式無效，請修正後再匯入"); }
  const script = emptyScript(owner);
  if (typeof data.name === "string") script.name = data.name.slice(0, 200);
  if (typeof data.tagline === "string") script.tagline = data.tagline.slice(0, 1000);
  if (typeof data.openingText === "string") script.opening = data.openingText.slice(0, 20_000);
  if (typeof data.systemPrompt === "string") script.extra = data.systemPrompt.slice(0, 20_000);
  if (Array.isArray(data.creationFields)) {
    const fields = data.creationFields.filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
    const playerName = fields.find(f => f.id === "playerName");
    if (playerName && typeof playerName.default === "string") script.player.name = playerName.default;
    const notes = fields.filter(f => f.id !== "playerName").map(f => `開局欄位：${String(f.label ?? f.id ?? "未命名")}（${String(f.type ?? "text")}）${typeof f.default === "string" ? `；預設：${f.default}` : ""}${Array.isArray(f.options) ? `；選項：${f.options.map(String).join("、")}` : ""}`);
    script.extra = [script.extra, ...notes].filter(Boolean).join("\\n").slice(0, 40_000);
  }
  if (Array.isArray(data.stats)) {
    for (const [index, raw] of data.stats.entries()) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (row.type === "bar") {
        const initial = Number(row.start ?? 0), min = Number(row.min ?? 0), max = Number(row.max ?? 100);
        script.stats.push({ id: typeof row.id === "string" ? row.id : `stat-${index + 1}`, name: String(row.label ?? row.name ?? `數值 ${index + 1}`), initial: Number.isFinite(initial) ? initial : 0, min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 100, description: String(row.description ?? "") });
      } else if (row.type === "relations" && Array.isArray(row.start)) {
        for (const [j, rel] of row.start.entries()) {
          if (!rel || typeof rel !== "object") continue;
          const c = rel as Record<string, unknown>;
          const value = Number(c.value ?? 0);
          script.characters.push({ id: freshId(), name: String(c.name ?? `對象 ${j + 1}`), intro: "", personality: "", relation: "", boundaries: "", initialAffinity: Number.isFinite(value) ? value : 0, min: -100, max: 100, note: String(c.note ?? "") });
        }
      }
    }
  }
  return script;
}
const blankSave = (script: Script): Save => ({ scriptId: script.id, startedAt: new Date().toISOString(), rounds: [], stats: Object.fromEntries(script.stats.map(s => [s.id, s.initial])), affinities: Object.fromEntries(script.characters.map(c => [c.id, c.initialAffinity])) });
function status(script: Script, save?: Save) {
  if (!save?.rounds.length) return "尚未開始";
  const turns = save.rounds.filter(r => typeof r.round === "number").length;
  return `進行中 · 第 ${turns + 1} 回合`;
}
function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }
function cleanChangeRecord(input: Record<string, number>, allowed: Set<string>) { return Object.fromEntries(Object.entries(input).filter(([id, n]) => allowed.has(id) && Number.isFinite(n))); }
function renderNarrative(text: string, characters: Character[]) {
  const names = new Set(characters.map(c => c.name.trim()).filter(Boolean));
  return text.replace(/\r\n/g, "\n").split("\n").map((line, index) => {
    const match = line.match(/^\s*(?:「([^」]+)」|([^：:]+?))\s*[：:]\s*(.*)$/);
    const speaker = (match?.[1] ?? match?.[2] ?? "").trim();
    if (match && names.has(speaker)) return <section className="ml-speech-block" key={`speech-${index}`}><header><strong>{speaker}</strong><span>角色發言</span><button className="ml-speech-voice" disabled title="語音生成功能之後接入"><Volume2 size={14}/>語音</button></header><p>{match[3]}</p></section>;
    return <p className="ml-story-line" key={`line-${index}`}>{line || "\u00a0"}</p>;
  });
}

export function MainlineApp({ workId, title, owner, close, openSettings, quickPlay = false }: { workId: string; title: string; owner: string; close: () => void; openSettings: () => void; quickPlay?: boolean }) {
  const social = useSocial();
  const mainlineWallpaper = useWallpaper(MAINLINE_WALLPAPER_ID, "pearl");
  const [drawerPage, setDrawerPage] = useState<DrawerPage | null>(null);
  const [wallpaperError, setWallpaperError] = useState("");
  const [readingAppearance, setReadingAppearance] = useState<ReadingAppearance>(readReadingAppearance);
  const [scripts, setScripts] = useState<Script[]>(() => readList(scriptsKey(workId), []));
  const [saves, setSaves] = useState<Record<string, Save>>(() => readList(savesKey(workId), {}));
  const quickResume = quickPlay
    ? [...scripts].filter(s => saves[s.id]?.rounds.length).sort((a, b) => Date.parse(saves[b.id]?.rounds.at(-1)?.at ?? "") - Date.parse(saves[a.id]?.rounds.at(-1)?.at ?? ""))[0]
    : undefined;
  const [page, setPage] = useState<Page>(quickResume ? "play" : "library");
  const [selectedId, setSelectedId] = useState(quickResume?.id ?? "");
  const [draft, setDraft] = useState<Script | null>(null);
  const [section, setSection] = useState("基本資料");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "favorites">("all");
  const [selectedRound, setSelectedRound] = useState<Round | null>(null);
  const [statusTab, setStatusTab] = useState("角色狀態");
  const [saveNotice, setSaveNotice] = useState("");
  const [choicesOpen, setChoicesOpen] = useState(false);
  const [selectedChoices, setSelectedChoices] = useState<string[]>([]);
  const [dmOpen, setDmOpen] = useState(false);
  const [dmDraft, setDmDraft] = useState("");
  const [dmMode, setDmMode] = useState<"next" | "remember">("next");
  const [dmNext, setDmNext] = useState("");
  const [dmNextScriptId, setDmNextScriptId] = useState("");
  useEffect(() => { try { localStorage.setItem(scriptsKey(workId), JSON.stringify(scripts)); } catch { setError("劇本儲存空間不足；請先匯出或清理內容。"); } }, [scripts, workId]);
  useEffect(() => { try { localStorage.setItem(savesKey(workId), JSON.stringify(saves)); window.dispatchEvent(new Event("foundphone-mainline-progress")); } catch { setError("遊玩存檔儲存失敗；目前頁面內容仍保留。"); } }, [saves, workId]);
  useEffect(() => { try { localStorage.setItem(READING_APPEARANCE_KEY, JSON.stringify(readingAppearance)); } catch { /* appearance preferences are optional */ } }, [readingAppearance]);
  const current = scripts.find(s => s.id === selectedId) ?? null;
  const currentSave = current ? saves[current.id] : undefined;
  const roundCount = currentSave?.rounds.filter(r => typeof r.round === "number").length ?? 0;
  const changeDraft = (fn: (s: Script) => Script) => setDraft(old => old ? fn(structuredClone(old)) : old);
  const startNew = () => { const s = emptyScript(owner); setScripts(old => [...old, s]); setSelectedId(s.id); setDraft(s); setSection("基本資料"); setPage("editor"); setError(""); };
  const editScript = (s: Script, tab = "基本資料") => { setSelectedId(s.id); setDraft(structuredClone(s)); setSection(tab); setPage("editor"); setError(""); };
  const saveDraft = () => { if (!draft) return; const saved = { ...draft, name: draft.name.trim() || "未命名劇本", updatedAt: Date.now() }; setScripts(old => old.map(s => s.id === saved.id ? saved : s)); setDraft(saved); setPage("library"); };
  const removeScript = (s: Script) => {
    const hasSave = !!saves[s.id]?.rounds.length;
    if (!window.confirm(hasSave ? `「${s.name}」已有遊玩存檔。刪除劇本設定後，存檔會另外保留。要繼續嗎？` : `刪除草稿「${s.name}」？`)) return;
    if (hasSave && !window.confirm("確認只刪除劇本設定、不刪除遊玩存檔？若要連存檔一起刪除，請再單獨確認。")) return;
    setScripts(old => old.filter(x => x.id !== s.id));
    if (hasSave && window.confirm("是否也要刪除這個劇本的遊玩存檔？此動作無法復原。")) setSaves(old => { const next = { ...old }; delete next[s.id]; return next; });
  };
  const applyAI = async (isStart: boolean) => {
    if (!current || busy) return;
    const endpoint = storyEndpoint(loadAi());
    if (!endpoint) { setError("尚未設定主線 API。草稿和輸入已保留，請先完成 API 設定後再試。 "); return; }
    setBusy(true); setError("");
    const before = isStart ? blankSave(current) : currentSave ?? blankSave(current);
    const selectedText = selectedChoices.length ? `玩家選擇的選項：\n${selectedChoices.map((x, i) => `${i + 1}. ${x}`).join("\n")}` : "";
    const manualAction = action.trim();
    const chosenAction = isStart ? "請依照劇本設定生成序章，先呈現開場場景與可供玩家回應的情境。" : [manualAction, selectedText].filter(Boolean).join("\n\n");
    if (!isStart && !chosenAction) { setError("請輸入行動或至少選擇一個劇情選項。"); setBusy(false); return; }
    const dmInstructions = [
      before.dmMemory?.trim() ? `後續每回合都要記住：${before.dmMemory.trim()}` : "",
      dmNextScriptId === current.id && dmNext.trim() ? `只套用於這一次生成：${dmNext.trim()}` : "",
    ].filter(Boolean).join("\n").slice(0, 4000);
    try {
      const result = await requestMainlineTurn(endpoint, {
        script: current,
        action: chosenAction,
        previousRounds: before.rounds.map(r => ({ round: r.round, action: r.action, narrative: r.narrative })),
        currentStats: before.stats,
        currentAffinities: before.affinities,
        linkedMessages: social?.state.chats.filter(c => c.mainlineId === current.id).slice(-40).map(c => ({app:c.app,thread:c.thread,author:c.author,body:c.body,own:c.own})) ?? [],
        installedApps: social?.installed ?? [],
        availablePosts: social?.availablePosts ?? [],
        dmInstructions,
        worldBook: worldBookPrompt(workId),
      });
      const statChanges = cleanChangeRecord(result.statChanges, new Set(current.stats.map(s => s.id)));
      const affinityChanges = cleanChangeRecord(result.affinityChanges, new Set(current.characters.map(c => c.id)));
      const next: Save = structuredClone(before);
      const round: Round = {
        round: isStart ? "序章" : roundCount + 1,
        action: isStart ? "序章開場" : chosenAction,
        narrative: result.narrative,
        choices: result.choices,
        at: new Date().toISOString(),
        statChanges,
        affinityChanges,
        favorite: false,
      };
      for (const s of current.stats) if (statChanges[s.id] !== undefined) next.stats[s.id] = clamp((next.stats[s.id] ?? s.initial) + statChanges[s.id], s.min, s.max);
      for (const c of current.characters) if (affinityChanges[c.id] !== undefined) next.affinities[c.id] = clamp((next.affinities[c.id] ?? c.initialAffinity) + affinityChanges[c.id], c.min, c.max);
      next.rounds.push(round);
      setSaves(old => ({ ...old, [current.id]: next }));
      social?.syncMainlineMessages(current.id, current.name, round.at, current.characters, result.messages);
      social?.syncMainlineUpdates(current.id, round.at, current.characters, result.appUpdates);
      setAction(""); setSelectedChoices([]); setDmNext(""); setDmNextScriptId(""); setChoicesOpen(false); setPage("play");
    } catch (e) { setError(e instanceof Error ? e.message : "生成失敗；草稿和存檔未被清除，可稍後重試。"); }
    finally { setBusy(false); }
  };
  const toggleFavorite = (round: Round) => {
    if (!current || !currentSave) return;
    const next = structuredClone(currentSave);
    const found = next.rounds.find(r => r.at === round.at);
    if (found) found.favorite = !found.favorite;
    setSaves(old => ({ ...old, [current.id]: next }));
    setSelectedRound(found ?? null);
  };
  const foundRounds = useMemo(() => {
    if (!currentSave) return [];
    const q = query.trim().toLocaleLowerCase();
    return currentSave.rounds.filter(r => (filter !== "favorites" || r.favorite) && (!q || `${r.round} ${r.action} ${r.narrative}`.toLocaleLowerCase().includes(q)));
  }, [currentSave, query, filter]);
  const saveNow = () => {
    if (!current || !currentSave) return;
    try { localStorage.setItem(savesKey(workId), JSON.stringify(saves)); setSaveNotice("進度已保存到此裝置。"); }
    catch { setSaveNotice("保存失敗，請檢查此瀏覽器的儲存空間。"); }
  };
  const exportSave = () => {
    if (!current || !currentSave) return;
    const linkedPosts = social?.state.posts.filter(p => p.mainlineId === current.id) ?? [];
    const linkedPostIds = new Set(linkedPosts.map(p => p.id));
    const linkedTargets = new Set([
      ...linkedPostIds,
      ...(social?.state.comments.filter(c => c.mainlineId === current.id).map(c => c.targetId) ?? []),
      ...(social ? Object.entries(social.state.reactionMainlineIds).filter(([, ids]) => ids.includes(current.id)).map(([id]) => id) : []),
    ]);
    const payload = {
      version: 2,
      script: current,
      save: currentSave,
      appMessages: social?.state.chats.filter(c => c.mainlineId === current.id) ?? [],
      appPosts: linkedPosts,
      appComments: social?.state.comments.filter(c => c.mainlineId === current.id || linkedPostIds.has(c.targetId)) ?? [],
      appReactionCounts: Object.fromEntries([...linkedTargets].filter(id => social?.state.reactionCounts[id]).map(id => [id, social!.state.reactionCounts[id]])),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `${current.name || "主線存檔"}.json`; a.click(); URL.revokeObjectURL(url);
  };
  const openDm = () => {
    const pending = dmNextScriptId === current?.id ? dmNext : "";
    setDmDraft(pending || currentSave?.dmMemory || "");
    setDmMode(pending ? "next" : currentSave?.dmMemory ? "remember" : "next");
    setDmOpen(true);
  };
  const saveDm = () => {
    const text = dmDraft.trim().slice(0, 4000);
    if (dmMode === "next") {
      setDmNext(text);
      setDmNextScriptId(current?.id ?? "");
    } else if (current) {
      setSaves(old => {
        const next = { ...(old[current.id] ?? blankSave(current)) };
        if (text) next.dmMemory = text;
        else delete next.dmMemory;
        return { ...old, [current.id]: next };
      });
    }
    setDmOpen(false);
  };
  const input = (label: string, value: string, set: (v: string) => void, placeholder = "", long = false) => <label className="ml-field"><span>{label}</span>{long ? <textarea rows={3} value={value} placeholder={placeholder} onChange={e => set(e.target.value)} /> : <input value={value} placeholder={placeholder} onChange={e => set(e.target.value)} />}</label>;
  const top = (label: string, back: () => void) => <header className="ml-top"><button onClick={back} aria-label="返回"><ArrowLeft size={18}/></button><strong>{label}</strong><button onClick={close} aria-label="關閉主線"><X size={19}/></button></header>;
  const wallpaperGradients: Record<string, string> = { pearl: "linear-gradient(155deg,rgba(248,240,250,.91),rgba(229,238,250,.89) 55%,rgba(242,234,246,.92))", peach: "linear-gradient(155deg,rgba(255,239,231,.91),rgba(250,222,225,.89) 55%,rgba(249,237,240,.92))", sky: "linear-gradient(155deg,rgba(230,247,255,.91),rgba(218,234,255,.89) 55%,rgba(236,242,255,.92))", dusk: "linear-gradient(155deg,rgba(236,229,252,.91),rgba(224,220,248,.89) 55%,rgba(246,231,242,.92))" };
  const wallpaperImage = mainlineWallpaper.choice.kind === "custom" && mainlineWallpaper.style?.backgroundImage
    ? `linear-gradient(155deg,rgba(248,240,250,.64),rgba(229,238,250,.66) 55%,rgba(242,234,246,.68)), ${mainlineWallpaper.style.backgroundImage}`
    : wallpaperGradients[mainlineWallpaper.choice.preset] ?? wallpaperGradients.pearl;
  const wallpaperStyle = { backgroundImage: wallpaperImage, backgroundSize: "cover", backgroundPosition: "center" } as const;
  const readingFrameStyle = { boxSizing: "border-box" as const, width: `${readingAppearance.frameWidth}%`, minHeight: `${readingAppearance.frameMinHeight}px`, borderWidth: `${readingAppearance.borderWidth}px`, borderRadius: `${readingAppearance.borderRadius}px`, padding: "13px", alignSelf: "center" as const };
  const readingTextStyle = { fontSize: `${readingAppearance.fontSize}px`, fontWeight: readingAppearance.bold ? 700 : 400, lineHeight: 1.75 };
  const updateReading = <K extends keyof ReadingAppearance>(key: K, value: ReadingAppearance[K]) => setReadingAppearance(old => ({ ...old, [key]: value }));
  return <div className={`mainline-app ${page === "editor" ? "mainline-editor-screen" : ""}`} style={wallpaperStyle} onPointerDown={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()} onPointerCancel={e=>e.stopPropagation()}>
    {page === "library" && <>
      {top("主線劇本庫", close)}
      <p className="ml-note">點進主線只會開啟劇本庫，不會呼叫 API。每本劇本的遊玩進度各自保存。</p>
      <div className="ml-library-actions">
        <button className="ml-primary" onClick={startNew}><Plus size={17}/> 新增空白劇本</button>
        <label className="ml-secondary ml-import"><BookOpen size={15}/> 匯入劇本 JSON／TXT<input type="file" accept=".json,.txt,application/json,text/plain" aria-label="匯入劇本 JSON 或 TXT" onChange={async e=>{const file=e.currentTarget.files?.[0];if(!file)return;try{const s=await importScriptFile(file,owner);setScripts(old=>[...old,s]);setSelectedId(s.id);setDraft(s);setSection("基本資料");setPage("editor");setError("");}catch(err){setError(err instanceof Error?err.message:"匯入失敗");}finally{e.currentTarget.value="";}}}/></label>
      </div>
      {error && page === "library" && <p className="ml-error" role="alert">{error}</p>}
      {!scripts.length && <div className="ml-empty"><BookOpen size={28}/><strong>還沒有劇本</strong><span>新增空白劇本後再填寫設定，不會自動生成故事。</span></div>}
      <div className="ml-list">{scripts.map(s => <article className="ml-card" key={s.id}>
        <div className="ml-card-head"><div><strong>{s.name}</strong><small>{s.tagline || "尚未填寫簡介"}</small></div><span className="ml-status">{status(s, saves[s.id])}</span></div>
        <div className="ml-card-actions"><button onClick={() => editScript(s)}>編輯設定</button><button onClick={() => { setSelectedId(s.id); setPage("confirm"); setError(""); }}>{saves[s.id]?.rounds.length ? "繼續主線" : "開始主線"}</button><button className="ml-danger" aria-label="刪除劇本" onClick={() => removeScript(s)}><Trash2 size={15}/></button></div>
      </article>)}</div>
      <div className="ml-footer"><span>{title}</span><button onClick={() => { close(); openSettings(); }}><Settings size={14}/> API 設定</button></div>
    </>}
    {page === "editor" && draft && <>
      {top("編輯劇本", () => setPage("library"))}
      <div className="ml-tabs">{["基本資料", "玩家", "攻略角色", "通用數值"].map(t => <button key={t} className={section === t ? "active" : ""} onClick={() => setSection(t)}>{t}</button>)}</div>
      <div className="ml-editor-scroll"><div className="ml-editor">
        {section === "基本資料" && <>
          {input("劇本名稱", draft.name, v => changeDraft(s => ({...s,name:v})), "輸入名稱")}
          {input("一句話簡介", draft.tagline, v => changeDraft(s => ({...s,tagline:v})), "可留空")}
          {input("世界觀／背景", draft.world, v => changeDraft(s => ({...s,world:v})), "自行描述世界設定", true)}
          {input("開局情境", draft.opening, v => changeDraft(s => ({...s,opening:v})), "填寫開場情境；留空也可以", true)}
          {input("給 AI 的額外指示", draft.extra, v => changeDraft(s => ({...s,extra:v})), "例如語氣、節奏、禁忌", true)}
        </>}
        {section === "玩家" && <>
          {input("名字／暱稱", draft.player.name, v => changeDraft(s => ({...s,player:{...s.player,name:v}})))}
          {input("身分", draft.player.identity, v => changeDraft(s => ({...s,player:{...s.player,identity:v}})), "玩家身分")}
          {input("性格", draft.player.personality, v => changeDraft(s => ({...s,player:{...s.player,personality:v}})), "玩家性格", true)}
          {input("背景", draft.player.background, v => changeDraft(s => ({...s,player:{...s.player,background:v}})), "玩家背景", true)}
        </>}
        {section === "攻略角色" && <>
          <p className="ml-hint">不會自動替你編寫角色故事；新增後自行填寫。好感度初始值與備註會保存於此劇本。</p>
          {draft.characters.map((c,i) => <section className="ml-subcard" key={c.id}>
            <div className="ml-subhead"><b>角色 {i+1}</b><button onClick={() => changeDraft(s => ({...s,characters:s.characters.filter(x=>x.id!==c.id)}))}><Trash2 size={14}/></button></div>
            {input("姓名", c.name, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,name:v}:x)})))}
            {input("基本介紹", c.intro, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,intro:v}:x)})), "", true)}
            {input("性格", c.personality, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,personality:v}:x)})), "", true)}
            {input("關係", c.relation, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,relation:v}:x)})))}
            {input("互動限制", c.boundaries, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,boundaries:v}:x)})), "", true)}
            <div className="ml-two">{["初始好感度", "下限", "上限"].map((label,k)=><label className="ml-field" key={label}><span>{label}</span><input type="number" value={[c.initialAffinity,c.min,c.max][k]} onChange={e=>{const n=Number(e.target.value);changeDraft(s=>({...s,characters:s.characters.map(x=>x.id===c.id?{...x,[k===0?"initialAffinity":k===1?"min":"max"]:n}:x)}))}}/></label>)}</div>
            {input("關係備註", c.note, v => changeDraft(s => ({...s,characters:s.characters.map(x=>x.id===c.id?{...x,note:v}:x)})), "", true)}
          </section>)}
          <button className="ml-secondary" onClick={() => changeDraft(s => ({...s,characters:[...s.characters,{id:freshId(),name:"",intro:"",personality:"",relation:"",boundaries:"",initialAffinity:0,min:-100,max:100,note:""}]}))}><Plus size={15}/> 新增攻略角色</button>
        </>}
        {section === "通用數值" && <>
          <p className="ml-hint">這裡設定數值名稱、初始值與範圍；遊玩中的變化由 AI 回覆，不提供手動調整目前值。</p>
          {draft.stats.map((st,i)=><section className="ml-subcard" key={st.id}>
            <div className="ml-subhead"><b>數值 {i+1}</b><button onClick={()=>changeDraft(s=>({...s,stats:s.stats.filter(x=>x.id!==st.id)}))}><Trash2 size={14}/></button></div>
            {input("名稱",st.name,v=>changeDraft(s=>({...s,stats:s.stats.map(x=>x.id===st.id?{...x,name:v}:x)})))}
            <div className="ml-two">{["初始值","下限","上限"].map((label,k)=><label className="ml-field" key={label}><span>{label}</span><input type="number" value={[st.initial,st.min,st.max][k]} onChange={e=>{const n=Number(e.target.value);changeDraft(s=>({...s,stats:s.stats.map(x=>x.id===st.id?{...x,[k===0?"initial":k===1?"min":"max"]:n}:x)}))}}/></label>)}</div>
            {input("說明",st.description,v=>changeDraft(s=>({...s,stats:s.stats.map(x=>x.id===st.id?{...x,description:v}:x)})),"",true)}
          </section>)}
          <button className="ml-secondary" onClick={()=>changeDraft(s=>({...s,stats:[...s.stats,{id:freshId(),name:"",initial:0,min:0,max:100,description:""}]}))}><Plus size={15}/> 新增通用數值</button>
        </>}
      </div></div>
      <div className="ml-sticky"><button className="ml-secondary" onClick={()=>setPage("library")}>取消</button><button className="ml-primary" onClick={saveDraft}><Check size={16}/> 儲存草稿</button></div>
    </>}
    {page === "confirm" && current && <>
      {top("確認主線設定", () => setPage("library"))}
      <p className="ml-note">這一步只檢查設定，不會呼叫 API。只有按下「確認並生成序章」才會開始生成。</p>
      <section className="ml-review"><h2>{current.name}</h2><p>{current.tagline || "尚未填寫簡介"}</p><dl><dt>玩家</dt><dd>{current.player.name || "未命名"} · {current.player.identity || "未設定身分"}</dd><dt>攻略角色</dt><dd>{current.characters.length ? current.characters.map(c=>c.name || "未命名").join("、") : "尚未新增"}</dd><dt>通用數值</dt><dd>{current.stats.length ? current.stats.map(s=>s.name || "未命名").join("、") : "尚未新增"}</dd><dt>世界書</dt><dd>{worldBookPrompt(workId) ? "已匯入，會附加到 AI 請求" : "未匯入"}</dd></dl><button className="ml-secondary" onClick={()=>editScript(current)}>返回編輯</button></section>
      {error && <p className="ml-error" role="alert">{error} <button onClick={()=>{close();openSettings();}}>設定 API</button></p>}
      <button className="ml-primary ml-wide" disabled={busy} onClick={()=>currentSave?.rounds.length ? setPage("play") : void applyAI(true)}>{busy?<><Loader2 className="ml-spin" size={16}/> 劇情生成中，請稍後……</>:currentSave?.rounds.length?"繼續主線":"確認並生成序章"}</button>
    </>}
    {page === "play" && current && <>
      {top(current.name, () => setPage("library"))}
      <div className="ml-play-meta"><span>第 {roundCount+1} 回合</span><div className="ml-play-actions"><button onClick={()=>setPage("records")}>紀錄與收藏</button><button className="ml-menu-trigger" onClick={()=>setDrawerPage("menu")} aria-label="主線選單：好感與設定"><Menu size={16}/> 選單</button></div></div>
      <div className="ml-play-scroll">
        {!currentSave?.rounds.length && <div className="ml-empty">尚未生成序章。返回劇本庫，確認設定後開始。</div>}
        {currentSave?.rounds.map(r=><article className="ml-round" style={readingFrameStyle} key={r.at}><header><b>{r.round === "序章" ? "序章" : `第 ${r.round} 回合`}</b><button aria-label={r.favorite?"取消收藏":"收藏回合"} onClick={()=>toggleFavorite(r)}><Heart size={16} fill={r.favorite?"currentColor":"none"}/></button></header>{typeof r.round === "number" && <p className="ml-action"><b>玩家行動：</b>{r.action}</p>}<div className="ml-narrative" style={readingTextStyle}>{renderNarrative(r.narrative,current.characters)}</div></article>)}
      </div>
      {error && <p className="ml-error" role="alert">{error}</p>}
      <div className="ml-compose-area"><button className={`ml-options-trigger ${choicesOpen ? "active" : ""}`} onClick={()=>setChoicesOpen(v=>!v)}>劇情選項{selectedChoices.length ? ` · 已選 ${selectedChoices.length}` : ""}</button>{choicesOpen && <section className="ml-choice-panel"><header><strong>選擇接下來的行動（可複選）</strong><button onClick={()=>setChoicesOpen(false)} aria-label="關閉選項"><X size={16}/></button></header>{(currentSave?.rounds.at(-1)?.choices ?? []).length ? <div className="ml-choice-list">{currentSave!.rounds.at(-1)!.choices!.map((choice,index)=><label key={`${index}-${choice}`} className={selectedChoices.includes(choice)?"selected":""}><input type="checkbox" checked={selectedChoices.includes(choice)} onChange={()=>setSelectedChoices(old=>old.includes(choice)?old.filter(x=>x!==choice):[...old,choice])}/><span><b>{index+1}.</b> {choice}</span></label>)}</div> : <p className="ml-hint">目前這份舊存檔沒有獨立選項；生成下一回合後，AI 會提供可點選的選項。</p>}<footer><span>已選 {selectedChoices.length} 項</span><button className="ml-secondary" onClick={()=>setChoicesOpen(false)}>完成選擇</button></footer></section>}<div className="ml-compose"><button className={`ml-dm-trigger ${((dmNextScriptId === current.id && dmNext) || currentSave?.dmMemory) ? "has-note" : ""}`} onClick={openDm} aria-label="DM 劇情修正"><span>DM</span><small>{dmNextScriptId === current.id && dmNext ? "本回合" : currentSave?.dmMemory ? "記憶中" : "修正"}</small></button><textarea value={action} onChange={e=>setAction(e.target.value)} placeholder={selectedChoices.length?"可補充說明，或直接送出已選選項…":"描述你的行動，或從劇情選項中選擇……"} rows={2}/><button className="ml-primary" disabled={busy||(!action.trim()&&!selectedChoices.length)} onClick={()=>void applyAI(false)}>{busy?<Loader2 className="ml-spin" size={16}/>:"送出行動"}</button></div></div>

    </>}
    {page === "status" && current && <>
      {top("角色・數值・存檔", () => setPage("play"))}
      <div className="ml-tabs">{["角色狀態", "數值", "存檔"].map(t=><button key={t} className={statusTab===t?"active":""} onClick={()=>setStatusTab(t)}>{t}</button>)}</div>
      {statusTab === "角色狀態" && <>
        <div className="ml-note">目前主線：{current.name} · {status(current,currentSave)}</div>
        {!current.characters.length && <div className="ml-empty">這本劇本還沒有攻略角色設定。</div>}
        {current.characters.map(c=>{const value=currentSave?.affinities[c.id]??c.initialAffinity;return <article className="ml-card ml-character-status" key={c.id}><div className="ml-card-head"><div><strong>{c.name||"未命名角色"}</strong><small>{c.relation||"關係未設定"}</small></div><span className="ml-status">好感 {value}</span></div><div className="ml-meter"><i style={{width:`${clamp((value-c.min)/Math.max(1,c.max-c.min)*100,0,100)}%`}}/></div>{c.intro&&<p>{c.intro}</p>}{c.note&&<small>關係備註：{c.note}</small>}{c.boundaries&&<small>互動限制：{c.boundaries}</small>}</article>;})}
      </>}
      {statusTab === "數值" && <>
        {!current.stats.length && <div className="ml-empty">這本劇本還沒有通用數值設定。</div>}
        {current.stats.map(st=>{const value=currentSave?.stats[st.id]??st.initial;return <article className="ml-card ml-stat-status" key={st.id}><div className="ml-card-head"><strong>{st.name||"未命名數值"}</strong><span className="ml-status">{value} / {st.max}</span></div><div className="ml-meter"><i style={{width:`${clamp((value-st.min)/Math.max(1,st.max-st.min)*100,0,100)}%`}}/></div><small>初始 {st.initial} · 範圍 {st.min} 至 {st.max}{st.description?` · ${st.description}`:""}</small></article>;})}
        <p className="ml-hint">目前數值由主線 AI 回合更新；這裡是檢視頁，不提供手動改值。</p>
      </>}
      {statusTab === "存檔" && <>
        <article className="ml-review"><h2>{current.name}</h2><p>此主線存檔與其他劇本分開保存於目前瀏覽器。</p><dl><dt>進度</dt><dd>{currentSave?.rounds.length?status(current,currentSave):"尚未開始"}</dd><dt>回合數</dt><dd>{currentSave?.rounds.length ?? 0}（含序章）</dd><dt>最近保存</dt><dd>{currentSave?.rounds.at(-1)?.at ? new Date(currentSave.rounds.at(-1)!.at).toLocaleString() : currentSave?.startedAt ? new Date(currentSave.startedAt).toLocaleString() : "尚無存檔"}</dd><dt>同步 App 內容</dt><dd>{(social?.state.chats.filter(c=>c.mainlineId===current.id).length ?? 0) + (social?.state.posts.filter(p=>p.mainlineId===current.id).length ?? 0) + (social?.state.comments.filter(c=>c.mainlineId===current.id).length ?? 0)} 則</dd></dl><div className="ml-save-actions"><button className="ml-primary" onClick={saveNow}>立即保存</button><button className="ml-secondary" onClick={exportSave}>匯出存檔 JSON</button></div>{saveNotice&&<p className="ml-info" role="status">{saveNotice}</p>}</article>
        <p className="ml-hint">瀏覽器網站資料被清除或更換裝置時，本機自動存檔可能無法保留；需要備份時請匯出 JSON。</p>
      </>}
    </>}
    {page === "records" && current && <> 
      {top("主線紀錄", () => setPage("play"))}
      <div className="ml-search"><Search size={16}/><input aria-label="搜尋劇情紀錄" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜尋玩家行動與劇情"/><button onClick={()=>setFilter(filter==="all"?"favorites":"all")}>{filter==="all"?"全部":"收藏"}</button></div>
      {!foundRounds.length && <div className="ml-empty">{query ? "找不到符合的回合" : filter === "favorites" ? "還沒有收藏回合" : "尚無劇情紀錄"}</div>}
      <div className="ml-list">{foundRounds.map(r=><button className="ml-record" key={r.at} onClick={()=>{setSelectedRound(r);setPage("round");}}><b>{r.round === "序章"?"序章":`第 ${r.round} 回合`}</b><span>{(r.action+" "+r.narrative).slice(0,110)}…</span><ChevronRight size={16}/></button>)}</div>
    </>}
    {page === "round" && current && selectedRound && <>
      {top(selectedRound.round === "序章"?"序章":`第 ${selectedRound.round} 回合`,()=>setPage("records"))}
      <article className="ml-round ml-round-detail" style={readingFrameStyle}><header><small>{new Date(selectedRound.at).toLocaleString()}</small><button onClick={()=>toggleFavorite(selectedRound)}><Heart size={16} fill={selectedRound.favorite?"currentColor":"none"}/>{selectedRound.favorite?"已收藏":"收藏"}</button></header>{selectedRound.round!=="序章"&&<p className="ml-action"><b>玩家行動：</b>{selectedRound.action}</p>}<div className="ml-narrative" style={readingTextStyle}>{renderNarrative(selectedRound.narrative,current.characters)}</div><div className="ml-values">{Object.entries(selectedRound.statChanges).map(([id,n])=><span key={id}>{current.stats.find(x=>x.id===id)?.name || id} {n>0?"+":""}{n}</span>)}{Object.entries(selectedRound.affinityChanges).map(([id,n])=><span key={id}>{current.characters.find(x=>x.id===id)?.name || id} 好感 {n>0?"+":""}{n}</span>)}</div></article>
    </>}
    {drawerPage && page === "play" && current && <div className="ml-drawer-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setDrawerPage(null);}}><aside className="ml-drawer" role="dialog" aria-modal="true" aria-label="主線選單"><header><button className="ml-drawer-back" onClick={()=>setDrawerPage(drawerPage === "menu" ? null : "menu")} aria-label={drawerPage === "menu" ? "關閉選單" : "返回選單"}>{drawerPage === "menu" ? <X size={18}/> : <ArrowLeft size={18}/>}</button><strong>{drawerPage === "menu" ? "主線選單" : drawerPage === "api" ? "API 設定" : drawerPage === "worldbook" ? "世界書" : drawerPage === "background" ? "劇情背景" : "閱讀與視窗"}</strong><span /></header>{drawerPage === "menu" && <div className="ml-drawer-content"><section className="ml-drawer-section"><h3><Heart size={15}/> 好感度</h3>{current.characters.length ? current.characters.map(c=>{const value=currentSave?.affinities[c.id]??c.initialAffinity;return <div className="ml-drawer-affinity" key={c.id}><div><b>{c.name||"未命名角色"}</b><span>{value}</span></div><div className="ml-meter"><i style={{width:`${clamp((value-c.min)/Math.max(1,c.max-c.min)*100,0,100)}%`}}/></div></div>;}) : <p className="ml-drawer-empty">這本主線尚未設定攻略角色。</p>}</section><section className="ml-drawer-section"><h3>數值</h3>{current.stats.length ? current.stats.map(st=><div className="ml-drawer-stat" key={st.id}><span>{st.name||"未命名數值"}</span><b>{currentSave?.stats[st.id]??st.initial}</b></div>) : <p className="ml-drawer-empty">尚未設定通用數值。</p>}</section><section className="ml-drawer-section"><h3>設定</h3><button className="ml-drawer-row" onClick={()=>setDrawerPage("api")}><Settings size={17}/><span><b>API 設定</b><small>調整主線與訊息 API</small></span><ChevronRight size={16}/></button><button className="ml-drawer-row" onClick={()=>setDrawerPage("worldbook")}><BookOpen size={17}/><span><b>世界書</b><small>{worldBookPrompt(workId) ? "已匯入，可查看或編輯" : "匯入 JSON／TXT 或編輯內容"}</small></span><ChevronRight size={16}/></button><button className="ml-drawer-row" onClick={()=>setDrawerPage("background")}><ImageIcon size={17}/><span><b>劇情背景</b><small>固定背景、自訂圖片或 AI 模式</small></span><ChevronRight size={16}/></button><button className="ml-drawer-row" onClick={()=>setDrawerPage("reading")}><SlidersHorizontal size={17}/><span><b>閱讀與視窗</b><small>調整字體、粗體與劇情框</small></span><ChevronRight size={16}/></button><button className="ml-drawer-row" onClick={()=>{setDrawerPage(null);setStatusTab("存檔");setSaveNotice("");setPage("status");}}><BookOpen size={17}/><span><b>存檔管理</b><small>查看進度、收藏與匯出存檔</small></span><ChevronRight size={16}/></button></section></div>}{drawerPage === "api" && <div className="ml-drawer-content ml-settings-content"><AiSettings/></div>}{drawerPage === "worldbook" && <div className="ml-drawer-content ml-settings-content"><WorldBookSettings workId={workId}/></div>}{drawerPage === "background" && <div className="ml-drawer-content"><section className="ml-drawer-section"><h3>固定背景</h3><p className="ml-drawer-note">目前先提供柔和色彩背景；之後你找到喜歡的固定圖片，也可以再加進這裡。</p><div className="ml-bg-presets">{WALLPAPER_PRESETS.map(p=>{const backgrounds:Record<string,string>={pearl:"linear-gradient(135deg,#f8f0fa,#e5eefA,#f2eaf6)",peach:"linear-gradient(135deg,#ffece4,#f8dce2,#fff0ee)",sky:"linear-gradient(135deg,#e5f5ff,#d9eaff,#edf5ff)",dusk:"linear-gradient(135deg,#ece5fc,#dedcf8,#f6e7f2)"};return <button key={p.id} className="ml-bg-preset" aria-pressed={mainlineWallpaper.choice.kind==="preset"&&mainlineWallpaper.choice.preset===p.id} onClick={()=>{writeWallpaper(MAINLINE_WALLPAPER_ID,{kind:"preset",preset:p.id});setWallpaperError("");}}><i style={{background:backgrounds[p.id]??backgrounds.pearl}}/><span>{p.name}</span>{mainlineWallpaper.choice.kind==="preset"&&mainlineWallpaper.choice.preset===p.id&&<Check size={14}/>}</button>;})}</div></section><section className="ml-drawer-section"><h3>自訂圖片</h3><label className="ml-bg-upload"><ImageIcon size={18}/><span>{mainlineWallpaper.choice.kind==="custom"?"更換自訂背景圖片":"從裝置選擇圖片"}</span><input type="file" accept={WALLPAPER_TYPES.join(",")} aria-label="上傳主線背景圖片" onChange={async e=>{const file=e.currentTarget.files?.[0];if(!file)return;try{setWallpaperError("");await saveCustomWallpaper(MAINLINE_WALLPAPER_ID,file);}catch(err){setWallpaperError(err instanceof Error?err.message:"圖片儲存失敗");}finally{e.currentTarget.value="";}}}/></label><small className="ml-drawer-note">支援 PNG、JPEG、WebP，最大 12 MB。背景設定會套用到所有主線劇本，只保存在目前瀏覽器。</small></section><section className="ml-drawer-section"><h3>AI 生成</h3><button className="ml-bg-ai" disabled><span><b>AI 生成背景</b><small>目前先保留介面，尚未連接圖片生成服務。</small></span><span className="ml-coming-soon">稍後開放</span></button></section>{wallpaperError&&<p className="ml-error" role="alert">{wallpaperError}</p>}</div>}{drawerPage === "reading" && <div className="ml-drawer-content"><section className="ml-drawer-section ml-reading-preview-section"><h3>即時預覽</h3><article className="ml-round ml-reading-preview" style={readingFrameStyle}><div className="ml-narrative" style={readingTextStyle}><p className="ml-story-line">雨聲漸漸小了。予安沒有催你回覆，只是安靜地陪著你。</p><section className="ml-speech-block"><header><strong>角色名稱</strong><span>角色發言</span><button className="ml-speech-voice" disabled><Volume2 size={14}/>語音</button></header><p>今晚想先聽你聊聊，還是陪你安靜一會兒？</p></section></div></article><small className="ml-drawer-note">下方調整會即時反映在預覽與主線劇情中。</small></section><section className="ml-drawer-section"><h3>劇情文字</h3><label className="ml-range-control"><span><b>字體大小</b><output>{readingAppearance.fontSize}px</output></span><input type="range" min="12" max="22" step="1" value={readingAppearance.fontSize} onChange={e=>updateReading("fontSize",Number(e.target.value))}/></label><label className="ml-toggle-control"><input type="checkbox" checked={readingAppearance.bold} onChange={e=>updateReading("bold",e.target.checked)}/><span><b>粗體顯示</b><small>加粗主線劇情文字，方便閱讀。</small></span></label></section><section className="ml-drawer-section"><h3>劇情框尺寸</h3><label className="ml-range-control"><span><b>框寬</b><output>{readingAppearance.frameWidth}%</output></span><input type="range" min="84" max="100" step="1" value={readingAppearance.frameWidth} onChange={e=>updateReading("frameWidth",Number(e.target.value))}/></label><label className="ml-range-control"><span><b>最小高度</b><output>{readingAppearance.frameMinHeight}px</output></span><input type="range" min="120" max="360" step="10" value={readingAppearance.frameMinHeight} onChange={e=>updateReading("frameMinHeight",Number(e.target.value))}/></label></section><section className="ml-drawer-section"><h3>邊框外觀</h3><label className="ml-range-control"><span><b>邊框粗細</b><output>{readingAppearance.borderWidth}px</output></span><input type="range" min="0" max="5" step="1" value={readingAppearance.borderWidth} onChange={e=>updateReading("borderWidth",Number(e.target.value))}/></label><label className="ml-range-control"><span><b>圓角</b><output>{readingAppearance.borderRadius}px</output></span><input type="range" min="6" max="32" step="1" value={readingAppearance.borderRadius} onChange={e=>updateReading("borderRadius",Number(e.target.value))}/></label><button className="ml-secondary" onClick={()=>setReadingAppearance(DEFAULT_READING_APPEARANCE)}>恢復預設</button></section><p className="ml-drawer-note">設定只影響主線劇情閱讀框，並保存在目前瀏覽器。角色發言會用角色名辨識並顯示獨立框；語音按鈕先預留位置，生成服務尚未接入。</p></div>}</aside></div>}
    {dmOpen && <div className="ml-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setDmOpen(false);}}><section className="ml-dm-modal" role="dialog" aria-modal="true" aria-labelledby="ml-dm-title"><header><div><h2 id="ml-dm-title">DM｜劇情修正</h2><p>告訴 AI 哪些內容不符合你的劇情或角色設定。</p></div><button onClick={()=>setDmOpen(false)} aria-label="關閉 DM"><X size={18}/></button></header><textarea value={dmDraft} maxLength={4000} onChange={e=>setDmDraft(e.target.value)} placeholder="例如：不要讓角色突然知道尚未公開的秘密；避免 OOC 的語氣……"/><div className="ml-dm-modes"><label className={dmMode==="next"?"selected":""}><input type="radio" name="dm-mode" checked={dmMode==="next"} onChange={()=>setDmMode("next")}/><span><b>只調整下一回合</b><small>成功生成一次後自動清除；若生成失敗會保留。</small></span></label><label className={dmMode==="remember"?"selected":""}><input type="radio" name="dm-mode" checked={dmMode==="remember"} onChange={()=>setDmMode("remember")}/><span><b>記憶起來</b><small>保存於這本主線的存檔中，之後每回合都會附帶。</small></span></label></div><footer><button className="ml-secondary" onClick={()=>setDmOpen(false)}>取消</button><button className="ml-primary" onClick={saveDm}><Check size={15}/> 套用指示</button></footer></section></div>}
  </div>;
}
