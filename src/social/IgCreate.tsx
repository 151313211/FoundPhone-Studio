import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { makeThumbnail, validateStickerFile } from "./stickers";
/** Instagram "+" create sheet: choose 帖子 or 快拍, add text and/or an image. */
export function IgCreateSheet({
  close,
  publish,
}: {
  close: () => void;
  publish: (kind: "post" | "story", body: string, media?: string) => void;
}) {
  const [kind, setKind] = useState<"post" | "story" | "">("");
  const [body, setBody] = useState("");
  const [media, setMedia] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="ig-create" role="dialog" aria-label="建立">
      <header>
        <button aria-label="關閉建立" onClick={close}>
          <X />
        </button>
        <b>{kind === "story" ? "新快拍" : kind === "post" ? "新帖子" : "建立"}</b>
        <span />
      </header>
      {!kind ? (
        <div className="ig-create-options">
          <button onClick={() => setKind("post")}>帖子</button>
          <button onClick={() => setKind("story")}>快拍</button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim() || media) publish(kind, body, media || undefined);
          }}
        >
          <div className={"ig-create-preview " + kind}>
            {media ? <img src={media} alt="已選圖片預覽" /> : null}
            {kind === "story" && body && <p>{body}</p>}
          </div>
          <input
            ref={file}
            type="file"
            hidden
            aria-label="選擇圖片"
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setError("");
                const type = await validateStickerFile(f);
                if (type === "image/gif") throw Error("快拍/帖子圖片請使用 PNG、JPEG 或 WebP");
                setMedia(await makeThumbnail(f, type, 720));
              } catch (err) {
                setError(err instanceof Error ? err.message : "圖片無效");
              }
            }}
          />
          <button type="button" className="ig-create-pick" onClick={() => file.current?.click()}>
            <ImagePlus size={16} /> {media ? "更換圖片" : "新增圖片"}
          </button>
          <textarea
            aria-label={kind === "story" ? "快拍文字" : "帖子說明"}
            placeholder={kind === "story" ? "新增文字…" : "寫說明…"}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          {error && <p className="sf-error" role="alert">{error}</p>}
          <small>僅儲存在本機模擬器，不會傳送到 Instagram</small>
          <button className="ig-create-share" disabled={!body.trim() && !media}>
            {kind === "story" ? "分享到快拍" : "分享"}
          </button>
        </form>
      )}
    </div>
  );
}
