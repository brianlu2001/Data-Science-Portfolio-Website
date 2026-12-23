import { Volume2, VolumeX } from 'lucide-react';
import { score, useSound } from '@/audio/score';

export function AudioToggle() {
  const sound = useSound();
  const on = sound !== 'off';
  return (
    <button type="button" data-audio-toggle onClick={score.toggle} aria-pressed={on} className="nav-button"
      aria-label={on ? 'Turn sound off' : 'Turn sound on'} title={on ? 'Turn sound off' : 'Turn sound on'}>
      {on ? <Volume2 size={18} /> : <VolumeX size={18} />}
      <span className="nav-label">{sound === 'loading' ? 'Tuning' : on ? 'Sound on' : 'Sound off'}</span>
    </button>
  );
}
