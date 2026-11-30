/** The big mic: hold to talk, or tap to start and tap again to stop. */
import { useRef } from 'react';
import type { useVoice } from '../hooks/useVoice';

const HOLD_MS = 450;

export function MicButton({ voice, disabled, onDisabledTap }: { voice: ReturnType<typeof useVoice>; disabled: boolean; onDisabledTap: () => void }) {
  const pressedAt = useRef<number | null>(null);
  const recording = voice.state === 'listening' || voice.state === 'starting';

  const down = (e: React.PointerEvent) => {
    if (disabled) return onDisabledTap();
    if (voice.state === 'transcribing') return;
    if (recording) return voice.stop(); // second tap
    e.currentTarget.setPointerCapture(e.pointerId);
    pressedAt.current = Date.now();
    void voice.start();
  };
  const up = () => {
    // A long press releases to stop; a quick tap keeps recording until the next tap.
    if (pressedAt.current && Date.now() - pressedAt.current > HOLD_MS) voice.stop();
    pressedAt.current = null;
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative">
        {recording && (
          <>
            <span className="pulse-ring absolute inset-0 rounded-full bg-red-500" />
            <span className="pointer-events-none absolute inset-0 rounded-full bg-red-400/40" style={{ transform: `scale(${1 + voice.level * 0.45})` }} />
          </>
        )}
        <button
          className={`relative flex size-32 touch-none items-center justify-center rounded-full text-white shadow-lg select-none ${recording ? 'bg-red-700' : disabled ? 'bg-stone-500' : 'bg-brand'}`}
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          // Keyboard activation has detail 0; pointer input is handled above.
          onClick={(e) => { if (e.detail === 0) { if (disabled) onDisabledTap(); else if (recording) voice.stop(); else void voice.start(); } }}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
          aria-pressed={recording}
        >
          {recording ? (
            <span className="size-10 rounded-lg bg-white" />
          ) : (
            <svg viewBox="0 0 24 24" className="size-16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
              <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
            </svg>
          )}
        </button>
      </div>
      <p className="min-h-6 text-sm font-semibold" aria-live="polite">
        {voice.state === 'transcribing' ? 'Understanding…'
          : recording ? `● ${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, '0')}  Release or tap to stop`
          : disabled ? 'Voice parsing is off' : 'Hold or tap to speak'}
      </p>
      {recording && voice.partial && <p className="max-w-xs text-center text-sm text-stone-700">{voice.partial}</p>}
    </div>
  );
}
