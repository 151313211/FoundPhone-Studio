import { useState } from "react";
import { Smile } from "lucide-react";
import { useSocial } from "./context";
import { StickerPanel } from "./StickerPanel";
import { SocialComposer } from "./ui";
import { stickerText, type StickerLib } from "./stickers";
/** Chat input bar with the custom image-sticker keyboard (WeChat, LINE). */
export function StickerCompose({ app, thread, className = "skin-compose" }: { app: StickerLib; thread: string; className?: string }) {
  const social = useSocial();
  const [panel, setPanel] = useState(false);
  const [draft, setDraft] = useState("");
  if (!social) return null;
  return (
    <div className={`wx-player-compose sc-${app}`}>
      <SocialComposer
        app={app}
        thread={thread}
        value={draft}
        onChange={setDraft}
        className={className}
        extra={
          <button type="button" className="wx-emoji-toggle" aria-label="表情" aria-expanded={panel} onClick={() => setPanel(!panel)}>
            <Smile size={21} />
          </button>
        }
      />
      {panel && (
        <StickerPanel
          lib={app}
          close={() => setPanel(false)}
          onSticker={(st) => {
            void social.chat(app, thread, stickerText(st), st.id);
          }}
        />
      )}
    </div>
  );
}
