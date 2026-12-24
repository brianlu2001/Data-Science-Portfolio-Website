import { useEffect, useRef, useState } from 'react';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';
import { useQuality } from '@/lib/device';
import { metal } from './engine';
import type { FormKey } from './forms';
import Poster from './Poster';

/** A single metal form, used away from the project sequence. */
export default function MetalObject({ form, className = '' }: { form: FormKey; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const quality = useQuality();
  const { reducedMotion } = usePortfolioMotion();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (quality === 'still' || !host.current) return;
    const engine = metal();
    engine.prepare(form);
    const detach = engine.attach(host.current, () => ({ from: form, to: form, mix: 0 }), reducedMotion, () => setReady(true));
    return () => { detach(); setReady(false); };
  }, [form, quality, reducedMotion]);

  return (
    <div ref={host} className={`metal-object ${className}`}>
      {(quality === 'still' || !ready) && <Poster form={form} wait={quality !== 'still'} />}
    </div>
  );
}
