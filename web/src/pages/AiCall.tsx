import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AiPortrait, { type AiEmotion, type MotionState, type PersonaLook } from '../components/ai/AiPortrait';
import { Icon, useToast } from '../lib/ui';
import {
  getPersona,
  randomPersona,
  sendAiMessage,
  startAiCall,
  toggleFavorite,
  updateAiCall,
  type AiPersona,
} from '../lib/aiPersonas';
import { createListener, speak, sttSupported, ttsSupported, type Listener, type SpeakHandle } from '../lib/aiVoice';
import '../ai-girls.css';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Live AI call: the companion's face is animated on the fly (lips follow her
 * speech, eyes blink, brows react), her voice comes from the device speech
 * engine and the user can answer by microphone or by typing.
 */
export default function AiCall() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const kind: 'video' | 'voice' = search.get('kind') === 'voice' ? 'voice' : 'video';
  const navigate = useNavigate();
  const toast = useToast();

  const [persona, setPersona] = useState<AiPersona | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [caption, setCaption] = useState('');
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [simulated, setSimulated] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const motion = useRef<MotionState>({ mouth: 0, blink: 0, emotion: 'neutral', sway: 0 });
  const speaking = useRef(false);
  const speechRef = useRef<SpeakHandle | null>(null);
  const listenerRef = useRef<Listener | null>(null);
  const callRef = useRef<string | null>(null);
  const secondsRef = useRef(0);
  const turnsRef = useRef(0);
  const historyRef = useRef<Turn[]>([]);
  const mutedRef = useRef(false);
  const personaRef = useRef<AiPersona | null>(null);

  mutedRef.current = muted;
  personaRef.current = persona;

  const play = useCallback((text: string, voice: AiPersona, emotion: AiEmotion) => {
    motion.current.emotion = emotion;
    setCaption(text);
    speechRef.current?.stop();
    if (mutedRef.current) {
      speaking.current = false;
      return;
    }
    speaking.current = true;
    const handle = speak(text, {
      pitch: voice.voicePitch,
      rate: voice.voiceRate,
      onBoundary: () => {
        motion.current.mouth = 1;
      },
      onEnd: () => {
        speaking.current = false;
      },
    });
    speechRef.current = handle;
    setSimulated(handle.simulated);
  }, []);

  // 1: open the persona and start the call
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setError(null);
      setPersona(null);
      setTurns([]);
      setCaption('');
      setSeconds(0);
      secondsRef.current = 0;
      turnsRef.current = 0;
      historyRef.current = [];
      try {
        const loaded = await getPersona(id);
        if (cancelled) return;
        setPersona(loaded.persona);
        const started = await startAiCall(loaded.persona.id, kind, sttSupported() ? 'voice' : 'text');
        if (cancelled) return;
        callRef.current = started.call.id;
        if (started.greeting) {
          const turn: Turn = { role: 'assistant', content: started.greeting };
          setTurns([turn]);
          historyRef.current = [turn];
          turnsRef.current = 1;
          play(started.greeting, loaded.persona, 'happy');
        }
      } catch (cause) {
        if (!cancelled) setError((cause as Error).message);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [id, kind, play]);

  // 2: call timer
  useEffect(() => {
    const timer = setInterval(() => {
      secondsRef.current += 1;
      setSeconds(secondsRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 3: the animation loop that keeps the face alive
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let blinkUntil = 0;
    let nextBlink = performance.now() + 2400;
    const loop = (now: number) => {
      const delta = Math.min(64, now - last);
      last = now;
      const state = motion.current;
      state.sway += delta * 0.00055;
      if (speaking.current) {
        state.mouth = 0.28 + 0.5 * Math.abs(Math.sin(now * 0.019)) + Math.random() * 0.14;
      } else {
        state.mouth = Math.max(0, state.mouth - delta * 0.007);
      }
      if (now > nextBlink) {
        blinkUntil = now + 120;
        nextBlink = now + 2200 + Math.random() * 3400;
      }
      state.blink = now < blinkUntil ? 1 : Math.max(0, state.blink - delta * 0.012);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  // 4: hang up when the screen closes
  useEffect(
    () => () => {
      speechRef.current?.stop();
      listenerRef.current?.stop();
      const callId = callRef.current;
      if (callId) {
        void updateAiCall(callId, {
          seconds: secondsRef.current,
          turns: turnsRef.current,
          ended: true,
        }).catch(() => undefined);
        callRef.current = null;
      }
    },
    []
  );

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      const callId = callRef.current;
      const current = personaRef.current;
      if (!text || !callId || !current) return;
      setInput('');
      setCaption('');
      const userTurn: Turn = { role: 'user', content: text };
      setTurns((current_) => [...current_, userTurn]);
      historyRef.current = [...historyRef.current, userTurn];
      turnsRef.current += 1;
      setBusy(true);
      try {
        const reply = await sendAiMessage(callId, text, historyRef.current.slice(-8));
        const assistantTurn: Turn = { role: 'assistant', content: reply.text };
        setTurns((current_) => [...current_, assistantTurn]);
        historyRef.current = [...historyRef.current, assistantTurn];
        turnsRef.current += 1;
        play(reply.text, current, reply.emotion);
      } catch (cause) {
        toast.push((cause as Error).message, 'error');
      } finally {
        setBusy(false);
      }
    },
    [play, toast]
  );

  const toggleMic = () => {
    if (!sttSupported()) {
      toast.push('هذا المتصفح لا يدعم التعرّف على الصوت — استخدم مربع الكتابة', 'error');
      return;
    }
    if (listening) {
      listenerRef.current?.stop();
      setListening(false);
      return;
    }
    speechRef.current?.stop();
    speaking.current = false;
    const listener = createListener({
      onInterim: (text) => setCaption(text),
      onFinal: (text) => {
        setListening(false);
        void send(text);
      },
      onError: (message) => {
        setListening(false);
        if (message === 'not-allowed' || message === 'service-not-allowed') {
          toast.push('لم يتم السماح بالوصول إلى الميكروفون', 'error');
        }
      },
      onEnd: () => setListening(false),
    });
    listenerRef.current = listener;
    setListening(true);
    listener.start();
  };

  const hangUp = useCallback(
    async (goBack = true) => {
      speechRef.current?.stop();
      listenerRef.current?.stop();
      speaking.current = false;
      setListening(false);
      const callId = callRef.current;
      if (callId) {
        callRef.current = null;
        try {
          await updateAiCall(callId, {
            seconds: secondsRef.current,
            turns: turnsRef.current,
            ended: true,
          });
        } catch {
          /* the history row is best-effort */
        }
      }
      if (goBack) navigate('/ai-girls');
    },
    [navigate]
  );

  const switchPersona = async () => {
    const current = personaRef.current;
    setBusy(true);
    try {
      const next = await randomPersona(current?.gender || 'female', current?.id);
      await hangUp(false);
      navigate(`/ai-call/${next.persona.id}?kind=${kind}`, { replace: true });
    } catch (cause) {
      toast.push((cause as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onFavorite = async () => {
    const current = personaRef.current;
    if (!current) return;
    try {
      const response = await toggleFavorite(current.id);
      setPersona({ ...current, isFavorite: response.favorite });
    } catch (cause) {
      toast.push((cause as Error).message, 'error');
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  if (error) {
    return (
      <div className="ai-call-screen">
        <div className="card center">
          <p>{error}</p>
          <button className="btn btn-primary btn-block" onClick={() => navigate('/ai-girls')}>
            رجوع إلى الشخصيات
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`ai-call-screen ${kind === 'voice' ? 'voice-only' : ''}`}>
      <header className="ai-call-top">
        <button type="button" className="icon-btn plain" onClick={() => void hangUp()} aria-label="رجوع">
          <Icon name="arrowLeft" size={18} />
        </button>
        <div className="ai-call-who">
          <b>{persona?.name || '...'}</b>
          <span className="tiny">{persona ? `${persona.age} سنة • ${persona.dialect}` : 'جارٍ الاتصال'}</span>
        </div>
        <span className="ai-call-timer">{mm}:{ss}</span>
      </header>

      <div className="ai-call-stage">
        {persona ? (
          <div className={`ai-call-portrait ${listening ? 'listening' : ''}`}>
            <AiPortrait look={persona.look as PersonaLook} size={300} motion={motion} />
            <span className="ai-call-badge">AI • شخصية افتراضية</span>
            <button
              type="button"
              className={`ai-star call ${persona.isFavorite ? 'on' : ''}`}
              onClick={() => void onFavorite()}
              aria-label="المفضلة"
            >
              <Icon name="star" size={16} />
            </button>
          </div>
        ) : (
          <div className="ai-call-loading">
            <span className="spinner" />
          </div>
        )}

        <div className="ai-call-caption">
          {caption || (listening ? 'أنا أسمعك...' : busy ? 'تفكر...' : 'اضغط المايك وتكلم، أو اكتب رسالتك')}
        </div>
      </div>

      <div className="ai-call-transcript">
        {turns.slice(-6).map((turn, index) => (
          <div key={`${turn.role}-${index}`} className={`ai-turn ${turn.role}`}>
            {turn.content}
          </div>
        ))}
      </div>

      <div className="ai-call-controls">
        <button
          type="button"
          className={`ai-ctrl ${listening ? 'on' : ''}`}
          onClick={toggleMic}
          aria-pressed={listening}
        >
          <Icon name={listening ? 'mic' : 'mic'} size={18} />
          <span className="tiny">{listening ? 'أوقف' : 'المايك'}</span>
        </button>
        <button
          type="button"
          className={`ai-ctrl ${muted ? 'on' : ''}`}
          onClick={() => {
            const next = !muted;
            setMuted(next);
            if (next) {
              speechRef.current?.stop();
              speaking.current = false;
            }
          }}
          aria-pressed={muted}
        >
          <Icon name="bell" size={18} />
          <span className="tiny">{muted ? 'الصوت مكتوم' : 'الصوت'}</span>
        </button>
        <button type="button" className="ai-ctrl end" onClick={() => void hangUp()}>
          <Icon name="phone" size={18} />
          <span className="tiny">إنهاء</span>
        </button>
        <button type="button" className="ai-ctrl" disabled={busy} onClick={() => void switchPersona()}>
          <Icon name="sparkle" size={18} />
          <span className="tiny">شخصية أخرى</span>
        </button>
      </div>

      <form
        className="ai-call-input"
        onSubmit={(event) => {
          event.preventDefault();
          void send(input);
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={sttSupported() ? 'اكتب رسالتك أيضاً...' : 'اكتب رسالتك (الصوت غير مدعوم هنا)'}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}>
          إرسال
        </button>
      </form>

      <p className="ai-call-note">
        {simulated || !ttsSupported()
          ? 'الصوت غير متاح على هذا المتصفح — الرد يظهر نصياً مع تحريك الشفاه.'
          : 'مكالمة مع شخصية ذكاء اصطناعي — الصوت من محرّك جهازك.'}
      </p>
    </div>
  );
}
