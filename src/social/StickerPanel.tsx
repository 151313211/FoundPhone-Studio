import { useEffect, useRef, useState } from "react";
import { Heart, ImagePlus, Loader2, Plus, Search, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { chatEndpoint, describeSticker, loadAi } from "./api";
import {
  addStickers,
  deleteSticker,
  getSticker,
  listStickers,
  makeThumbnail,
  updateSticker,
  validateStickerFile,
  type Sticker,
  type StickerLib,
} from "./stickers";
type Pending = { name: string; group: string; type: string; data: string };
type View = { k: "search" } | { k: "fav" } | { k: "group"; g: string } | { k: "add" };
/**
 * Image sticker panel in the style of the WeChat sticker keyboard: a grid of
 * the player's own images with a bottom bar (search, favourites, one tab per
 * sticker group, "+" to add/manage). Nothing ships by default.
 */
export function StickerPanel({
  lib = "wechat",
  onSticker,
  close,
}: {
  lib?: StickerLib;
  onSticker: (s: Sticker) => void;
  close: () => void;
}) {
  const [list, setList] = useState<Sticker[]>([]);
  const [view, setView] = useState<View>({ k: "fav" });
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [loaded, setLoaded] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const reload = () =>
    listStickers(lib)
      .then((l) => {
        setList(l);
        setLoaded(true);
      })
      .catch(() => setError("無法讀取表情庫"));
  useEffect(() => {
    void reload();
  }, [lib]);
  const groups = [...new Set(list.map((s) => s.group))];
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [descError, setDescError] = useState("");
  const [batch, setBatch] = useState(false);
  const saveDesc = async (id: string, desc: string) => {
    await updateSticker(id, { desc });
    setDrafts((d) => {
      const n = { ...d };
      delete n[id];
      return n;
    });
    await reload();
  };
  const endpoint = () => {
    const e = chatEndpoint(loadAi());
    if (!e) setDescError("未設定訊息回覆 API，無法 AI 辨識。請到 設定 → 模擬器設定 → API 設定 指派，或手動填寫描述。");
    return e;
  };
  /** AI suggestion fills the field (unsaved) so the user can edit it; typed text survives errors. */
  const recognize = async (st: Sticker) => {
    setDescError("");
    const e = endpoint();
    if (!e) return;
    setBusy((b) => ({ ...b, [st.id]: true }));
    setRowError((r) => ({ ...r, [st.id]: "" }));
    try {
      const d = await describeSticker(e, st.data, st.name);
      setDrafts((x) => ({ ...x, [st.id]: d }));
    } catch (err) {
      setRowError((r) => ({ ...r, [st.id]: "辨識失敗：" + (err instanceof Error ? err.message : "未知錯誤") }));
    } finally {
      setBusy((b) => ({ ...b, [st.id]: false }));
    }
  };
  /** Batch: only stickers with no saved description and nothing typed; results are saved. */
  const recognizeAll = async () => {
    setDescError("");
    const e = endpoint();
    if (!e) return;
    setBatch(true);
    let failed = 0;
    for (const st of list.filter((x) => !x.desc?.trim() && !drafts[x.id]?.trim())) {
      try {
        await updateSticker(st.id, { desc: await describeSticker(e, st.data, st.name) });
      } catch {
        failed++;
      }
    }
    await reload();
    setBatch(false);
    if (failed) setDescError(`${failed} 張貼圖辨識失敗，可稍後重試或手動填寫`);
  };
  useEffect(() => {
    // Open on the first group when nothing is favourited yet.
    if (loaded && view.k === "fav" && !list.some((s) => s.favorite)) setView(groups.length ? { k: "group", g: groups[0] } : { k: "add" });
  }, [loaded]);
  const pick = async (files: FileList | null) => {
    setError("");
    const out: Pending[] = [],
      errs: string[] = [];
    for (const f of Array.from(files ?? []).slice(0, 30)) {
      try {
        const type = await validateStickerFile(f);
        out.push({ name: f.name.replace(/\.[^.]+$/, "").slice(0, 30), group: view.k === "group" ? view.g : "預設", type, data: await makeThumbnail(f, type) });
      } catch (e) {
        errs.push(e instanceof Error ? e.message : f.name + "：無法匯入");
      }
    }
    setPending((p) => [...p, ...out]);
    if (errs.length) setError(errs.join("；"));
    if (file.current) file.current.value = "";
  };
  const shown =
    view.k === "fav"
      ? list.filter((s) => s.favorite)
      : view.k === "group"
        ? list.filter((s) => s.group === view.g)
        : view.k === "search"
          ? list.filter((s) => q.trim() && (s.name + s.group).toLowerCase().includes(q.trim().toLowerCase()))
          : [];
  const grid = (items: Sticker[], empty: string) =>
    items.length ? (
      <div className="stk-grid">
        {items.map((s) => (
          <button type="button" key={s.id} aria-label={"傳送表情" + s.name} title={s.name} onClick={() => onSticker(s)}>
            <img src={s.data} alt={s.name} />
          </button>
        ))}
      </div>
    ) : (
      <p className="stk-empty">{empty}</p>
    );
  return (
    <div className={`stk-panel stk-${lib}`} role="dialog" aria-label="表情面板">
      <div className="stk-body">
        {error && <p className="wx-sticker-error" role="alert">{error}</p>}
        {view.k === "search" && (
          <>
            <input className="stk-search" aria-label="表情搜尋框" placeholder="搜尋表情名稱或分組" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            {grid(shown, q.trim() ? "沒有找到相關表情" : "輸入名稱搜尋已新增的表情")}
          </>
        )}
        {view.k === "fav" && grid(shown, "還沒有收藏的表情。在 + 裡點心形即可收藏")}
        {view.k === "group" && grid(shown, "這個分組是空的")}
        {view.k === "add" && (
          <div className="wx-sticker-manage">
            <input
              ref={file}
              type="file"
              aria-label="選擇表情圖片"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              hidden
              onChange={(e) => void pick(e.target.files)}
            />
            <button type="button" className="wx-sticker-import" onClick={() => file.current?.click()}>
              <ImagePlus size={16} /> 從裝置新增圖片（PNG/JPEG/WebP/GIF，≤5MB）
            </button>
            {pending.length > 0 && (
              <div className="wx-sticker-pending">
                <strong>預覽（{pending.length}）</strong>
                {pending.map((p, i) => (
                  <div key={i} className="wx-sticker-row">
                    <img src={p.data} alt="待匯入表情預覽" />
                    <input aria-label="表情名稱" value={p.name} onChange={(e) => setPending((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                    <input aria-label="表情分類" value={p.group} onChange={(e) => setPending((x) => x.map((y, j) => (j === i ? { ...y, group: e.target.value } : y)))} />
                    <button type="button" aria-label="移除預覽" onClick={() => setPending((x) => x.filter((_, j) => j !== i))}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="wx-sticker-confirm"
                  onClick={async () => {
                    try {
                      const g = pending[0]?.group.trim() || "預設";
                      await addStickers(pending, lib);
                      setPending([]);
                      await reload();
                      setView({ k: "group", g });
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "儲存失敗");
                    }
                  }}
                >
                  新增到表情
                </button>
              </div>
            )}
            {list.length > 0 && (
              <div className="stk-manage-head">
                <strong className="stk-manage-title">管理已新增（{list.length}）</strong>
                {list.some((s) => !s.desc?.trim()) && (
                  <button type="button" className="wx-sticker-import" disabled={batch} onClick={() => void recognizeAll()}>
                    {batch ? <Loader2 size={14} className="sf-spin" /> : <Sparkles size={14} />} 辨識全部未描述
                  </button>
                )}
              </div>
            )}
            {descError && <p className="wx-sticker-error" role="alert">{descError}</p>}
            {list.map((s) => (
              <div key={s.id} className="wx-sticker-row">
                <img src={s.data} alt={s.name} />
                <input aria-label={"重新命名" + s.name} defaultValue={s.name} onBlur={(e) => void updateSticker(s.id, { name: e.target.value }).then(reload)} />
                <input aria-label={"分類" + s.name} defaultValue={s.group} onBlur={(e) => void updateSticker(s.id, { group: e.target.value }).then(reload)} />
                <button type="button" aria-label={(s.favorite ? "取消收藏" : "收藏") + s.name} aria-pressed={!!s.favorite} onClick={() => void updateSticker(s.id, { favorite: !s.favorite }).then(reload)}>
                  <Heart size={14} fill={s.favorite ? "currentColor" : "none"} />
                </button>
                <button type="button" aria-label={"刪除表情" + s.name} onClick={() => void deleteSticker(s.id).then(reload)}>
                  <Trash2 size={14} />
                </button>
                <div className="stk-desc">
                  <input
                    aria-label={"描述/含義" + s.name}
                    placeholder="描述/含義（例如：開心地點頭同意）"
                    maxLength={80}
                    value={drafts[s.id] ?? s.desc ?? ""}
                    onChange={(e) => setDrafts((d) => ({ ...d, [s.id]: e.target.value }))}
                  />
                  <button type="button" aria-label={"AI 辨識" + s.name} disabled={!!busy[s.id] || batch} onClick={() => void recognize(s)}>
                    {busy[s.id] ? <Loader2 size={13} className="sf-spin" /> : <Sparkles size={13} />} {busy[s.id] ? "辨識中…" : "AI 辨識"}
                  </button>
                  <button
                    type="button"
                    aria-label={"儲存描述" + s.name}
                    disabled={drafts[s.id] === undefined || drafts[s.id] === (s.desc ?? "")}
                    onClick={() => void saveDesc(s.id, drafts[s.id] ?? "")}
                  >
                    儲存
                  </button>
                </div>
                {rowError[s.id] && <small className="wx-sticker-error" role="alert">{rowError[s.id]}</small>}
              </div>
            ))}
          </div>
        )}
      </div>
      <nav className="stk-bar" aria-label="表情分組">
        <button type="button" aria-label="搜尋表情" aria-pressed={view.k === "search"} onClick={() => setView({ k: "search" })}>
          <Search size={20} />
        </button>
        <button type="button" aria-label="收藏的表情" aria-pressed={view.k === "fav"} onClick={() => setView({ k: "fav" })}>
          <Heart size={20} />
        </button>
        <div className="stk-groups">
          {groups.map((g) => (
            <button type="button" key={g} aria-label={"表情分組" + g} title={g} aria-pressed={view.k === "group" && view.g === g} onClick={() => setView({ k: "group", g })}>
              <img src={list.find((s) => s.group === g)!.data} alt="" />
            </button>
          ))}
        </div>
        <button type="button" aria-label="新增表情" aria-pressed={view.k === "add"} onClick={() => setView({ k: "add" })}>
          {list.length ? <Settings2 size={19} /> : <Plus size={20} />}
        </button>
        <button type="button" aria-label="關閉表情面板" onClick={close}>
          <X size={18} />
        </button>
      </nav>
    </div>
  );
}
/** Renders a sticker chat message from its stored id (falls back if deleted). */
export function StickerImage({ id, name }: { id: string; name: string }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    getSticker(id)
      .then((s) => live && setSrc(s?.data ?? null))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [id]);
  if (src === undefined) return <span className="wx-sticker-msg">…</span>;
  return src ? (
    <img className="wx-sticker-msg" src={src} alt={name} />
  ) : (
    <span className="wx-sticker-msg missing">[表情已刪除]</span>
  );
}
