import { LookEntryOverlay, type LookEntryData } from '../looks/LookEntryOverlay';

export interface RoomRoyalEntryData {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  title: string | null;
  level: number;
  royalId: string | null;
  vipTier?: number;
  entry: {
    name: string;
    slug: string | null;
    design: string | null;
    kind: string;
    imageUrl: string | null;
    videoUrl?: string | null;
    videoPosterUrl?: string | null;
    videoDurationSeconds?: number;
    videoLoop?: boolean;
    videoSound?: boolean;
  };
}

/**
 * «الدخولية الملكية»: the full-screen animation every member of the room sees
 * when a member with an equipped entry walks in. It plays a real video when the
 * entry is a video, never touches the mic, the chat or the music, and removes
 * itself when it ends (or immediately if the file fails).
 */
export function RoomRoyalEntry({
  data,
  onDone,
}: {
  data: RoomRoyalEntryData;
  onDone: () => void;
}) {
  return <LookEntryOverlay data={data as LookEntryData} onDone={onDone} variant="room" />;
}
