import { useEffect, useRef } from 'react';
import { BotVideoStage, BotVoice } from './BotCall';
import { useCall } from '../lib/call';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { Avatar, formatCoins, formatDuration, Icon, useToast } from '../lib/ui';
import { GenderBadge } from './GenderPicker';

const WAVE_BARS = 9;

export function CallOverlay() {
  const {
    phase,
    call,
    incoming,
    elapsed,
    cost,
    balance,
    summary,
    muted,
    speaker,
    cameraOn,
    localStream,
    remoteStream,
    mediaError,
    accept,
    reject,
    cancel,
    end,
    dismiss,
    toggleMute,
    toggleSpeaker,
    toggleCamera,
    switchCamera,
    searchAgain,
  } = useCall();
  const { t } = useI18n();
  const toast = useToast();
  const localVideo = useRef<HTMLVideoElement | null>(null);
  const remoteVideo = useRef<HTMLVideoElement | null>(null);
  const remoteAudio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (localVideo.current && localStream) localVideo.current.srcObject = localStream;
  }, [localStream, phase]);

  useEffect(() => {
    if (remoteVideo.current && remoteStream) {
      remoteVideo.current.srcObject = remoteStream;
      void remoteVideo.current.play().catch(() => undefined);
    }
  }, [remoteStream, phase]);

  // Voice calls have no <video> on screen — without this element the other
  // side's audio never reaches the speaker.
  useEffect(() => {
    if (remoteAudio.current && remoteStream) {
      remoteAudio.current.srcObject = remoteStream;
      void remoteAudio.current.play().catch(() => undefined);
    }
  }, [remoteStream, phase]);

  useEffect(() => {
    const volume = speaker ? 1 : 0.35;
    if (remoteVideo.current) remoteVideo.current.volume = volume;
    if (remoteAudio.current) remoteAudio.current.volume = volume;
  }, [speaker, remoteStream]);

  if (phase === 'idle') return null;

  const peer = incoming?.peer ?? call?.peer ?? null;
  const kind = incoming?.kind ?? call?.kind ?? 'voice';
  const isVideo = kind === 'video';
  const isBotPeer = Boolean(call?.isBot);

  /** «الاتصال العشوائي»: report or block the stranger, then hang up. */
  const safety = async (action: 'report' | 'block') => {
    if (!peer?.id) return;
    try {
      if (action === 'report') {
        await api(`/users/${peer.id}/report`, {
          method: 'POST',
          body: { reason: 'مكالمة عشوائية', details: 'بلاغ أثناء مكالمة عشوائية' },
        });
        toast.push('تم إرسال البلاغ إلى الإدارة', 'success');
      } else {
        const response = await api<{ blocked: boolean }>(`/users/${peer.id}/block`, { method: 'POST' });
        toast.push(response.blocked ? 'تم حظر المستخدم' : 'تم إلغاء الحظر', 'success');
      }
      await end();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  if (phase === 'incoming' && incoming) {
    return (
      <div className="call-screen">
        <div className="call-top">
          <div className="pulse-wrap">
            <span className="pulse-ring" />
            <span className="pulse-ring delay" />
            <Avatar user={peer} size={132} />
          </div>
          <div className="call-peer-name">
            {incoming.peer.displayName} <GenderBadge gender={incoming.peer.gender} size={14} />
          </div>
          <div className="call-status">
            {t('incomingCall')} • {isVideo ? t('videoCall') : t('voiceCall')}
          </div>
          <div className="wave">
            {Array.from({ length: WAVE_BARS }).map((_, index) => (
              <span key={index} style={{ animationDelay: `${index * 0.09}s` }} />
            ))}
          </div>
          <div className={`pill ${incoming.isFree ? 'pill-green' : 'pill-gold'}`} style={{ marginTop: 14 }}>
            <Icon name={incoming.isFree ? 'gift' : 'coins'} size={14} />
            {incoming.isFree
              ? t('freeCallBadge')
              : `${incoming.ratePerMinute} ${t('coins')} / ${t('minutes')}`}
          </div>
        </div>
        <div className="call-controls">
          <div className="incoming-actions">
            <div style={{ textAlign: 'center' }}>
              <button className="ctrl ctrl-lg ctrl-reject" onClick={() => void reject()} aria-label="reject">
                <Icon name="phoneOff" size={26} />
              </button>
              <div className="incoming-label">{t('reject')}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <button className="ctrl ctrl-lg ctrl-accept" onClick={() => void accept()} aria-label="accept">
                <Icon name={isVideo ? 'video' : 'phone'} size={26} />
              </button>
              <div className="incoming-label">{t('accept')}</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'ended') {
    const endedFree = summary?.isFree ?? false;
    return (
      <div className="call-screen" onClick={dismiss}>
        <div className="call-top" style={{ marginTop: 'auto', marginBottom: 'auto' }}>
          <Avatar user={peer} size={110} />
          <div className="call-peer-name">
            {summary?.status === 'rejected'
              ? t('callRejected')
              : summary?.status === 'missed'
                ? t('callMissed')
                : t('callEnded')}
          </div>
          <div className="call-timer">{formatDuration(summary?.durationSeconds ?? 0)}</div>
          <div className={`pill ${endedFree ? 'pill-green' : 'pill-gold'}`}>
            {endedFree
              ? t('freeCallBadge')
              : `${formatCoins(summary?.coinsCharged ?? 0)} ${t('coins')}`}
          </div>
          {summary?.balance !== null && summary?.balance !== undefined ? (
            <div className="tiny muted">
              {t('balance')}: {formatCoins(summary.balance)} {t('coins')}
            </div>
          ) : null}
          {call?.random ? (
            <button
              className="btn btn-primary"
              style={{ marginTop: 12 }}
              onClick={(event) => {
                event.stopPropagation();
                void searchAgain();
              }}
            >
              <Icon name="users" size={16} /> مستخدم آخر
            </button>
          ) : null}
          <button className="btn btn-outline" style={{ marginTop: 10 }} onClick={dismiss}>
            {t('close')}
          </button>
        </div>
      </div>
    );
  }

  // 'connecting' is already an accepted, billable call: it needs real hang-up controls,
  // not the "cancel" button used before the other side picks up.
  const inProgress = phase === 'active' || phase === 'connecting';
  const statusLabel =
    phase === 'outgoing'
      ? t('calling')
      : phase === 'connecting'
        ? t('connecting')
        : t('callConnected');

  return (
    <div className="call-screen">
      {inProgress && isVideo ? (
        <div className="call-video-area">
          {isBotPeer ? (
            <BotVideoStage active={inProgress} muted={muted} />
          ) : remoteStream ? (
            <video ref={remoteVideo} className="remote" autoPlay playsInline />
          ) : (
            <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
              <Avatar user={peer} size={140} />
            </div>
          )}
          <div className="scrim" />
        </div>
      ) : null}

      {inProgress && !isVideo && !isBotPeer ? (
        <audio ref={remoteAudio} autoPlay style={{ display: 'none' }} />
      ) : null}

      {inProgress && !isVideo && isBotPeer ? <BotVoice active={inProgress} muted={muted} /> : null}

      {inProgress && isVideo && localStream ? (
        <div className="pip">
          <video ref={localVideo} autoPlay playsInline muted />
        </div>
      ) : null}

      {inProgress && isVideo ? (
        <div className="video-hud">
          <span className="hud-pill">
            <Icon name="clock" size={13} /> {formatDuration(elapsed)}
          </span>
          <span className="hud-pill gold">
            {call?.isFree ? t('freeCallBadge') : `-${formatCoins(cost)} ${t('coins')}`}
          </span>
          {mediaError ? <span className="hud-pill error">{mediaError}</span> : null}
        </div>
      ) : (
        <div className="call-top" style={{ marginTop: 40 }}>
          <div className="pulse-wrap">
            {!inProgress ? <span className="pulse-ring" /> : null}
            <Avatar user={peer} size={132} />
          </div>
          <div className="call-peer-name">
            {peer?.displayName ?? '—'} <GenderBadge gender={peer?.gender} size={14} />
          </div>
          <div className="call-status">{statusLabel}</div>
          <div className="call-timer">{formatDuration(elapsed)}</div>
          <div className="call-cost">
            {call?.isFree
              ? t('freeCallBadge')
              : `${formatCoins(cost)} ${t('coins')} • ${call?.ratePerMinute ?? 100} ${t('perMinute')}`}
          </div>
          {!call?.isFree ? (
            <div className="tiny muted">
              {t('balance')}: {formatCoins(balance)} {t('coins')}
            </div>
          ) : null}
          {mediaError ? (
            <div className="tiny" style={{ color: '#fca5a5', maxWidth: 280, textAlign: 'center' }}>
              {mediaError}
            </div>
          ) : null}
        </div>
      )}

      {inProgress && call?.random ? (
        <div className="call-safety">
          <button type="button" onClick={() => void safety('report')}>
            <Icon name="alert" size={13} /> إبلاغ
          </button>
          <button type="button" className="danger" onClick={() => void safety('block')}>
            <Icon name="ban" size={13} /> حظر
          </button>
        </div>
      ) : null}

      <div className="call-controls">
        {!inProgress ? (
          <div className="incoming-actions">
            <button className="ctrl ctrl-lg ctrl-reject" onClick={() => void cancel()} aria-label="cancel">
              <Icon name="phoneOff" size={26} />
            </button>
          </div>
        ) : (
          <div className="controls-row">
            <button
              className={`ctrl ${muted ? 'on' : ''}`}
              onClick={toggleMute}
              aria-label="mute"
              title={t('mute')}
            >
              <Icon name={muted ? 'micOff' : 'mic'} size={22} />
            </button>
            <button
              className={`ctrl ${speaker ? 'on' : ''}`}
              onClick={toggleSpeaker}
              aria-label="speaker"
              title={t('speaker')}
            >
              <Icon name={speaker ? 'volume' : 'volumeOff'} size={22} />
            </button>
            {isVideo ? (
              <>
                <button
                  className={`ctrl ${cameraOn ? '' : 'on'}`}
                  onClick={toggleCamera}
                  aria-label="camera"
                  title={t('camera')}
                >
                  <Icon name={cameraOn ? 'camera' : 'cameraOff'} size={22} />
                </button>
                <button className="ctrl" onClick={() => void switchCamera()} aria-label="switch camera">
                  <Icon name="switchCam" size={22} />
                </button>
              </>
            ) : null}
            <button className="ctrl ctrl-reject" onClick={() => void end()} aria-label="end">
              <Icon name="phoneOff" size={24} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
