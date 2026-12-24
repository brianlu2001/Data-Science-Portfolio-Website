import { bake, reach } from '@shared/model';
// Fills the distance field away from the page, so scrolling never waits for it.
self.onmessage = ({ data: { id, rows, size } }: MessageEvent<{ id: number; rows: Float32Array; size: number }>) => {
  const field = bake(rows, size), near = reach(rows, 48);
  (self as unknown as Worker).postMessage({ id, field, near }, [field.buffer, near.buffer]);
};
