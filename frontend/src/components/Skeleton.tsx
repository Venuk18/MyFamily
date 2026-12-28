export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="mf-skeleton-page" aria-busy="true" aria-label="Loading content">
      <div className="mf-skel mf-skel-title" />
      <div className="mf-skel mf-skel-subtitle" />
      <div className="mf-skeleton-grid">
        {Array.from({ length: cards }).map((_, idx) => (
          <div key={idx} className="mf-skel mf-skel-card" />
        ))}
      </div>
    </div>
  );
}

export function ChatListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="mf-skeleton-list" aria-busy="true" aria-label="Loading conversations">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="mf-skeleton-chat-row">
          <div className="mf-skel mf-skel-avatar" />
          <div className="mf-skeleton-chat-copy">
            <div className="mf-skel mf-skel-line-lg" />
            <div className="mf-skel mf-skel-line-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MessageListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="mf-skeleton-messages" aria-busy="true" aria-label="Loading messages">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className={`mf-skel mf-skel-bubble ${idx % 2 === 1 ? "mf-skel-bubble-out" : "mf-skel-bubble-in"}`}
        />
      ))}
    </div>
  );
}
