import { forwardRef, useId } from 'react';
import { outlineOf, posterFor, type FormKey } from './forms';

/** The view box that frames an outline, measured once from its numbers. */
const boxes = new Map<string, string>();
function boxOf(path: string) {
  let box = boxes.get(path);
  if (!box) {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    probe.setAttribute('style', 'position:absolute;visibility:hidden;width:0;height:0');
    shape.setAttribute('d', path); probe.append(shape); document.body.append(probe);
    const { x, y, width, height } = shape.getBBox();
    probe.remove();
    const size = Math.max(width, height * 1.16) * 1.3 || 1;
    boxes.set(path, box = `${x + width / 2 - size / 2} ${y + height / 2 - size / 2} ${size} ${size}`);
  }
  return box;
}

/** A still picture of a form: a prepared render, or a brushed-metal drawing for icons cast later. */
const Poster = forwardRef<HTMLSpanElement, { form: FormKey; wait?: boolean }>(function Poster({ form, wait }, ref) {
  const path = outlineOf(form), id = useId();
  return (
    <span ref={ref} className="metal-poster" data-wait={wait || undefined} aria-hidden="true">
      {path ? (
        <svg viewBox={boxOf(path)}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0.35" y2="1">
              {[['0', '#eaf5ff'], ['.2', '#7fb4ee'], ['.42', '#12306b'], ['.55', '#2f6fd0'], ['.68', '#f2f9ff'], ['.8', '#3f74bd'], ['1', '#0a1d45']].map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />)}
            </linearGradient>
          </defs>
          <path d={path} fillRule="evenodd" fill={`url(#${id})`} stroke="#bcdcff" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : <img src={posterFor(form)} alt="" />}
    </span>
  );
});
export default Poster;
