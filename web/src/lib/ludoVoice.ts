/**
 * Voice table for TON LUDO GOLD: a small WebRTC mesh between the players of one
 * match. Signaling rides the app socket (`ludo:voice`, relayed by the server to the
 * players of that match only), and each player can mute their own mic or silence
 * any opponent locally.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

type Send = (event: string, data?: Record<string, unknown>) => void;
type On = (event: string, handler: (data: Record<string, unknown>) => void) => () => void;

interface Options {
  matchId: string;
  meId: string | null;
  /** The other players sitting at this table. */
  peers: string[];
  send: Send;
  on: On;
}

export interface LudoVoice {
  active: boolean;
  micOn: boolean;
  /** Players I silenced on this device. */
  blocked: Record<string, boolean>;
  /** Players who muted their own mic. */
  theirMute: Record<string, boolean>;
  error: string | null;
  start: () => Promise<void>;
  stop: () => void;
  toggleMic: () => void;
  toggleBlock: (peerId: string) => void;
}

export function useLudoVoice({ matchId, meId, peers, send, on }: Options): LudoVoice {
  const [active, setActive] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [blocked, setBlocked] = useState<Record<string, boolean>>({});
  const [theirMute, setTheirMute] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const stream = useRef<MediaStream | null>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const audios = useRef(new Map<string, HTMLAudioElement>());
  const blockedRef = useRef<Record<string, boolean>>({});
  const activeRef = useRef(false);
  const peersRef = useRef<string[]>([]);
  const iceRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);

  const ensurePeer = useCallback(
    (peer: string): RTCPeerConnection | null => {
      if (!activeRef.current) return null;
      const existing = pcs.current.get(peer);
      if (existing) return existing;
      const local = stream.current;
      if (!local) return null;
      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      local.getTracks().forEach((track) => pc.addTrack(track, local));
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          send('ludo:voice', { matchId, to: peer, kind: 'ice', payload: event.candidate.toJSON() });
        }
      };
      pc.ontrack = (event) => {
        let audio = audios.current.get(peer);
        if (!audio) {
          audio = new Audio();
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audios.current.set(peer, audio);
        }
        audio.srcObject = event.streams[0];
        audio.muted = Boolean(blockedRef.current[peer]);
        void audio.play().catch(() => undefined);
      };
      pcs.current.set(peer, pc);
      return pc;
    },
    [matchId, send]
  );

  const callPeer = useCallback(
    async (peer: string) => {
      const pc = ensurePeer(peer);
      if (!pc) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        send('ludo:voice', { matchId, to: peer, kind: 'offer', payload: offer });
      } catch {
        // The offer is retried the next time the table state changes.
      }
    },
    [ensurePeer, matchId, send]
  );

  const stop = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    pcs.current.forEach((pc) => pc.close());
    pcs.current.clear();
    audios.current.forEach((audio) => {
      audio.srcObject = null;
    });
    audios.current.clear();
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setTheirMute({});
  }, []);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      activeRef.current = true;
      setActive(true);
      setMicOn(true);
      setError(null);
      try {
        const ice = await api<{ iceServers: RTCIceServer[] }>('/calls/ice');
        if (ice?.iceServers?.length) iceRef.current = ice.iceServers;
      } catch {
        // STUN-only fallback keeps the table talking on the same network.
      }
      if (meId) {
        peersRef.current.forEach((peer) => {
          if (meId < peer) void callPeer(peer);
        });
      }
      send('ludo:voice', { matchId, kind: 'state', payload: { muted: false } });
    } catch {
      setError('لم نتمكن من فتح المايك — تحقق من إذن الميكروفون');
    }
  }, [callPeer, matchId, meId, send]);

  const toggleMic = useCallback(() => {
    const local = stream.current;
    if (!local) return;
    const next = !micOn;
    local.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    setMicOn(next);
    send('ludo:voice', { matchId, kind: 'state', payload: { muted: !next } });
  }, [matchId, micOn, send]);

  const toggleBlock = useCallback((peer: string) => {
    setBlocked((current) => {
      const next = { ...current, [peer]: !current[peer] };
      blockedRef.current = next;
      const audio = audios.current.get(peer);
      if (audio) audio.muted = Boolean(next[peer]);
      return next;
    });
  }, []);

  // Signaling: offers, answers, candidates and mute state from the other seats.
  useEffect(() => {
    const off = on('ludo:voice', (data) => {
      if (String(data.matchId) !== matchId) return;
      const from = String(data.from || '');
      if (!from || from === meId) return;
      const kind = String(data.kind || '');
      if (kind === 'state') {
        const muted = Boolean((data.payload as { muted?: boolean } | null)?.muted);
        setTheirMute((current) => ({ ...current, [from]: muted }));
        return;
      }
      if (!activeRef.current) return;
      const pc = ensurePeer(from);
      if (!pc) return;
      void (async () => {
        try {
          if (kind === 'offer') {
            await pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            send('ludo:voice', { matchId, to: from, kind: 'answer', payload: answer });
          } else if (kind === 'answer') {
            await pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
          } else if (kind === 'ice') {
            await pc.addIceCandidate(data.payload as RTCIceCandidateInit);
          }
        } catch {
          // A candidate that arrives before the description is simply dropped.
        }
      })();
    });
    return off;
  }, [on, matchId, meId, ensurePeer, send]);

  // A seat that joins after the mic was opened still gets connected.
  const peerKey = peers.join(',');
  useEffect(() => {
    peersRef.current = peers;
    if (!activeRef.current || !meId) return;
    peers.forEach((peer) => {
      if (meId < peer && !pcs.current.has(peer)) void callPeer(peer);
    });
  }, [peerKey, peers, meId, callPeer]);

  useEffect(() => stop, [stop]);

  return { active, micOn, blocked, theirMute, error, start, stop, toggleMic, toggleBlock };
}
