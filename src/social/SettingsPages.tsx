import { useState } from "react";
import { BookOpen, Check, ChevronRight, FileUp, Image as ImageIcon, Plug, Trash2 } from "lucide-react";
import { configured, loadAi, newProfileId, saveAi, testEndpoint, type AiConfig, type ApiProfile } from "./api";
import { useSocial } from "./context";
import { importWorldBook, readWorldBook, saveWorldBook, type WorldBook } from "./worldbook";
import {
  readWallpaper,
  saveCustomWallpaper,
  writeWallpaper,
  WALLPAPER_PRESETS,
  WALLPAPER_TYPES,
} from "./wallpaper";
export function WallpaperSettings({ workId }: { workId: string }) {
  const [choice, setChoice] = useState(() => readWallpaper(workId));
  const [error, setError] = useState("");
  const pick = (c: typeof choice) => {
    writeWallpaper(workId, c);
    setChoice(c);
  };
  return (
    <>
      <div className="settings-group wallpaper-picker">
        {WALLPAPER_PRESETS.map((w) => (
          <button
            key={w.id}
            className="settings-native-row"
            aria-pressed={choice.kind === "preset" && choice.preset === w.id}
            onClick={() => pick({ kind: "preset", preset: w.id })}
          >
            <span className={`wallpaper-swatch-soft wallpaper-soft-${w.id}`} />
            <span>{w.name}</span>
            {choice.kind === "preset" && choice.preset === w.id && <Check size={16} />}
          </button>
        ))}
        <button
          className="settings-native-row"
          aria-pressed={choice.kind === "work"}
          onClick={() => pick({ ...choice, kind: "work" })}
        >
          <span>作品原桌布</span>
          {choice.kind === "work" && <Check size={16} />}
        </button>
        <label className="settings-native-row">
          <span>從裝置選擇圖片…</span>
          {choice.kind === "custom" && <Check size={16} />}
          <input
            type="file"
            hidden
            aria-label="選擇牆紙圖片"
            accept={WALLPAPER_TYPES.join(",")}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setError("");
                await saveCustomWallpaper(workId, f);
                setChoice(readWallpaper(workId));
              } catch (err) {
                setError(err instanceof Error ? err.message : "儲存失敗");
              }
            }}
          />
        </label>
      </div>
      {error && <p className="settings-page-caption" role="alert">{error}</p>}
      <p className="settings-page-caption">牆紙只儲存在本瀏覽器，與劇情存檔分開。</p>
    </>
  );
}
export function WorldBookSettings({ workId }: { workId: string }) {
  const [book, setBook] = useState<WorldBook>(() => readWorldBook(workId));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    try {
      saveWorldBook(workId, book);
      setNotice("世界書已儲存；之後的 AI 主線與 NPC 回覆會使用這些內容。");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "儲存失敗");
      setNotice("");
    }
  };
  return (
    <div className="worldbook-settings">
      <p className="api-info">可匯入 JSON 劇本模板或 TXT 規則，亦可直接編輯。內容只保存在這個作品的瀏覽器資料中；匯入／儲存不會呼叫 AI。AI 請求時會把世界書作為背景約束附上。</p>
      <label className="worldbook-upload">
        <FileUp size={19} />
        <span>{book.fileName ? `目前檔案：${book.fileName} · 點此更換` : "匯入 JSON 或 TXT"}</span>
        <input
          type="file"
          accept=".json,.txt,application/json,text/plain"
          aria-label="匯入世界書 JSON 或 TXT"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const imported = await importWorldBook(file);
              setBook(imported);
              setError("");
              setNotice("已讀取檔案，請確認內容後按「儲存世界書」。");
            } catch (err) {
              setError(err instanceof Error ? err.message : "匯入失敗");
              setNotice("");
            }
            e.currentTarget.value = "";
          }}
        />
      </label>
      <label className="api-field">
        <span>世界書名稱</span>
        <input value={book.fileName} maxLength={200} placeholder="例如：主線世界觀" onChange={(e) => setBook({ ...book, fileName: e.target.value })} />
      </label>
      <label className="api-field">
        <span>世界書內容</span>
        <textarea aria-label="世界書內容" rows={12} maxLength={80_000} value={book.content} placeholder="輸入世界觀、人物規則、互動邊界、敘事限制……" onChange={(e) => setBook({ ...book, content: e.target.value })} />
        <small>{book.content.length.toLocaleString()} / 80,000 字元</small>
      </label>
      {error && <p className="api-info err" role="alert">{error}</p>}
      {notice && <p className="api-info ok" role="status">{notice}</p>}
      <div className="api-actions">
        <button className="api-pill primary" onClick={save}>儲存世界書</button>
        <button className="api-pill danger" onClick={() => {
          if (!window.confirm("清除目前作品的世界書？已儲存的原始作品與遊玩存檔不受影響。")) return;
          const blank = { fileName: "", content: "" };
          saveWorldBook(workId, blank);
          setBook(blank);
          setNotice("世界書已清除。");
          setError("");
        }}><Trash2 size={14} /> 清除</button>
      </div>
    </div>
  );
}

type Test = { s: "idle" } | { s: "busy" } | { s: "ok"; msg: string } | { s: "err"; msg: string };
function ProfileEditor({
  initial,
  isNew,
  save,
  close,
}: {
  initial: ApiProfile;
  isNew: boolean;
  save: (p: ApiProfile) => void;
  close: () => void;
}) {
  const [p, setP] = useState(initial);
  const [show, setShow] = useState(false);
  const [test, setTest] = useState<Test>({ s: "idle" });
  const field = (k: "name" | "baseUrl" | "model", label: string, ph: string, hint?: string) => (
    <label className="api-field">
      <span>{label}</span>
      <input aria-label={label} value={p[k]} placeholder={ph} autoCapitalize="off" onChange={(e) => setP({ ...p, [k]: e.target.value })} />
      {hint && <small>{hint}</small>}
    </label>
  );
  return (
    <div className="api-sheet" role="dialog" aria-label={isNew ? "新增 API 設定檔" : "編輯 API 設定檔"}>
      <header>
        <button className="api-pill" onClick={close}>取消</button>
        <strong>{isNew ? "新增 API 設定檔" : "編輯 API 設定檔"}</strong>
        <span />
      </header>
      {field("name", "名稱", "我的 API")}
      {field("baseUrl", "API Base URL／端點", "https://…/v1", "OpenAI 相容，會呼叫 /chat/completions")}
      <label className="api-field">
        <span>API Key</span>
        <div className="api-key-row">
          <input aria-label="API Key" type={show ? "text" : "password"} autoComplete="new-password" value={p.apiKey} placeholder="貼上金鑰" onChange={(e) => setP({ ...p, apiKey: e.target.value })} />
          <button type="button" className="api-pill" onClick={() => setShow(!show)}>{show ? "隱藏" : "顯示"}</button>
          <button type="button" className="api-pill" onClick={() => setP({ ...p, apiKey: "" })}>清除</button>
        </div>
      </label>
      {field("model", "模型名稱", "model-name")}
      {test.s === "busy" && <p className="api-info">連線中…</p>}
      {test.s === "ok" && <p className="api-info ok">{test.msg}</p>}
      {test.s === "err" && <p className="api-info err" role="alert">連線失敗：{test.msg}</p>}
      <div className="api-actions">
        <button
          className="api-pill"
          disabled={test.s === "busy"}
          onClick={async () => {
            if (!configured(p)) return setTest({ s: "err", msg: "請先填寫有效的網址與模型" });
            setTest({ s: "busy" });
            try {
              const r = await testEndpoint(p);
              setTest({ s: "ok", msg: "連線成功，模型回應：" + r.slice(0, 80) });
            } catch (e) {
              setTest({ s: "err", msg: e instanceof Error ? e.message : "未知錯誤" });
            }
          }}
        >
          測試連線
        </button>
        <button className="api-pill primary" onClick={() => save({ ...p, name: p.name.trim() || "未命名" })}>
          儲存
        </button>
      </div>
    </div>
  );
}
export function AiSettings() {
  const social = useSocial();
  const [cfg, setCfg] = useState(loadAi);
  const [edit, setEdit] = useState<{ p: ApiProfile; isNew: boolean } | null>(null);
  const put = (c: AiConfig) => {
    saveAi(c);
    setCfg(c);
    social?.reloadAi();
  };
  const sel = (v: string) => (v === "" ? null : v);
  const select = (label: string, key: "story" | "message") => (
    <label className="api-field">
      <span>{label}</span>
      <select aria-label={label} value={cfg.assignments[key] ?? ""} onChange={(e) => put({ ...cfg, assignments: { ...cfg.assignments, [key]: sel(e.target.value) } })}>
        <option value="">（未指定）</option>
        {cfg.profiles.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="api-settings">
      <p className="api-warn">
        <b>安全提醒：</b>本專案是純瀏覽器端應用，API Key 只會存在這個瀏覽器的 localStorage（以明文儲存），並由瀏覽器直接送往你設定的端點。這<b>不是</b>伺服器端的安全保管；請勿在共用電腦使用，並建議使用額度受限的金鑰。金鑰不會寫入存檔或作品。
      </p>
      <h3>用途指派</h3>
      {select("主線劇情 API（產生主線劇情、推進故事）", "story")}
      {select("訊息回覆 API（玩家在聊天中傳送後生成角色回覆）", "message")}
      <label className="api-check">
        <input type="checkbox" aria-label="訊息 API 未指定時改用主線 API" checked={cfg.messageFallbackToStory} onChange={(e) => put({ ...cfg, messageFallbackToStory: e.target.checked })} />
        <span>訊息 API 未指定時，明確改用「主線 API」作為備援（未勾選時會提示你設定，不會默默使用其他 API）</span>
      </label>
      <div className="api-list-head">
        <h3>API 設定檔（{cfg.profiles.length}）</h3>
        <button className="api-pill" onClick={() => setEdit({ p: { id: newProfileId(), name: "", baseUrl: "", apiKey: "", model: "" }, isNew: true })}>
          ＋ 新增
        </button>
      </div>
      {!cfg.profiles.length && <p className="api-info">還沒有設定檔。新增後再指派給上方用途。</p>}
      {cfg.profiles.map((p) => (
        <div className="api-card" key={p.id} data-testid="api-profile">
          <div className="api-card-head">
            <b>{p.name}</b>
            <span>
              {cfg.assignments.story === p.id && <i className="badge story">主線</i>}
              {cfg.assignments.message === p.id && <i className="badge msg">訊息</i>}
            </span>
          </div>
          <small>
            {p.baseUrl || "（未填網址）"} · {p.model || "（未填模型）"} · Key {p.apiKey ? "已設定" : "未設定"}
          </small>
          <div className="api-actions">
            <button className="api-pill" onClick={() => setEdit({ p: { ...p }, isNew: false })}>編輯／測試</button>
            <button
              className="api-pill danger"
              onClick={() => {
                if (!window.confirm(`刪除 API 設定檔「${p.name}」？（其 API Key 也會一併從本機移除）`)) return;
                put({
                  ...cfg,
                  profiles: cfg.profiles.filter((x) => x.id !== p.id),
                  assignments: {
                    story: cfg.assignments.story === p.id ? null : cfg.assignments.story,
                    message: cfg.assignments.message === p.id ? null : cfg.assignments.message,
                  },
                });
              }}
            >
              刪除
            </button>
          </div>
        </div>
      ))}
      {edit && (
        <ProfileEditor
          initial={edit.p}
          isNew={edit.isNew}
          close={() => setEdit(null)}
          save={(p) => {
            const exists = cfg.profiles.some((x) => x.id === p.id);
            put({ ...cfg, profiles: exists ? cfg.profiles.map((x) => (x.id === p.id ? p : x)) : [...cfg.profiles, p] });
            setEdit(null);
          }}
        />
      )}
    </div>
  );
}
/** 模拟器设定 menu: API, wallpaper, data & privacy (no world book in this project). */
export function SimulatorMenu({ push }: { push: (page: string) => void }) {
  const rows: [string, string, string][] = [
    ["世界書", "匯入 JSON／TXT，為 AI 提供背景與互動約束", ""],
    ["API 設定", "多組設定檔、主線／訊息用途指派", ""],
    ["牆紙", "更換、預覽與恢復預設牆紙", ""],
  ];
  return (
    <div className="sim-menu">
      {rows.map(([name, sub]) => (
        <button key={name} className="sim-menu-row" onClick={() => push(name)}>
          <span className={"sim-menu-glyph g-" + name}>{name === "API 設定" ? <Plug size={18} /> : name === "牆紙" ? <ImageIcon size={18} /> : <BookOpen size={18} />}</span>
          <span>
            <strong>{name}</strong>
            <small>{sub}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  );
}
export function DataPrivacy() {
  return (
    <div className="api-settings">
      <p className="api-info">所有內容只儲存在這臺裝置的瀏覽器裡，不會上傳。</p>
      <ul className="privacy-list">
        <li><b>劇情存檔</b>（含本地帖子、聊天、群聊、未讀與互動記錄）：IndexedDB「foundphone-studio」，每個作品獨立。</li>
        <li><b>自定義表情包</b>：IndexedDB「foundphone-stickers」，微信與 LINE 分組儲存。</li>
        <li><b>牆紙圖片</b>：IndexedDB「foundphone-appearance」；牆紙選擇存於 localStorage。</li>
        <li><b>API 設定檔與金鑰</b>：localStorage（明文），只在呼叫你設定的端點時傳送。</li>
        <li>清除瀏覽器網站資料會刪除以上全部內容。</li>
      </ul>
    </div>
  );
}
