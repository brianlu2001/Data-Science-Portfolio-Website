import type { ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { AudioToggle } from '@/components/AudioToggle';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';

export default function SiteNav({ left, right }: { left: ReactNode; right?: ReactNode }) {
  const { reducedMotion, toggleMotion } = usePortfolioMotion();
  const label = reducedMotion ? 'Enable animations' : 'Pause animations';
  return (
    <nav className="site-nav" aria-label="Site">
      {left}
      <div className="site-nav-actions">
        <button type="button" onClick={toggleMotion} aria-pressed={!reducedMotion} aria-label={label} title={label} className="nav-button">
          {reducedMotion ? <Play size={18} /> : <Pause size={18} />}
          <span className="nav-label">{reducedMotion ? 'Motion off' : 'Motion on'}</span>
        </button>
        <AudioToggle />
        {right}
      </div>
    </nav>
  );
}
