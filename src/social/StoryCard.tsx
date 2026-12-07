import { BookOpen } from "lucide-react";
import type { Work } from "../schema";
import { useSocial } from "./context";
/**
 * Glass main-story card on the home screen (widget type "story"). The main
 * area opens the original Messages app, where the storyline is synced; the
 * button asks the configured story API for the next app events.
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
  // The home pager captures the pointer for swipes; keep taps on the card.
  const keep = (e: React.PointerEvent<HTMLButtonElement>) =>
    e.currentTarget.setPointerCapture(e.pointerId);
  const unread = s ? Object.values(s.state.unread).reduce((a, b) => a + b, 0) : 0;
  const last = s?.state.log.at(-1);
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
        <span className="story-glass-eyebrow">主線劇情</span>
        <strong>{work.title}</strong>
        <small>
          {last
            ? last.text
            : unread
              ? `${unread} 條新動態`
              : "點選檢視主線訊息"}
        </small>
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
