import { useState, type FormEvent } from "react";
import {
  Bookmark,
  Heart,
  Loader2,
  MessageCircle,
  Pencil,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { GROUP_APPS, SOCIAL_APPS, feedOf, groupOf, isSocialApp, type SocialAppId } from "./model";
import { useSocial } from "./context";
import { chatEndpoint } from "./api";
import "./social.css";
/** Per-app wording so each original UI keeps its own vocabulary. */
const WORDS: Record<SocialAppId, { like: string; fav: string; reply: string; publish: string }> = {
  wechat: { like: "贊", fav: "收藏", reply: "評論", publish: "發表" },
  douyin: { like: "喜歡", fav: "收藏", reply: "評論", publish: "發佈" },
  qq: { like: "贊", fav: "收藏", reply: "評論", publish: "發表" },
  weibo: { like: "贊", fav: "收藏", reply: "評論", publish: "傳送" },
  bilibili: { like: "點贊", fav: "收藏", reply: "評論", publish: "發佈" },
  instagram: { like: "贊", fav: "收藏", reply: "評論", publish: "分享" },
  tiktok: { like: "Like", fav: "Save", reply: "Comment", publish: "Post" },
  discord: { like: "反應", fav: "標註", reply: "回覆", publish: "傳送" },
  youtube: { like: "頂", fav: "儲存", reply: "回覆", publish: "發佈" },
  line: { like: "表情", fav: "收藏", reply: "留言", publish: "發文" },
  facebook: { like: "贊", fav: "收藏", reply: "評論", publish: "發帖" },
  messenger: { like: "贊", fav: "收藏", reply: "回覆", publish: "分享" },
  threads: { like: "贊", fav: "收藏", reply: "回覆", publish: "發佈" },
  twitter: { like: "喜歡", fav: "收藏", reply: "回覆", publish: "發佈" },
};
function Status({ k }: { k: string }) {
  const s = useSocial();
  if (!s) return null;
  if (s.generating[k])
    return (
      <p className="sf-status" role="status">
        <Loader2 size={13} className="sf-spin" /> 正在生成…
      </p>
    );
  return s.errors[k] ? (
    <p className="sf-error" role="alert">
      {s.errors[k]}
      {!chatEndpoint(s.ai) && (
        <button type="button" onClick={s.openSettings}>
          前往設定
        </button>
      )}
    </p>
  ) : null;
}
/**
 * Local posts (player + story events) rendered inside an original app screen.
 * Supports publish, edit/delete own, comment/reply, like and favorite.
 */
export function SocialFeed({ app, compose = true }: { app: string; compose?: boolean }) {
  const s = useSocial();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState("");
  const [editText, setEditText] = useState("");
  const [replyTo, setReplyTo] = useState<Record<string, string>>({});
  const [replies, setReplies] = useState<Record<string, string>>({});
  if (!s || !isSocialApp(app)) return null;
  const words = WORDS[app],
    label = SOCIAL_APPS[app].post;
  const posts = feedOf(s.state, app).slice().reverse();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    s.post(app, draft);
    setDraft("");
  };
  return (
    <section className={`social-feed sf-${app}`} aria-label={`本地${label}`}>
      {compose && (
        <form className="sf-compose" onSubmit={submit}>
          <textarea
            aria-label={`發佈${label}`}
            placeholder={`寫${label}…（僅儲存在本機模擬器）`}
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button disabled={!draft.trim()}>{words.publish}</button>
        </form>
      )}
      {posts.map((p) => {
        const r = s.state.reactions[p.id] ?? {};
        const comments = s.state.comments.filter((c) => c.targetId === p.id);
        return (
          <article className="sf-post" key={p.id} data-post-id={p.id} data-source={p.source}>
            <header>
              <span className="sf-avatar">{p.author.slice(0, 1)}</span>
              <span>
                <strong>{p.author}</strong>
                <small>
                  {p.time}
                  {p.edited ? " · 已編輯" : ""}
                </small>
              </span>
              {p.own && (
                <span className="sf-own-tools">
                  <button
                    type="button"
                    aria-label={`編輯${label}`}
                    onClick={() => {
                      setEditing(p.id);
                      setEditText(p.body);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button type="button" aria-label={`刪除${label}`} onClick={() => s.remove(p.id)}>
                    <Trash2 size={14} />
                  </button>
                </span>
              )}
            </header>
            {editing === p.id ? (
              <form
                className="sf-edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  s.edit(p.id, editText);
                  setEditing("");
                }}
              >
                <textarea aria-label={`編輯${label}內容`} value={editText} onChange={(e) => setEditText(e.target.value)} />
                <button disabled={!editText.trim()}>儲存</button>
                <button type="button" onClick={() => setEditing("")}>
                  取消
                </button>
              </form>
            ) : (
              <>
                {p.media && <img className="sf-media" src={p.media} alt="帖子圖片" />}
                {p.body && <p className="sf-body">{p.body}</p>}
              </>
            )}
            <div className="sf-actions">
              <button
                type="button"
                aria-label={`${words.like}：${p.body.slice(0, 20)}`}
                aria-pressed={!!r.liked}
                onClick={() => s.react(app, p.id, "liked", p.body)}
              >
                <Heart size={15} fill={r.liked ? "currentColor" : "none"} />
                {words.like} {s.state.reactionCounts[p.id] ? s.state.reactionCounts[p.id] : ""}
              </button>
              <button
                type="button"
                aria-label={`${words.reply}：${p.body.slice(0, 20)}`}
                onClick={() => setReplyTo((x) => ({ ...x, [p.id]: x[p.id] ?? "" }))}
              >
                <MessageCircle size={15} />
                {words.reply} {comments.length || ""}
              </button>
              <button
                type="button"
                aria-label={`${words.fav}：${p.body.slice(0, 20)}`}
                aria-pressed={!!r.favorite}
                onClick={() => s.react(app, p.id, "favorite", p.body)}
              >
                <Bookmark size={15} fill={r.favorite ? "currentColor" : "none"} />
                {words.fav}
              </button>
            </div>
            {comments.length > 0 && (
              <ul className="sf-comments">
                {comments.map((c) => (
                  <li key={c.id}>
                    <b>{c.author}</b>：{c.body}
                    {!c.own && (
                      <button
                        type="button"
                        aria-label={`回覆${c.author}`}
                        onClick={() => setReplyTo((x) => ({ ...x, [p.id]: c.author }))}
                      >
                        回覆
                      </button>
                    )}
                    {c.own && (
                      <button type="button" aria-label="刪除評論" onClick={() => s.removeComment(c.id)}>
                        刪除
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {replyTo[p.id] !== undefined && (
              <form
                className="sf-reply"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = replies[p.id]?.trim();
                  if (!text) return;
                  s.comment(app, p.id, replyTo[p.id] ? `回覆 ${replyTo[p.id]}：${text}` : text);
                  setReplies((x) => ({ ...x, [p.id]: "" }));
                }}
              >
                <input
                  aria-label={`${words.reply}內容`}
                  placeholder={replyTo[p.id] ? `回覆 ${replyTo[p.id]}` : `${words.reply}…`}
                  value={replies[p.id] ?? ""}
                  onChange={(e) => setReplies((x) => ({ ...x, [p.id]: e.target.value }))}
                />
                <button aria-label={`傳送${words.reply}`} disabled={!replies[p.id]?.trim()}>
                  <Send size={14} />
                </button>
              </form>
            )}
          </article>
        );
      })}
      {!posts.length && <p className="sf-empty">還沒有本地{label}</p>}
    </section>
  );
}
/** Message input for native chat apps; replaces the read-only composer when playing. */
export function SocialComposer({
  app,
  thread,
  className = "",
  extra,
  value,
  onChange,
}: {
  app: string;
  thread: string;
  className?: string;
  extra?: React.ReactNode;
  value?: string;
  onChange?: (v: string) => void;
}) {
  const s = useSocial();
  const [own, setOwn] = useState("");
  const draft = value ?? own,
    setDraft = onChange ?? setOwn;
  if (!s || !isSocialApp(app) || !thread) return null;
  const key = `chat:${app}:${thread}`;
  const busy = !!s.generating[key];
  return (
    <div className={`sf-chat-compose ${className}`}>
      <Status k={key} />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft.trim() || busy) return;
          const ok = await s.chat(app, thread, draft);
          if (ok) setDraft("");
        }}
      >
        {extra}
        <input
          aria-label={`給${thread}發訊息`}
          placeholder="發訊息"
          value={draft}
          maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button aria-label="傳送訊息" disabled={!draft.trim() || busy}>
          {busy ? <Loader2 size={16} className="sf-spin" /> : <Send size={16} />}
        </button>
      </form>
    </div>
  );
}
/** Create a local group chat: name + members picked from the story's characters. */
export function NewGroup({ app, onThread }: { app: string; onThread: (t: string) => void }) {
  const s = useSocial();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  if (!s || !isSocialApp(app) || !GROUP_APPS.includes(app)) return null;
  const people = [...new Set([...s.contacts(app), ...picked])];
  const taken = !!groupOf(s.state, app, name.trim());
  if (!open)
    return (
      <button type="button" className="sf-new-group-open" onClick={() => setOpen(true)}>
        <Users size={15} /> 發起群聊
      </button>
    );
  return (
    <form
      className="sf-new-group"
      aria-label="發起群聊"
      onSubmit={(e) => {
        e.preventDefault();
        const n = name.trim().slice(0, 60);
        if (!n || !picked.length || taken) return;
        s.createGroup(app, n, picked);
        setOpen(false);
        setName("");
        setPicked([]);
        onThread(n);
      }}
    >
      <strong>發起群聊</strong>
      <input aria-label="群聊名稱" placeholder="群聊名稱" value={name} onChange={(e) => setName(e.target.value)} />
      {taken && <small className="sf-error">已有同名群聊</small>}
      <div className="sf-members" role="group" aria-label="選擇成員">
        {people.map((m) => (
          <label key={m}>
            <input type="checkbox" checked={picked.includes(m)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, m] : x.filter((y) => y !== m)))} />
            {m}
          </label>
        ))}
        {!people.length && <small>還沒有可選的聯絡人，可在下方手動新增</small>}
      </div>
      <div className="sf-member-add">
        <input aria-label="新增成員名稱" placeholder="手動新增成員" value={extra} onChange={(e) => setExtra(e.target.value)} />
        <button
          type="button"
          disabled={!extra.trim()}
          onClick={() => {
            const m = extra.trim().slice(0, 40);
            if (m && !picked.includes(m)) setPicked([...picked, m]);
            setExtra("");
          }}
        >
          新增
        </button>
      </div>
      <div className="sf-group-actions">
        <button type="button" onClick={() => setOpen(false)}>取消</button>
        <button disabled={!name.trim() || !picked.length || taken}>建立（{picked.length}人）</button>
      </div>
    </form>
  );
}
/** Start a new local conversation from a native app's chat list. */
export function NewThread({ app, onThread, placeholder = "聯絡人名稱" }: { app: string; onThread: (t: string) => void; placeholder?: string }) {
  const s = useSocial();
  const [name, setName] = useState("");
  if (!s || !isSocialApp(app)) return null;
  return (
    <form
      className="sf-new-thread"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onThread(name.trim().slice(0, 60));
        setName("");
      }}
    >
      <input aria-label="新建本地聊天" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      <button disabled={!name.trim()}>發起聊天</button>
    </form>
  );
}
/**
 * For apps whose original UI has no DM thread view: a chat room inside the
 * app, clearly labelled as a local simulator chat.
 */
export function LocalChatRoom({ app, title }: { app: string; title?: string }) {
  const s = useSocial();
  const [thread, setThread] = useState("");
  if (!s || !isSocialApp(app)) return null;
  const chats = s.state.chats.filter((c) => c.app === app);
  const threads = [...new Set(chats.map((c) => c.thread))];
  const label = title ?? SOCIAL_APPS[app].chat;
  return (
    <section className={`sf-room sf-${app}`} aria-label={`本地模擬聊天：${label}`}>
      <h4>
        {label}
        <small>本地模擬器聊天 · 不會傳送到真實平臺</small>
      </h4>
      {thread ? (
        <>
          <button type="button" className="sf-room-back" onClick={() => setThread("")}>
            ‹ {thread}
          </button>
          <div className="sf-room-log">
            {chats
              .filter((c) => c.thread === thread)
              .map((c) => (
                <p key={c.id} className={c.own ? "own" : ""}>
                  <b>{c.own ? "我" : c.author}</b>
                  {c.body}
                </p>
              ))}
          </div>
          <SocialComposer app={app} thread={thread} />
        </>
      ) : (
        <>
          {threads.map((t) => (
            <button type="button" className="sf-room-thread" key={t} onClick={() => setThread(t)}>
              <b>{t}</b>
              <small>{chats.filter((c) => c.thread === t).at(-1)?.body}</small>
            </button>
          ))}
          <NewThread app={app} onThread={setThread} />
        </>
      )}
    </section>
  );
}
