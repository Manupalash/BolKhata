import { useApp } from '../context';
import { voiceMode, type useVoice } from '../hooks/useVoice';

export function ReplyButton({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const { health } = useApp();
  if (voiceMode(health) === 'none') return null;
  const listening = voice.state === 'listening' || voice.state === 'starting';
  return (
    <button
      className={`btn w-full border-2 ${listening ? 'border-red-700 bg-red-50 text-red-800' : 'border-stone-300 bg-white'}`}
      onClick={() => (listening ? voice.stop() : voice.start(true))}
      disabled={voice.state === 'transcribing'}
    >
      {voice.state === 'transcribing' ? 'Understanding…' : listening ? '● Listening… tap to finish' : '🎤 Reply by voice'}
    </button>
  );
}
