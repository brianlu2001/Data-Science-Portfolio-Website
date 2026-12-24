import { useEffect, useState } from 'react';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';

const ROLES = ['AI Engineer', 'Data Scientist', 'Machine Learning Engineer', 'Forward Deployed Engineer', 'Tech Consultant', 'AI Practitioner', 'Hip-hop Dancer', 'Homecook'];

/** Types each role, holds it, deletes it and moves to the next. */
export default function RoleTypewriter() {
  const { reducedMotion } = usePortfolioMotion();
  const [text, setText] = useState('');

  useEffect(() => {
    if (reducedMotion) return;
    let role = 0, length = 0, deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      length += deleting ? -1 : 1;
      setText(ROLES[role].slice(0, length));
      let delay = deleting ? 38 : 85;
      if (!deleting && length === ROLES[role].length) { deleting = true; delay = 1700; }
      else if (deleting && length === 0) { deleting = false; role = (role + 1) % ROLES.length; delay = 350; }
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, 1500); // let the opening finish first
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  return (
    <p className="roles">
      <span className="sr-only">{ROLES.join(', ')}</span>
      <span aria-hidden="true">{reducedMotion ? ROLES[0] : text}<i className="typing-caret" data-still={reducedMotion || undefined} /></span>
    </p>
  );
}
