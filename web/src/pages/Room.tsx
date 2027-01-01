import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useRealtime } from '../lib/realtime';
import { Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { giftBarsHidden, setGiftBarsHidden, useGiftBarsHidden } from '../lib/giftBars';
import { writeSavedMusicRoom } from '../lib/savedRoom';
import { isNative } from '../lib/native';
import {
  RoomGiftSheet,
  type RepeatGiftInfo,
  type RoomMessageData,
} from '../components/RoomGiftSheet';
import { GiftRepeatBar } from '../components/GiftRepeatBar';
import { LuckyGiftOverlay, type LuckyGiftSpin } from '../components/room/LuckyGiftOverlay';
import { DailyGiftFab } from '../components/room/DailyGiftFab';
import { EntryBanner } from '../components/Cosmetics';
import { RoomRoyalEntry, type RoomRoyalEntryData } from '../components/room/RoomRoyalEntry';
import { LookEntryOverlay } from '../components/looks/LookEntryOverlay';
import { VipEntryBanner } from '../components/ProgressionBadges';
import { ADMIN_BADGE_BY_RANK, isAdminDesign } from '../components/AdminRoyal';
import { RoomBackdrop } from '../components/room/RoomBackdrop';
import { RoomHeader } from '../components/room/RoomHeader';
import { RoomBottomBar } from '../components/room/RoomBottomBar';
import { MicSeat, type RoomMic } from '../components/room/MicSeat';
import { RoomMembersPanel, type PresenceUser } from '../components/room/RoomMembersPanel';
import { RoomInvitePanel } from '../components/room/RoomInvitePanel';
import { RoomSettingsPanel, type RoomSettingsPatch } from '../components/room/RoomSettingsPanel';
import { RoomIdentitySheet, type RoomIdentityPatch } from '../components/room/RoomIdentitySheet';
import { RoomMusicPanel, type RoomMusicTrack } from '../components/room/RoomMusicPanel';
import { YouTubeWatch } from '../components/youtube/YouTubeWatch';
import { YouTubeIcon } from '../components/youtube/YouTubeIcon';
import { RoomYouTubeStage, type RoomWatch } from '../components/room/RoomYouTubeStage';
import { RoomToolsSheet, type RoomTool } from '../components/room/RoomTopTools';
import { RoomPeopleStrip } from '../components/room/RoomPeopleStrip';
import { RoomSideRail } from '../components/room/RoomSideRail';
import { RoomStageChat } from '../components/room/RoomStageChat';
import { RoomPeopleSheet } from '../components/room/RoomPeopleSheet';
import { RoomMuteDialog } from '../components/room/RoomMuteDialog';
import { RoomNoticeBoard } from '../components/room/RoomNoticeBoard';
import { RoomGamesSheet } from '../components/room/RoomGamesSheet';
import { RoomBilliards } from '../components/room/RoomBilliards';
import { RoomBetGames } from '../components/room/RoomBetGames';
import { RoomChatPanel } from '../components/room/RoomChatPanel';
import { RoomCup, type CupSummary } from '../components/room/RoomCup';
import { RoomFramesSheet, type WornFrame } from '../components/room/RoomFramesSheet';
import { RoomProPanel } from '../components/room/RoomProPanel';
import { RoomStoreSheet } from '../components/room/RoomStoreSheet';
import { MicSlotsSheet } from '../components/room/MicSlotsSheet';
import { MicLayoutEditor } from '../components/room/MicLayoutEditor';
import { RoomBettingGames } from '../components/room/RoomBettingGames';
import { RoomSeatsUnlock } from '../components/room/RoomSeatsUnlock';
import type {
  RoomCapacity,
  RoomData,
  RoomMemberEntry,
  RoomPeopleData,
  RoomPerson,
  RoomStaff,
  RoomStoreData,
} from '../components/room/types';
import { useRoomVoice } from '../lib/roomVoice';
import { useVoiceModeration, voiceModerationSupported } from '../lib/voiceModeration';
import {
  RoomGiftAnnouncement,
  type GiftAnnouncement,
} from '../components/room/RoomGiftAnnouncement';
import { RoomGiftMarquee } from '../components/room/RoomGiftMarquee';
import { UserProfileCard } from '../components/profile/UserProfileCard';
import { UserProfileScreen } from '../components/profile/UserProfileScreen';

type Panel = 'chat' | 'members' | 'invite' | 'settings' | 'music' | 'identity' | 'youtube' | null;

/** A worn frame plus the local moment it disappears (server time converted once). */
type LiveFrame = WornFrame & { endsAt: number };

export default function Room() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const { me } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { on, onCoalesced, send, connected } = useRealtime();
  // «المزيد» → إعلانات الهدايا: this member's own switch for the gift strips.
  const giftBarsOff = useGiftBarsHidden();

  const [room, setRoom] = useState<RoomData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyMic, setBusyMic] = useState<string | null>(null);
  const [micPrompt, setMicPrompt] = useState<{
    kind: 'take' | 'leave' | 'switch' | 'unlock';
    mic: RoomMic;
    from?: number;
  } | null>(null);
  const [joinPrompt, setJoinPrompt] = useState<RoomMic | null>(null);
  const [messages, setMessages] = useState<RoomMessageData[]>([]);
  const [sending, setSending] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftTab, setGiftTab] = useState<'gifts' | 'daily'>('gifts');
  const [giftTarget, setGiftTarget] = useState<string | null>(null);
  const [framesOpen, setFramesOpen] = useState(false);
  const [frames, setFrames] = useState<Record<string, LiveFrame>>({});
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [fullProfileId, setFullProfileId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<GiftAnnouncement | null>(null);
  const [repeatGift, setRepeatGift] = useState<RepeatGiftInfo | null>(null);
  const [luckySpin, setLuckySpin] = useState<LuckyGiftSpin | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  // «غرفة المشاهدة»: the one video the whole room watches together.
  const [watch, setWatch] = useState<RoomWatch | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  // «الغرفة الاحترافية»: المقاعد والطلبات والتصويت والفعاليات والصلاحيات والإحصائيات.
  const [proOpen, setProOpen] = useState(false);
  // «كأس الغرفة» lives in the header; its sheet and diamond total are shared here.
  const [cupOpen, setCupOpen] = useState(false);
  const [cupDiamonds, setCupDiamonds] = useState<number | null>(null);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [billiardsOpen, setBilliardsOpen] = useState(false);
  /** «ألعاب الرهان» بالذهب — مكينة الحظ · روليت الحظ · الصاروخ، تُلعب داخل الغرفة. */
  const [betGamesOpen, setBetGamesOpen] = useState(false);
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  // «الأعضاء الخمسة + قائمة العين»: the real entry order from the server.
  const [people, setPeople] = useState<RoomPeopleData | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [muteTarget, setMuteTarget] = useState<RoomPerson | null>(null);
  const [muteBusy, setMuteBusy] = useState(false);
  const [members, setMembers] = useState<RoomMemberEntry[]>([]);
  const [memberBusy, setMemberBusy] = useState(false);
  const [micsOpen, setMicsOpen] = useState(false);
  /** «تحرير ترتيب المايكات» — the administration's live stage editor. */
  const [micEditorOpen, setMicEditorOpen] = useState(false);
  const [seatsUnlock, setSeatsUnlock] = useState<{ slots: number; level: number } | null>(null);
  const [storeOpen, setStoreOpen] = useState(false);
  const [bettingOpen, setBettingOpen] = useState(false);
  /** Which betting game the room's games grid opened (null = the games grid). */
  const [bettingGame, setBettingGame] = useState<string | null>(null);
  const [storeData, setStoreData] = useState<RoomStoreData | null>(null);
  const [storeLoading, setStoreLoading] = useState(false);
  const [busyTier, setBusyTier] = useState<string | null>(null);
  const [forcedMute, setForcedMute] = useState(0);
  const [musicMuted, setMusicMuted] = useState(false);
  /**
   * The song a manager just pressed. It starts on this device the moment of the tap, while the
   * server request that tells the rest of the room is still on its way.
   */
  const [pendingMusic, setPendingMusic] = useState<{ url: string; position: number } | null>(null);
  /** Pressing the top back arrow asks first: leave the room or stay in it. */
  const [leaveAsk, setLeaveAsk] = useState(false);
  const announcementRef = useRef<GiftAnnouncement | null>(null);
  const announcementQueue = useRef<GiftAnnouncement[]>([]);
  const luckyQueue = useRef<LuckyGiftSpin[]>([]);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const entryShown = useRef(false);
  const [showEntry, setShowEntry] = useState(false);
  /** A royal entry animation another member just played on walking in. */
  const [royalEntry, setRoyalEntry] = useState<RoomRoyalEntryData | null>(null);
  const [safetyMonitor, setSafetyMonitor] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  const entryCosmetic = me?.cosmetics?.entry ?? null;
  const myMic = room?.mics.find((mic) => mic.mine) ?? null;
  /** Seat of the profile currently open, so every mic member can be sent a frame. */
  const profileMic = profileUserId
    ? (room?.mics.find((mic) => mic.user?.id === profileUserId) ?? null)
    : null;
  /** Staff powers on someone else's seat live in that member's profile card. */
  const seatStaffActions =
    Boolean(profileMic?.user) && profileUserId !== me?.user.id && Boolean(room?.canModerate);
  /** The opened profile's entry in the room list (carries the room mute state). */
  const profilePerson = profileUserId
    ? [...(people?.featured ?? []), ...(people?.others ?? [])].find(
        (person) => person.id === profileUserId
      ) ?? null
    : null;
  const speakerIds = useMemo(
    () => room?.mics.filter((mic) => mic.user).map((mic) => mic.user!.id) ?? [],
    [room]
  );
  const voice = useRoomVoice({
    roomId: id,
    meId: me?.user.id ?? null,
    micOn: Boolean(myMic),
    speakerIds,
    forcedMute,
  });

  // Opt-in voice safety monitor: transcribes only while the user enables it.
  useVoiceModeration({
    roomId: id,
    enabled: safetyMonitor && Boolean(myMic) && !myMic?.muted,
    onFlagged: (reason) => {
      setSafetyMonitor(false);
      toast.push(reason || 'تم كتم المايك بواسطة نظام الحماية', 'error');
    },
  });

  const handleCupSummary = useCallback((summary: CupSummary | null) => {
    setCupDiamonds(summary ? summary.diamondsSpent : null);
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${id}`);
      setRoom(response.room);
      // The server sends the real time left, so a rejoin never shows a dead frame.
      const now = Date.now();
      const live: Record<string, LiveFrame> = {};
      for (const frame of response.room.frames ?? []) {
        const remaining = Number(frame.remainingMs);
        if (remaining > 0) live[frame.userId] = { ...frame, endsAt: now + remaining };
      }
      setFrames(live);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // The five-member strip: real entry order, so it always comes from the server.
  const loadPeople = useCallback(async () => {
    try {
      setPeople(await api<RoomPeopleData>(`/rooms/${id}/people`));
    } catch {
      /* presence events retry; the strip keeps its last state */
    }
  }, [id]);

  useEffect(() => {
    void loadPeople();
  }, [loadPeople]);

  // Join/leave, mute changes and the mute log all refresh the strip at once.
  useEffect(() => {
    const offPresence = onCoalesced(
      'room:presence',
      (data) => {
        if (data.roomId === id) void loadPeople();
      },
      400
    );
    const offPeople = on('room_people', (data) => {
      if (data.roomId === id) void loadPeople();
    });
    const offMute = on('room_mute', (data) => {
      if (data.roomId !== id) return;
      void loadPeople();
      setMuteTarget(null);
    });
    const offMutedMe = on('room_muted_you', () => {
      toast.push('تم كتمك في الغرفة من قبل الإدارة — لا يمكنك التفاعل حتى يُلغى الكتم', 'error');
      setForcedMute((value) => value + 1);
    });
    const offUnmutedMe = on('room_unmuted_you', () => {
      toast.push('تم إلغاء الكتم عنك — عادت صلاحياتك في الغرفة', 'success');
    });
    return () => {
      offPresence();
      offPeople();
      offMute();
      offMutedMe();
      offUnmutedMe();
    };
  }, [on, onCoalesced, id, loadPeople, toast]);



  useEffect(() => {
    api<{ messages: RoomMessageData[] }>(`/rooms/${id}/messages`)
      .then((response) => setMessages(response.messages))
      .catch((error: Error) => toast.push(error.message, 'error'));
  }, [id, toast]);

  // Play the equipped room-entry animation once per visit. The official admin
  // emblem is not shown inside rooms.
  useEffect(() => {
    if (!room || entryShown.current) return;
    if (isAdminDesign(entryCosmetic?.design)) {
      entryShown.current = true;
      return;
    }
    if (!entryCosmetic && !me?.vip) return;
    entryShown.current = true;
    setShowEntry(true);
    // The overlay dismisses itself when the video ends (or after its duration).
  }, [room, entryCosmetic, me?.vip]);

  /** Puts a freshly gifted frame around its recipient's avatar. */
  const applyFrame = useCallback((frame: WornFrame) => {
    const remaining = Number(frame.remainingMs);
    if (!(remaining > 0)) return;
    setFrames((current) => ({ ...current, [frame.userId]: { ...frame, endsAt: Date.now() + remaining } }));
  }, []);

  // A gifted frame removes itself the moment the server's minute is over.
  useEffect(() => {
    const timer = setInterval(() => {
      setFrames((current) => {
        const now = Date.now();
        const entries = Object.entries(current);
        const live = entries.filter(([, frame]) => frame.endsAt > now);
        return live.length === entries.length ? current : Object.fromEntries(live);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const append = useCallback((message: RoomMessageData) => {
    setMessages((current) =>
      current.some((item) => item.id === message.id) ? current : [...current, message].slice(-80)
    );
  }, []);

  const setActiveAnnouncement = useCallback((item: GiftAnnouncement | null) => {
    announcementRef.current = item;
    setAnnouncement(item);
  }, []);

  /** One bar at a time: gifts sent together wait their turn instead of overlapping. */
  const enqueueAnnouncement = useCallback(
    (item: GiftAnnouncement) => {
      if (!item || item.roomId !== id) return;
      if (announcementRef.current?.id === item.id) return;
      if (announcementQueue.current.some((queued) => queued.id === item.id)) return;
      if (announcementRef.current) {
        announcementQueue.current.push(item);
        return;
      }
      setActiveAnnouncement(item);
    },
    [id, setActiveAnnouncement]
  );

  // The reveal closes itself (a clip when it ends, other gifts after their time).
  const finishAnnouncement = useCallback(() => {
    setActiveAnnouncement(announcementQueue.current.shift() ?? null);
  }, [setActiveAnnouncement]);

  /** One lucky bubble at a time; spins that arrive together wait their turn. */
  const showLucky = useCallback((spin: LuckyGiftSpin) => {
    setLuckySpin((current) => {
      if (!current) return spin;
      if (luckyQueue.current.some((queued) => queued.id === spin.id)) return current;
      luckyQueue.current.push(spin);
      return current;
    });
  }, []);

  const finishLucky = useCallback(() => {
    setLuckySpin(luckyQueue.current.shift() ?? null);
  }, []);

  // The song change arrives inside the event, so this device starts it at once instead of
  // waiting for the full room refresh below.
  useEffect(() => {
    const off = on('room', (data) => {
      if (data.roomId !== id) return;
      const music = (data as { music?: { url?: string | null; playing?: boolean; position?: number } }).music;
      if (!music) return;
      const url = String(music.url || '');
      if (!url || music.playing === false) {
        setPendingMusic(null);
        const audio = musicRef.current;
        if (audio) audio.pause();
        return;
      }
      setPendingMusic({ url, position: Math.max(0, Number(music.position) || 0) });
    });
    return off;
  }, [on, id]);

  // Seats, roles, background and music change: refresh the stage.
  useEffect(() => {
    // Seats, roles and level-up events arrive in bursts; one refresh per burst
    // keeps the stage live without reloading it on every single change.
    const off = onCoalesced(
      'room',
      (data) => {
        if (data.roomId === id) void load();
      },
      400
    );
    return off;
  }, [on, id, load]);

  // Live room chat, gifts and deletions.
  useEffect(() => {
    const offMessage = on('room_message', (data) => {
      if (data.roomId !== id) return;
      const message = data.message as RoomMessageData | null;
      if (!message) return;
      append(message);
    });
    const offDelete = on('room_message_deleted', (data) => {
      if (data.roomId !== id) return;
      setMessages((current) => current.filter((item) => item.id !== data.messageId));
    });
    const offClear = on('room_messages_cleared', (data) => {
      if (data.roomId !== id) return;
      setMessages([]);
    });
    return () => {
      offMessage();
      offDelete();
      offClear();
    };
  }, [on, id, append]);

  // Gift announcements, pushed to every member of the room at the same moment.
  useEffect(() => {
    const off = on('room_gift_announcement', (data) => {
      if (data.roomId !== id) return;
      const item = data.announcement as GiftAnnouncement | null;
      if (item && !giftBarsHidden()) enqueueAnnouncement(item);
    });
    return off;
  }, [on, id, enqueueAnnouncement]);

  // «هدايا الحظ»: the bubble reveal reaches every member at the same moment.
  useEffect(() => {
    const off = on('room_lucky_gift', (data) => {
      if (data.roomId !== id) return;
      const spin = data.spin as LuckyGiftSpin | null;
      if (spin) showLucky(spin);
    });
    return off;
  }, [on, id, showLucky]);

  // Frames gifted in the room reach every member at the same moment.
  useEffect(() => {
    const off = on('room_frame', (data) => {
      if (data.roomId !== id) return;
      const frame = data.frame as WornFrame | null;
      if (frame) applyFrame(frame);
    });
    return off;
  }, [on, id, applyFrame]);

  // Live occupancy and moderation events.
  useEffect(() => {
    const offPresence = on('room:presence', (data) => {
      if (data.roomId !== id) return;
      setPresence((data.users as PresenceUser[]) ?? []);
    });
    const offMute = on('room:force_mute', (data) => {
      if (data.roomId !== id) return;
      if (data.muted) {
        setForcedMute((value) => value + 1);
        toast.push('تم كتم المايك من قبل إدارة الغرفة', 'info');
      }
    });
    const offKick = on('room:kicked', (data) => {
      if (data.roomId !== id) return;
      toast.push('تم إنزالك من المايك', 'info');
      void load();
    });
    const offBanned = on('room:banned', (data) => {
      if (data.roomId !== id) return;
      toast.push(
        Number(data.hours) > 2 ? 'تم حظرك من الغرفة لمدة سنة' : 'تم حظرك من الغرفة لمدة ساعتين',
        'error'
      );
      send('room:leave', { roomId: id });
      navigate('/');
    });
    return () => {
      offPresence();
      offMute();
      offKick();
      offBanned();
    };
  }, [on, id, load, toast]);

  // The member list is fetched when the panel opens and whenever membership changes.
  useEffect(() => {
    if (panel === 'members' || panel === 'settings' || panel === 'identity') void loadMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, id]);

  useEffect(() => {
    const off = on('room_members', (data) => {
      if (data.roomId !== id) return;
      void loadMembers();
    });
    const offRemoved = on('room:removed', (data) => {
      if (data.roomId !== id) return;
      toast.push('تمت إزالتك من الغرفة', 'info');
      send('room:leave', { roomId: id });
      navigate('/');
    });
    // «هدية المليون»: the crowd that walked into this room.
    const offBigGift = on('room_big_gift', (data) => {
      if (data.roomId !== id) return;
      const entrants = (data as unknown as { entrants?: unknown[] }).entrants;
      if (entrants?.length) toast.push(`دخل ${entrants.length} أعضاء الغرفة 🎉`, 'success');
    });
    return () => {
      off();
      offRemoved();
      offBigGift();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, id, send, navigate, toast]);

  // Announce presence while the room is open.
  useEffect(() => {
    if (!connected || !id) return;
    send('room:join', { roomId: id });
    // A reconnect (dropped socket, sleeping phone) comes back to the same stage:
    // re-read the room so the seat, the music and the settings are the server's.
    void load();
    // The server wipes the chat on every entry and posts the «دخل الغرفة» line;
    // re-read the thread once so the line is there even when the live event
    // arrived before this screen subscribed.
    const timer = setTimeout(() => {
      api<{ messages: RoomMessageData[] }>(`/rooms/${id}/messages`)
        .then((response) => setMessages(response.messages))
        .catch(() => undefined);
    }, 900);
    return () => {
      clearTimeout(timer);
      send('room:leave', { roomId: id });
    };
  }, [connected, id, send, load]);

  // «الدخولية الملكية»: the animation everyone in the room sees when a member
  // with an equipped entry walks in. The member's own screen already plays it.
  useEffect(() => {
    const off = on('room_entry', (data) => {
      if (data.roomId !== id) return;
      if (data.userId === me?.user.id) return;
      const payload = data as unknown as RoomRoyalEntryData & { roomId: string };
      if (!payload.entry) return;
      setRoyalEntry(payload);
    });
    return off;
  }, [on, id, me?.user.id]);

  // Keep the local track in sync with the seat's persisted mute state.
  useEffect(() => {
    voice.setMuted(myMic ? myMic.muted : false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myMic?.id, myMic?.muted]);

  useEffect(() => {
    if (voice.micError === 'mic_permission') {
      toast.push('اسمح بالوصول إلى المايك من إعدادات الهاتف', 'error');
    }
  }, [voice.micError, toast]);

  useEffect(() => {
    const audio = musicRef.current;
    if (!audio) return;
    audio.volume = 0.7;
    audio.muted = musicMuted;
    // A room whose saved song was stopped stays stopped; a legacy room (no saved track)
    // keeps playing as before. A song a manager just pressed is never paused here.
    if (!pendingMusic && room?.musicPlaying === false && room?.musicTrackId) {
      audio.pause();
      return;
    }
    void audio.play().catch(() => undefined);
  }, [room?.musicUrl, room?.musicTrackId, room?.musicPlaying, musicMuted, pendingMusic]);

  // Pressing «تشغيل» must be heard at once: the pressed song starts here immediately and the
  // server roundtrip (which tells the rest of the room) finishes behind it.
  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !pendingMusic) return;
    audio.volume = 0.7;
    audio.muted = false;
    const start = Math.max(0, pendingMusic.position || 0);
    if (start > 1) {
      const seek = () => {
        try {
          audio.currentTime = start;
        } catch {
          /* the file is not seekable yet */
        }
      };
      if (audio.readyState >= 1) seek();
      else audio.addEventListener('loadedmetadata', seek, { once: true });
    }
    void audio.play().catch(() => undefined);
  }, [pendingMusic]);

  // The room remembers where its song stopped: walking back in — or signing in on another
  // device — resumes the same track at the same spot instead of starting over.
  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !room?.musicUrl) return;
    const saved = Number(room.musicPosition) || 0;
    const seek = () => {
      if (saved > 1 && Math.abs(audio.currentTime - saved) > 2) {
        try {
          audio.currentTime = saved;
        } catch {
          /* the file is not seekable yet */
        }
      }
    };
    if (audio.readyState >= 1) seek();
    else audio.addEventListener('loadedmetadata', seek, { once: true });
    return () => audio.removeEventListener('loadedmetadata', seek);
  }, [room?.musicUrl, room?.musicTrackId]);

  // Room management keeps the saved position, playing state and track length up to date,
  // so the library and the resume point survive closing the app or everyone leaving.
  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !room?.musicUrl || !room.canManage) return;
    let playing = !audio.paused;
    let lastSent = 0;
    const send = (state: boolean, force = false) => {
      if (!force && Date.now() - lastSent < 5000) return;
      lastSent = Date.now();
      void api(`/rooms/${id}/music/state`, {
        method: 'POST',
        body: {
          position: Math.floor(audio.currentTime || 0),
          playing: state,
          durationSeconds: Number.isFinite(audio.duration) ? Math.floor(audio.duration) : 0,
        },
      }).catch(() => undefined);
    };
    const onTime = () => send(playing);
    const onPlay = () => {
      playing = true;
      send(true, true);
    };
    const onPause = () => {
      playing = false;
      // The phone pauses media when the member opens another app or locks the screen.
      // That is not the room stopping the song, so the saved state must not flip to
      // «متوقفة» — otherwise the music never comes back when they return.
      if (document.hidden) return;
      send(false, true);
    };
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      send(playing, true);
    };
  }, [id, room?.musicUrl, room?.musicTrackId, room?.canManage]);

  // Walking out stops this stage's player at once; the saved room's bubble takes the song over.
  useEffect(() => {
    const audio = musicRef.current;
    return () => {
      audio?.pause();
    };
  }, []);

  // Coming back to the app must not leave a silent room: the phone pauses the <audio>
  // element while another app is on screen, so play the room's song again from its
  // saved second instead of staying quiet until somebody presses play.
  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !room?.musicUrl) return;
    let cancelled = false;
    let removeNative: (() => void) | undefined;
    const resume = () => {
      if (document.hidden || musicMuted) return;
      if (room.musicPlaying === false && room.musicTrackId) return;
      const saved = Number(room.musicPosition) || 0;
      if (saved > 1 && Math.abs(audio.currentTime - saved) > 2) {
        try {
          audio.currentTime = saved;
        } catch {
          /* the file is not seekable yet */
        }
      }
      if (audio.paused) void audio.play().catch(() => undefined);
    };
    const onVisible = () => {
      if (!document.hidden) resume();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', resume);
    if (isNative) {
      void import('@capacitor/app')
        .then(({ App }) => App.addListener('appStateChange', ({ isActive }) => isActive && resume()))
        .then((handle) => {
          if (cancelled) void handle.remove();
          else removeNative = () => void handle.remove();
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', resume);
      removeNative?.();
    };
  }, [room?.musicUrl, room?.musicTrackId, room?.musicPlaying, room?.musicPosition, musicMuted]);

  // A different room starts with a clean announcement queue.
  useEffect(() => {
    announcementQueue.current = [];
    setActiveAnnouncement(null);
    luckyQueue.current = [];
    setLuckySpin(null);
    setRepeatGift(null);
  }, [id, setActiveAnnouncement]);

  const act = async (mic: RoomMic) => {
    if (busyMic) return;
    if (mic.user && !mic.mine) {
      toast.push(t('micBusy'), 'error');
      return;
    }
    if (!mic.user && mic.isLocked) {
      toast.push(t('micLocked'), 'error');
      return;
    }
    setBusyMic(mic.id);
    try {
      const action = mic.mine ? 'leave' : 'take';
      const response = await api<{ room: RoomData }>(`/rooms/${id}/mics/${mic.id}/${action}`, {
        method: 'POST',
      });
      setRoom(response.room);
      toast.push(mic.mine ? t('micLeft') : t('micJoined'), 'success');
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'mic_locked' ? t('micLocked') : code === 'mic_taken' ? t('micBusy') : (error as Error).message,
        'error'
      );
      void load();
    } finally {
      setBusyMic(null);
    }
  };

  // A level-up opens more seats: celebrate it once, when `micSlots` grows.
  const knownSlots = useRef<number | null>(null);
  useEffect(() => {
    if (!room) return;
    const previous = knownSlots.current;
    knownSlots.current = room.micSlots;
    if (previous !== null && room.micSlots > previous) {
      setSeatsUnlock({ slots: room.micSlots, level: room.level });
    }
  }, [room]);

  /** Tapping a free seat asks first: «اصعد الآن» or «إلغاء». */
  const requestMic = (mic: RoomMic) => {
    if (mic.user && !mic.mine) {
      toast.push(t('micBusy'), 'error');
      return;
    }
    if (mic.isLocked) {
      // Staff unlock it right from the seat; everyone else is told it is closed.
      if (room?.canManage) setMicPrompt({ kind: 'unlock', mic });
      else toast.push('هذا المايك مقفل — لا يمكنك الجلوس عليه', 'error');
      return;
    }
    // Non-members join the room first; the sheet offers «انضم الآن» once.
    if (!room?.member && !room?.canManage) {
      setJoinPrompt(mic);
      return;
    }
    // Already seated: moving to another seat is a switch, confirmed first.
    if (myMic && myMic.id !== mic.id) {
      setMicPrompt({ kind: 'switch', mic, from: myMic.position });
      return;
    }
    setMicPrompt({ kind: 'take', mic });
  };

  /** Tapping your own avatar on a seat asks before stepping down: «نزول» or «إلغاء». */
  const requestLeaveMic = (mic: RoomMic) => {
    setMicPrompt({ kind: 'leave', mic });
  };

  const confirmMicPrompt = async () => {
    const prompt = micPrompt;
    setMicPrompt(null);
    if (!prompt) return;
    if (prompt.kind === 'unlock') await lockMic(prompt.mic);
    else await act(prompt.mic);
  };

  /** From the seat sheet: staff close the seat instead of sitting on it. */
  const lockFromPrompt = async () => {
    const prompt = micPrompt;
    setMicPrompt(null);
    if (prompt) await lockMic(prompt.mic);
  };

  const toggleMute = async (mic: RoomMic) => {
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${id}/mics/${mic.id}/mute`, {
        method: 'POST',
        body: { muted: !mic.muted },
      });
      setRoom(response.room);
      if (mic.mine) voice.setMuted(!mic.muted);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const lockMic = async (mic: RoomMic) => {
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${id}/mics/${mic.id}/lock`, {
        method: 'POST',
        body: { locked: !mic.isLocked },
      });
      setRoom(response.room);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const kickMic = async (mic: RoomMic) => {
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${id}/mics/${mic.id}/kick`, { method: 'POST' });
      setRoom(response.room);
      toast.push('تم إنزال المستخدم من المايك', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  /** Staff ban: 2 hours for supervisors, up to a year for the owner / vice-owner. */
  const banUser = async (userId: string, hours: number) => {
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${id}/bans`, {
        method: 'POST',
        body: { userId, hours },
      });
      setRoom(response.room);
      void loadMembers();
      toast.push(hours > 2 ? 'تم حظر المستخدم سنة' : 'تم حظر المستخدم ساعتين', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const isAdminUser = Boolean(me?.rank && ADMIN_BADGE_BY_RANK[me.rank.key]);

  // «غرفة المشاهدة»: the room's shared video, live for everyone inside it.
  const loadWatch = useCallback(async () => {
    try {
      const response = await api<{ watch: RoomWatch }>(`/rooms/${id}/watch`);
      setWatch(response.watch);
    } catch {
      // The stage keeps whatever it already shows.
    }
  }, [id]);

  useEffect(() => {
    void loadWatch();
  }, [loadWatch]);

  useEffect(() => {
    const off = on('room_watch', (data) => {
      if (data.roomId !== id) return;
      const next = data.watch as RoomWatch | null;
      if (next) setWatch(next);
    });
    return off;
  }, [on, id]);

  /** The owner / room management picks the video everybody watches. */
  const setRoomVideo = async (url: string, title?: string | null) => {
    if (!room?.canManage) {
      toast.push('المالك أو الأدمن فقط يضيف الفيديو', 'info');
      return;
    }
    try {
      const response = await api<{ watch: RoomWatch }>(`/rooms/${id}/watch`, {
        method: 'POST',
        body: { url, title: title ?? null },
      });
      setWatch(response.watch);
      if (!response.watch.videoId) toast.push('أُوقف فيديو الغرفة', 'info');
      else toast.push('بدأت المشاهدة الجماعية 🎬', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  /** Play / pause / seek, written by management for the whole room. */
  const syncRoomWatch = async (position: number, playing: boolean) => {
    try {
      const response = await api<{ watch: RoomWatch }>(`/rooms/${id}/watch/state`, {
        method: 'POST',
        body: { position, playing },
      });
      setWatch(response.watch);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  // Every property of the room, in the one list the ⋯ sheet shows.
  const tools: RoomTool[] = useMemo(() => {
    const list: RoomTool[] = [
      {
        key: 'save',
        label: room?.saved ? 'إزالة الغرفة من المحفوظة' : 'حفظ الغرفة',
        icon: <Icon name="heart" size={16} fill={room?.saved ? 'currentColor' : undefined} />,
        onClick: () => void toggleSave(),
        badge: room?.saved ? 'محفوظة' : undefined,
      },
      {
        key: 'pro',
        label: 'الغرفة الاحترافية',
        icon: <Icon name="crown" size={16} />,
        onClick: () => setProOpen(true),
        badge: 'جديد',
      },
      {
        key: 'youtube',
        label: 'يوتيوب',
        icon: <YouTubeIcon size={17} />,
        onClick: () => setPanel('youtube'),
        badge: 'جديد',
      },
      { key: 'music', label: 'الموسيقى', icon: <Icon name="play" size={16} />, onClick: () => setPanel('music') },
      { key: 'games', label: 'الألعاب', icon: <Icon name="game" size={17} />, onClick: () => setGamesOpen(true) },
      {
        key: 'multi',
        label: 'الألعاب المتعددة',
        icon: <Icon name="users" size={17} />,
        onClick: () => setGamesOpen(true),
      },
      {
        key: 'billiards',
        label: 'البليارد',
        icon: <span className="room-tool-emoji">🎱</span>,
        onClick: () => setBilliardsOpen(true),
        badge: 'جديد',
      },
      {
        key: 'bet-games',
        label: 'ألعاب الرهان',
        icon: <span className="room-tool-emoji">🎰</span>,
        onClick: () => setBetGamesOpen(true),
        badge: 'ذهب',
      },
      {
        key: 'betting',
        label: 'ألعاب الرهن',
        icon: <span className="room-tool-emoji">🏆</span>,
        onClick: () => {
          setBettingGame(null);
          setBettingOpen(true);
        },
      },
      {
        key: 'members',
        label: 'الأعضاء',
        icon: <Icon name="users" size={17} />,
        onClick: () => setPanel('members'),
      },
      {
        key: 'upgrade',
        label: 'ترقية الغرفة',
        icon: <Icon name="sparkle" size={17} />,
        onClick: () => void openStore(),
      },
      {
        key: 'mics',
        label: 'تبديل المايكات',
        icon: <Icon name="mic" size={17} />,
        onClick: () => setMicsOpen(true),
      },
      {
        key: 'families',
        label: 'العائلات',
        icon: <Icon name="shield" size={17} />,
        onClick: () => navigate('/families'),
      },
      {
        key: 'invite',
        label: 'مشاركة الغرفة',
        icon: <Icon name="plus" size={17} />,
        onClick: () => setPanel('invite'),
      },
      {
        key: 'giftbars',
        label: 'إعلانات الهدايا',
        icon: <Icon name="gift" size={17} />,
        onClick: () => setGiftBarsHidden(!giftBarsOff),
        badge: giftBarsOff ? 'مخفي' : undefined,
      },
    ];
    if (room?.canManage) {
      list.splice(6, 0, {
        key: 'settings',
        label: 'إعدادات الغرفة',
        icon: <Icon name="settings" size={17} />,
        onClick: () => setPanel('settings'),
        manageOnly: true,
      });
      list.splice(7, 0, {
        key: 'manage',
        label: 'إدارة الغرفة',
        icon: <Icon name="shield" size={17} />,
        onClick: () => setPanel('identity'),
        manageOnly: true,
      });
    }
    // «تحرير ترتيب المايكات»: the general admin, or a member granted that permission.
    if (room?.canEditMicLayout) {
      list.unshift({
        key: 'mic-layout',
        label: 'تحرير ترتيب المايكات',
        icon: <Icon name="mic" size={17} />,
        onClick: () => setMicEditorOpen(true),
        badge: 'أدمن',
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.canManage, room?.canEditMicLayout, room?.saved, giftBarsOff, id]);

  const sendMessage = async (body: string, announcement = false): Promise<boolean> => {
    if (sending) return false;
    setSending(true);
    try {
      const response = await api<{ message: RoomMessageData }>(`/rooms/${id}/messages`, {
        method: 'POST',
        body: { body, announcement },
      });
      append(response.message);
      return true;
    } catch (error) {
      toast.push((error as Error).message, 'error');
      return false;
    } finally {
      setSending(false);
    }
  };

  const deleteMessage = async (messageId: string) => {
    try {
      await api(`/rooms/${id}/messages/${messageId}/delete`, { method: 'POST' });
      setMessages((current) => current.filter((item) => item.id !== messageId));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  /** Owner or vice-owner wipes the whole room chat. */
  const clearMessages = async () => {
    try {
      await api(`/rooms/${id}/messages/clear`, { method: 'POST' });
      setMessages([]);
      toast.push('تم مسح رسائل الغرفة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const saveSettings = async (patch: RoomSettingsPatch) => {
    const response = await api<{ room: RoomData }>(`/rooms/${id}/settings`, {
      method: 'POST',
      body: patch,
    });
    setRoom(response.room);
    toast.push('تم تحديث إعدادات الغرفة', 'success');
  };

  const saveIdentity = async (patch: RoomIdentityPatch) => {
    const response = await api<{ room: RoomData }>(`/rooms/${id}/settings`, {
      method: 'POST',
      body: patch,
    });
    setRoom(response.room);
    toast.push('تم تحديث هوية الغرفة', 'success');
  };

  /** Plays a song for everyone and keeps it in the room's saved library. */
  const playMusic = async (input: {
    url: string;
    title?: string;
    coverUrl?: string;
    durationSeconds?: number;
    position?: number;
  }): Promise<RoomMusicTrack[]> => {
    // Sound first: this device starts the song on the tap itself, so the listener never waits
    // for the server. The request that tells the rest of the room finishes behind it.
    if (input.url) {
      // The new source is committed right here, inside the tap, so the sound starts without
      // any browser autoplay delay and never waits for the network.
      flushSync(() => {
        setMusicMuted(false);
        setPendingMusic({ url: input.url, position: Math.max(0, Number(input.position) || 0) });
      });
      const audio = musicRef.current;
      if (audio) {
        audio.muted = false;
        audio.volume = 0.7;
        void audio.play().catch(() => undefined);
      }
    }
    try {
      const response = await api<{ room: RoomData; tracks: RoomMusicTrack[] }>(`/rooms/${id}/music/play`, {
        method: 'POST',
        body: input,
      });
      setRoom(response.room);
      setMusicMuted(false);
      setPendingMusic(null);
      toast.push(input.url ? 'تم تشغيل الأغنية للجميع' : 'تم إيقاف الموسيقى', 'success');
      return response.tracks ?? [];
    } catch (error) {
      setPendingMusic(null);
      throw error;
    }
  };

  /** Removes a song from the saved list; the audio file itself stays where it is. */
  const deleteMusic = async (trackId: string) => {
    const response = await api<{ room: RoomData }>(`/rooms/${id}/music/tracks/${trackId}`, {
      method: 'DELETE',
    });
    setRoom(response.room);
    toast.push('تم حذف الأغنية من قائمة الغرفة', 'success');
  };

  const setRole = async (userId: string, role: 'admin' | 'supervisor' | null) => {
    const response = await api<{ room: RoomData }>(`/rooms/${id}/roles`, {
      method: 'POST',
      body: { userId, role },
    });
    setRoom(response.room);
    void loadMembers();
  };

  type MembershipSnapshot = {
    members: RoomMemberEntry[];
    capacity: RoomCapacity;
    staff: RoomStaff;
    liked: boolean;
    likes: number;
    member: boolean;
  };

  const applyMembership = (snapshot: MembershipSnapshot) => {
    setMembers(snapshot.members);
    setRoom((current) =>
      current
        ? {
            ...current,
            capacity: snapshot.capacity,
            staff: snapshot.staff,
            liked: snapshot.liked,
            likes: snapshot.likes,
            member: snapshot.member,
          }
        : current
    );
  };

  const loadMembers = async () => {
    try {
      applyMembership(await api<MembershipSnapshot>(`/rooms/${id}/members`));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const joinMembership = async (): Promise<boolean> => {
    if (memberBusy) return false;
    setMemberBusy(true);
    try {
      applyMembership(await api<MembershipSnapshot>(`/rooms/${id}/members/join`, { method: 'POST' }));
      toast.push('أصبحت عضواً في الغرفة', 'success');
      return true;
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'room_full'
          ? 'الغرفة ممتلئة — رقّي الغرفة أو أزل بعض الأعضاء'
          : (error as Error).message,
        'error'
      );
      return false;
    } finally {
      setMemberBusy(false);
    }
  };

  const leaveMembership = async () => {
    if (memberBusy) return;
    setMemberBusy(true);
    try {
      applyMembership(await api<MembershipSnapshot>(`/rooms/${id}/members/leave`, { method: 'POST' }));
      toast.push('خرجت من قائمة أعضاء الغرفة', 'info');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setMemberBusy(false);
    }
  };

  /** «حفظ الغرفة»: pins the room so it keeps floating with the account. */
  const toggleSave = async () => {
    if (saveBusy) return;
    setSaveBusy(true);
    try {
      const state = await api<{ saved: boolean }>(`/rooms/${id}/save`, { method: 'POST' });
      setRoom((current) => (current ? { ...current, saved: state.saved } : current));
      window.dispatchEvent(new Event('rooms:saved'));
      toast.push(state.saved ? 'تم حفظ الغرفة — تبقى معك' : 'تم إزالة الغرفة المحفوظة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaveBusy(false);
    }
  };

  /**
   * The header heart: «احتفاظ» once and out — the room stays pinned and its music keeps
   * playing in the app-wide saved-room bubble, with no leave question.
   */
  const saveAndLeave = async () => {
    if (saveBusy) return;
    setSaveBusy(true);
    try {
      if (!room?.saved) {
        const state = await api<{ saved: boolean }>(`/rooms/${id}/save`, { method: 'POST' });
        setRoom((current) => (current ? { ...current, saved: state.saved } : current));
        window.dispatchEvent(new Event('rooms:saved'));
      }
      toast.push('تم حفظ الغرفة — الموسيقى تكمل معك', 'success');
      leaveRoom(true);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaveBusy(false);
    }
  };

  const toggleLike = async () => {
    try {
      const state = await api<{ liked: boolean; likes: number }>(`/rooms/${id}/like`, { method: 'POST' });
      setRoom((current) => (current ? { ...current, ...state } : current));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const removeMember = async (userId: string) => {
    try {
      applyMembership(await api<MembershipSnapshot>(`/rooms/${id}/members/${userId}/remove`, { method: 'POST' }));
      toast.push('تمت إزالة العضو من الغرفة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const openStore = async () => {
    setStoreOpen(true);
    setStoreLoading(true);
    try {
      setStoreData(await api<RoomStoreData>(`/rooms/${id}/store`));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setStoreLoading(false);
    }
  };

  const buyUpgrade = async (tierId: string) => {
    if (busyTier) return;
    setBusyTier(tierId);
    try {
      const response = await api<RoomStoreData & { purchased?: { id: string; name: string } }>(
        `/rooms/${id}/store/${tierId}/purchase`,
        { method: 'POST' }
      );
      setStoreData(response);
      setRoom((current) => (current ? { ...current, capacity: response.capacity } : current));
      toast.push(
        `تم تفعيل ${response.purchased?.name ?? 'الترقية'} — سعة الغرفة الآن ${response.capacity.limit} عضو`,
        'success'
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyTier(null);
    }
  };

  /**
   * Leaving the room. «احتفاظ» keeps the room's song playing in the app-wide saved-room
   * bubble (`keepMusic`); a plain «خروج» leaves completely and the music stops with it.
   */
  const leaveRoom = (keepMusic = false) => {
    writeSavedMusicRoom(keepMusic ? id : null);
    send('room:leave', { roomId: id });
    navigate('/');
  };

  // My own entry in the strip carries the room-level mute state.
  const myPerson = useMemo(
    () => [...(people?.featured ?? []), ...(people?.others ?? [])].find((person) => person.id === me?.user.id) ?? null,
    [people, me?.user.id]
  );
  const myMuted = Boolean(myPerson?.muted);

  const muteMember = async (reason: string, minutes: number | null) => {
    if (!muteTarget) return;
    setMuteBusy(true);
    try {
      await api(`/rooms/${id}/mutes`, {
        method: 'POST',
        body: { userId: muteTarget.id, reason, durationMinutes: minutes },
      });
      toast.push(`تم كتم ${muteTarget.displayName} داخل الغرفة`, 'success');
      setMuteTarget(null);
      void loadPeople();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setMuteBusy(false);
    }
  };

  const unmuteMember = async (userId: string) => {
    try {
      await api(`/rooms/${id}/mutes/${userId}`, { method: 'DELETE' });
      toast.push('تم إلغاء الكتم — عادت صلاحيات العضو', 'success');
      setMuteTarget(null);
      void loadPeople();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const micButton = () => {
    if (myMuted) {
      toast.push('أنت مكتوم في الغرفة — لا يمكنك استخدام المايك', 'error');
      return;
    }
    if (myMic) {
      void toggleMute(myMic);
      return;
    }
    const free = room?.mics.find((mic) => !mic.user && !mic.isLocked);
    if (free) requestMic(free);
    else toast.push('لا يوجد مايك متاح الآن', 'error');
  };

  // Frame recipients: everyone sitting on a mic, since they are the ones with
  // an avatar on the stage.
  const frameMembers = useMemo(
    () =>
      room?.mics
        .filter((mic) => mic.user)
        .map((mic) => ({
          id: mic.user!.id,
          displayName: mic.user!.displayName,
          avatarUrl: mic.user!.avatarUrl,
        })) ?? [],
    [room]
  );

  // Seats taken on stage — the same number the seat grid shows.
  const occupied = room?.mics.filter((mic) => mic.user).length ?? 0;
  const speakers =
    room?.mics
      .filter((mic) => mic.user && mic.user.id !== me?.user.id)
      .map((mic) => ({
        id: mic.user!.id,
        displayName: mic.user!.displayName,
        avatarUrl: mic.user!.avatarUrl,
      })) ?? [];

  return (
    <div className="room-screen">
      <RoomBackdrop background={room?.background ?? 'fire'} />

      {showEntry && entryCosmetic ? (
        <LookEntryOverlay
          variant="room"
          data={{
            userId: me?.user.id ?? '',
            displayName: me?.user.displayName ?? '',
            title: me?.cosmetics?.title?.name ?? me?.user.title ?? me?.adminLook?.label ?? null,
            level: me?.level?.level ?? 1,
            vipTier: me?.vip?.tier ?? 0,
            entry: entryCosmetic,
            effect: me?.cosmetics?.entry_effect ?? null,
          }}
          onDone={() => setShowEntry(false)}
        />
      ) : showEntry && me?.vip ? (
        <VipEntryBanner vip={me.vip} name={me.user.displayName} />
      ) : null}

      {royalEntry ? (
        <RoomRoyalEntry data={royalEntry} onDone={() => setRoyalEntry(null)} />
      ) : null}

      {loading ? (
        <div className="room-loading">
          <Spinner label={t('loading')} />
        </div>
      ) : room ? (
        <div className="room-stage">
          <RoomHeader
            name={room.name}
            code={room.code}
            avatar={room.owner?.avatarUrl ?? room.avatarUrl}
            canManage={room.canManage}
            level={room.level}
            levelXp={room.levelXp}
            levelXpFloor={room.levelXpFloor}
            levelXpNext={room.levelXpNext}
            micSlots={room.micSlots}
            owner={room.owner}
            occupied={occupied}
            total={room.mics.length}
            members={room.capacity.count}
            capacity={room.capacity.limit}
            country={room.country}
            language={room.language}
            onBack={() => setLeaveAsk(true)}
            onIdentity={() => setPanel('identity')}
            onMore={() => setToolsOpen(true)}
            onInvite={() => setPanel('invite')}
            onPower={() => setLeaveAsk(true)}
            rankLabel={room.rank ? `ترتيب ${room.rank}` : 'ترتيب +100'}
            cupDiamonds={cupDiamonds}
            onOpenCup={() => setCupOpen(true)}
            saveButton={
              <button
                type="button"
                className={`room-back room-head-save${room.saved ? ' on' : ''}`}
                onClick={() => void saveAndLeave()}
                aria-pressed={room.saved}
                aria-label={room.saved ? 'الغرفة محفوظة' : 'حفظ الغرفة'}
                title={room.saved ? 'الغرفة محفوظة' : 'حفظ الغرفة'}
              >
                {room.avatarUrl ?? room.coverUrl ? (
                  <img
                    className="room-head-save-img"
                    src={assetUrl((room.avatarUrl ?? room.coverUrl) as string)}
                    alt=""
                  />
                ) : (
                  <Icon name="heart" size={13} fill="currentColor" />
                )}
                {room.saved ? (
                  <span className="room-head-save-check" aria-hidden="true">
                    ✓
                  </span>
                ) : null}
              </button>
            }
          />

          <RoomPeopleStrip
            people={people?.featured ?? []}
            total={people?.total ?? 0}
            onOpenEye={() => setPeopleOpen(true)}
            onOpenUser={setProfileUserId}
          />

          {announcement && !giftBarsOff ? (
            <RoomGiftAnnouncement
              key={announcement.id}
              item={announcement}
              onDone={finishAnnouncement}
            />
          ) : null}

          {luckySpin ? (
            <LuckyGiftOverlay key={luckySpin.id} spin={luckySpin} onDone={finishLucky} />
          ) : null}

          {seatsUnlock ? (
            <RoomSeatsUnlock
              slots={seatsUnlock.slots}
              level={seatsUnlock.level}
              onDone={() => setSeatsUnlock(null)}
            />
          ) : null}

          <RoomCup
            roomId={id}
            open={cupOpen}
            onOpenChange={setCupOpen}
            onSummary={handleCupSummary}
            onGifts={() => {
              setCupOpen(false);
              setGiftTab('gifts');
              setGiftOpen(true);
            }}
          />

          {watch?.videoId ? (
            <RoomYouTubeStage
              watch={watch}
              canControl={Boolean(room.canManage)}
              onPick={() => setPanel('youtube')}
              onSync={(position, playing) => void syncRoomWatch(position, playing)}
              onClose={() => {
                if (!room.canManage) {
                  toast.push('المالك أو الأدمن فقط يوقف الفيديو', 'info');
                  return;
                }
                void setRoomVideo('');
              }}
            />
          ) : null}

          <section
            className="room-seats"
            data-mic-style={room.micStyle}
            style={{ '--mic-accent': room.micColor } as CSSProperties}
            aria-label="مقاعد المايكات"
          >
            {room.mics.map((mic) => (
              <MicSeat
                key={mic.id}
                mic={mic}
                level={voice.levels[mic.user?.id ?? ''] ?? 0}
                busy={busyMic === mic.id}
                onTake={() => requestMic(mic)}
                onOpenProfile={() => mic.user && setProfileUserId(mic.user.id)}
                giftFrame={mic.user ? frames[mic.user.id] ?? null : null}
              />
            ))}
          </section>

          {/* إشعار الغرفة (الصندوق الأسود) ثم رسائل الغرفة تحته، كما في المرجع. */}
          <RoomNoticeBoard
            rules={room.rules}
            canManage={room.canManage}
            onEditRules={() => setPanel('settings')}
          />

          {/* The room chat lives inside the room: real glass bubbles over the
              background, in its own row so it never covers a mic. */}
          <RoomStageChat
            messages={messages}
            meId={me?.user.id ?? null}
            canModerate={room.canModerate}
            onDelete={(messageId) => void deleteMessage(messageId)}
            onOpenUser={setProfileUserId}
            onOpenFull={() => setPanel('chat')}
          />

          {myMic && voiceModerationSupported() ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm room-safety-toggle"
              title="بموافقتك يُحوَّل كلامك إلى نص لفحص المخالفات فقط"
              onClick={() => setSafetyMonitor((value) => !value)}
            >
              <Icon name="shield" size={14} /> {safetyMonitor ? 'إيقاف مراقبة السلامة' : 'مراقبة السلامة الصوتية'}
            </button>
          ) : null}

          {/* «هدايا اليوم»: its own stage row, so it never covers a control. */}
          <DailyGiftFab
            onOpen={() => {
              setGiftTarget(null);
              setGiftTab('daily');
              setGiftOpen(true);
            }}
          />

          <RoomGiftMarquee initial={room.lastGift ?? null} />
        </div>
      ) : (
        <div className="room-loading">
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
            <Icon name="arrowLeft" size={15} /> {t('roomsTitle')}
          </button>
        </div>
      )}

      {room && !loading ? (
        <RoomBottomBar
          onGifts={() => {
            setGiftTab('gifts');
            setGiftOpen(true);
          }}
          onGames={() => setGamesOpen(true)}
          onSend={sendMessage}
          onChat={() => setPanel('chat')}
          onSound={() => setMusicMuted((value) => !value)}
          soundOn={!musicMuted}
          onMic={micButton}
          micOn={Boolean(myMic)}
          micMuted={Boolean(myMic?.muted)}
          muted={myMuted}
          sending={sending}
        />
      ) : null}

      {/* القائمة الجانبية: اليوم الذهبي · الرخصة PASS · الموسيقى. */}
      {room && !loading ? (
        <RoomSideRail
          onDaily={() => {
            setGiftTarget(null);
            setGiftTab('daily');
            setGiftOpen(true);
          }}
          onPass={() => setPanel('identity')}
          onMusic={() => setPanel('music')}
        />
      ) : null}

      {/* Remote voice streams (peer-to-peer, audio only). */}
      <div className="room-audio-sinks" aria-hidden="true">
        {Object.entries(voice.streams).map(([userId, stream]) => (
          <audio
            key={userId}
            autoPlay
            playsInline
            ref={(element) => {
              if (element && element.srcObject !== stream) element.srcObject = stream;
            }}
          />
        ))}
        {/* Always mounted with preload, so a pressed song starts without waiting for a mount. */}
        <audio
          ref={musicRef}
          src={assetUrl(pendingMusic?.url || room?.musicUrl)}
          preload="auto"
          loop
          playsInline
          muted={musicMuted}
        />
      </div>

      {room ? (
        <>
          <RoomChatPanel
            open={panel === 'chat'}
            onClose={() => setPanel(null)}
            messages={messages}
            meId={me?.user.id ?? null}
            canModerate={room.canModerate}
            sending={sending}
            canAnnounce={isAdminUser}
            canClear={room.canManage}
            onSend={sendMessage}
            onDelete={(messageId) => void deleteMessage(messageId)}
            onClear={() => void clearMessages()}
            onOpenUser={(userId) => {
              setPanel(null);
              setProfileUserId(userId);
            }}
          />
          <RoomMembersPanel
            open={panel === 'members'}
            onClose={() => setPanel(null)}
            members={members}
            visitors={presence.filter((user) => !members.some((member) => member.id === user.id))}
            capacity={room.capacity}
            staff={room.staff}
            liked={room.liked}
            likes={room.likes}
            isMember={room.member}
            meId={me?.user.id ?? null}
            canManage={room.canManage}
            busy={memberBusy}
            onJoin={() => void joinMembership()}
            onLeave={() => void leaveMembership()}
            onToggleLike={() => void toggleLike()}
            onSetRole={(userId, role) => {
              setRole(userId, role).catch((error: Error) => toast.push(error.message, 'error'));
            }}
            onRemove={(userId) => void removeMember(userId)}
            onOpenStore={() => {
              setPanel(null);
              void openStore();
            }}
            onOpenUser={(userId) => {
              setPanel(null);
              setProfileUserId(userId);
            }}
          />
          <RoomStoreSheet
            open={storeOpen}
            onClose={() => setStoreOpen(false)}
            data={storeData}
            loading={storeLoading}
            busyTier={busyTier}
            onPurchase={(tierId) => void buyUpgrade(tierId)}
          />
          <MicSlotsSheet
            open={micsOpen}
            onClose={() => setMicsOpen(false)}
            room={room}
            onPick={(mic) => {
              setMicsOpen(false);
              requestMic(mic);
            }}
          />
          <RoomBettingGames
            open={bettingOpen}
            onClose={() => setBettingOpen(false)}
            roomId={id}
            initialGame={bettingGame}
          />
          <RoomGamesSheet
            open={gamesOpen}
            onClose={() => setGamesOpen(false)}
            onBilliards={() => setBilliardsOpen(true)}
            onLudo={() => navigate('/ludo')}
            roomId={id}
            onBetting={(game) => {
              setBettingGame(game);
              setBettingOpen(true);
            }}
            onBetGames={() => setBetGamesOpen(true)}
            onGames={() => navigate('/games')}
          />
          <RoomBetGames open={betGamesOpen} onClose={() => setBetGamesOpen(false)} />
          <RoomToolsSheet open={toolsOpen} tools={tools} onClose={() => setToolsOpen(false)} />
          <RoomProPanel
            open={proOpen}
            onClose={() => setProOpen(false)}
            roomId={id ?? ''}
            meId={me?.user?.id ?? ''}
            canManage={Boolean(room?.canManage)}
          />

          {room?.canEditMicLayout ? (
            <MicLayoutEditor
              open={micEditorOpen}
              room={room}
              onClose={() => setMicEditorOpen(false)}
              onSaved={(next) => setRoom(next)}
            />
          ) : null}
          <RoomPeopleSheet
            open={peopleOpen}
            others={people?.others ?? []}
            total={people?.total ?? 0}
            onClose={() => setPeopleOpen(false)}
            onOpenUser={setProfileUserId}
          />
          <RoomMuteDialog
            open={Boolean(muteTarget)}
            displayName={muteTarget?.displayName ?? ''}
            canPermanent={Boolean(room?.canManage)}
            busy={muteBusy}
            onClose={() => setMuteTarget(null)}
            onConfirm={(reason, minutes) => void muteMember(reason, minutes)}
          />
          {billiardsOpen ? (
            <RoomBilliards
              roomId={id}
              players={presence.map((user) => ({
                id: user.id,
                displayName: user.displayName,
                avatarUrl: user.avatarUrl,
              }))}
              canManage={room.canManage}
              onClose={() => setBilliardsOpen(false)}
            />
          ) : null}
          <RoomInvitePanel open={panel === 'invite'} onClose={() => setPanel(null)} roomId={id} />
          <RoomIdentitySheet
            open={panel === 'identity'}
            onClose={() => setPanel(null)}
            room={room}
            members={members}
            canManage={room.canManage}
            onSave={saveIdentity}
          />
          <RoomSettingsPanel
            open={panel === 'settings'}
            onClose={() => setPanel(null)}
            room={room}
            members={members}
            staff={room.staff}
            onSave={saveSettings}
            onSetRole={setRole}
          />
          <RoomMusicPanel
            open={panel === 'music'}
            onClose={() => setPanel(null)}
            room={room}
            canManage={room.canManage}
            onPlay={playMusic}
            onDelete={deleteMusic}
            localMuted={musicMuted}
            onToggleLocal={() => setMusicMuted((value) => !value)}
          />
          {panel === 'youtube' ? (
            <div className="yt-shell">
              <YouTubeWatch
                onClose={() => setPanel(null)}
                onPlayed={(entry) => {
                  setPanel(null);
                  void setRoomVideo(entry.videoId, entry.title);
                }}
              />
            </div>
          ) : null}
          <RoomGiftSheet
            open={giftOpen}
            onClose={() => {
              setGiftOpen(false);
              setGiftTarget(null);
            }}
            roomId={id}
            speakers={speakers}
            initialRecipientId={giftTarget}
            initialTab={giftTab}
            onSent={(message, repeat) => {
              append(message);
              if (repeat) setRepeatGift(repeat);
            }}
          />

          {repeatGift ? (
            <GiftRepeatBar
              key={`${repeatGift.gift.id}-${repeatGift.recipient.id}-${repeatGift.quantity}`}
              roomId={id}
              info={repeatGift}
              onSent={append}
              onClose={() => setRepeatGift(null)}
            />
          ) : null}
          <RoomFramesSheet
            open={framesOpen}
            onClose={() => setFramesOpen(false)}
            roomId={id}
            members={frameMembers}
            meId={me?.user.id ?? null}
            onSent={applyFrame}
          />
        </>
      ) : null}

      {/* Not a member yet: «انضم الآن» joins the room, then the mic sheet opens. */}
      <Sheet
        open={Boolean(joinPrompt)}
        onClose={() => setJoinPrompt(null)}
        title="الانضمام إلى الغرفة"
        center
      >
        <p className="room-mic-confirm-text">
          {room?.name
            ? `يجب أن تكون عضواً في غرفة «${room.name}» للصعود على المايك.`
            : 'يجب أن تكون عضواً في الغرفة للصعود على المايك.'}
        </p>
        <div className="room-mic-confirm-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={memberBusy}
            onClick={() => {
              const mic = joinPrompt;
              setJoinPrompt(null);
              void (async () => {
                if (await joinMembership() && mic) setMicPrompt({ kind: 'take', mic });
              })();
            }}
          >
            انضم الآن
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setJoinPrompt(null)}>
            إلغاء
          </button>
        </div>
      </Sheet>

      {/* Pressing a seat: «اصعد الآن» (staff also get «اقفل المايك»), «مغادرة», «تبديل». */}
      <Sheet
        open={Boolean(micPrompt)}
        onClose={() => setMicPrompt(null)}
        title={
          micPrompt?.kind === 'leave'
            ? 'مغادرة المايك'
            : micPrompt?.kind === 'switch'
              ? 'تبديل المايك'
              : micPrompt?.kind === 'unlock'
                ? 'فتح المايك'
                : 'الصعود إلى المايك'
        }
        center
      >
        <p className="room-mic-confirm-text">
          {micPrompt?.kind === 'leave'
            ? 'هل تريد مغادرة المايك؟'
            : micPrompt?.kind === 'switch'
              ? `هل تريد الانتقال من المايك ${micPrompt.from ?? ''} إلى المايك ${micPrompt.mic.position}؟`
              : micPrompt?.kind === 'unlock'
                ? `المايك ${micPrompt.mic.position} مقفل — هل تريد فتحه؟`
                : `المايك ${micPrompt?.mic.position ?? ''} — هل تريد الصعود الآن؟`}
        </p>
        <div className="room-mic-confirm-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void confirmMicPrompt()}
            disabled={Boolean(busyMic)}
          >
            {micPrompt?.kind === 'leave'
              ? 'مغادرة'
              : micPrompt?.kind === 'switch'
                ? 'تبديل'
                : micPrompt?.kind === 'unlock'
                  ? 'افتح المايك'
                  : 'اصعد الآن'}
          </button>
          {micPrompt?.kind === 'take' && room?.canManage ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void lockFromPrompt()}
              disabled={Boolean(busyMic)}
            >
              اقفل المايك
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={() => setMicPrompt(null)}>
            إلغاء
          </button>
        </div>
      </Sheet>

      {/* The top back arrow asks before leaving the room. */}
      <Sheet open={leaveAsk} onClose={() => setLeaveAsk(false)} title="مغادرة الغرفة" center>
        <p className="room-mic-confirm-text">هل تريد مغادرة الغرفة أم البقاء فيها؟</p>
        <div className="room-mic-confirm-actions">
          <button type="button" className="btn btn-primary" onClick={() => leaveRoom()}>
            خروج
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setLeaveAsk(false);
              void saveAndLeave();
            }}
          >
            احتفاظ
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setLeaveAsk(false)}>
            البقاء في الغرفة
          </button>
        </div>
      </Sheet>

      {profileUserId ? (
        <UserProfileCard
          userId={profileUserId}
          onClose={() => setProfileUserId(null)}
          onSendGift={(userId) => {
            setProfileUserId(null);
            setGiftTarget(userId);
            setGiftTab('gifts');
            setGiftOpen(true);
          }}
          onOpenFull={(userId) => {
            setProfileUserId(null);
            setFullProfileId(userId);
          }}
          roomMute={
            profilePerson &&
            profileUserId !== me?.user.id &&
            room?.canModerate &&
            profilePerson.role !== 'owner' &&
            (room.role !== 'supervisor' || profilePerson.role === 'member')
              ? {
                  muted: profilePerson.muted,
                  canModerate: true,
                  onMute: () => setMuteTarget(profilePerson),
                  onUnmute: () => void unmuteMember(profilePerson.id),
                }
              : null
          }
          seatActions={
            profileMic
              ? {
                  onLeaveMic:
                    myMic && profileUserId === me?.user.id
                      ? () => {
                          setProfileUserId(null);
                          requestLeaveMic(myMic);
                        }
                      : undefined,
                  onFrames: () => {
                    setProfileUserId(null);
                    setFramesOpen(true);
                  },
                  muted: profileMic.muted,
                  onMute: seatStaffActions
                    ? () => {
                        setProfileUserId(null);
                        void toggleMute(profileMic);
                      }
                    : undefined,
                  onKick: seatStaffActions
                    ? () => {
                        setProfileUserId(null);
                        void kickMic(profileMic);
                      }
                    : undefined,
                  onBan2h: seatStaffActions
                    ? () => {
                        setProfileUserId(null);
                        void banUser(profileMic.user!.id, 2);
                      }
                    : undefined,
                  onBanYear:
                    seatStaffActions && room?.canManage
                      ? () => {
                          setProfileUserId(null);
                          void banUser(profileMic.user!.id, 24 * 365);
                        }
                      : undefined,
                }
              : null
          }
        />
      ) : null}

      {fullProfileId ? (
        <UserProfileScreen userId={fullProfileId} onClose={() => setFullProfileId(null)} />
      ) : null}
    </div>
  );
}
