import { useEffect } from 'react';
import { EntryBanner } from '../Cosmetics';

export interface RoomRoyalEntryData {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  title: string | null;
  level: number;
  royalId: string | null;
  entry: {
    name: string;
    slug: string | null;
    design: string | null;
    kind: string;
    imageUrl: string | null;
  };
}

/**
 * «الدخولية الملكية»: the animation every member of the room sees when a
 * member with an equipped entry walks in. It is drawn over the stage and never
 * touches the mic, the chat or the music; it removes itself after a few seconds.
 */
export function RoomRoyalEntry({
  data,
  onDone,
}: {
  data: RoomRoyalEntryData;
  onDone: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, 6000);
    return () => clearTimeout(timer);
    // A new entrant replaces the overlay and restarts its timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.userId, data.entry.slug]);

  return (
    <div className="room-royal-entry" role="status" aria-live="polite">
      <div className="room-royal-entry-badge">
        <span className="room-royal-entry-level">LV {data.level}</span>
        {data.royalId ? (
          <span className="room-royal-entry-id" dir="ltr">
            #{data.royalId}
          </span>
        ) : null}
      </div>
      <EntryBanner
        cosmetic={{
          id: data.entry.slug ?? data.userId,
          design: data.entry.design,
          kind: data.entry.kind,
          imageUrl: data.entry.imageUrl,
          rarity: 'legendary',
        }}
        name={data.displayName}
        label={data.title}
      />
      <span className="room-royal-entry-caption">{data.entry.name}</span>
    </div>
  );
}
