import { useEffect, useRef, useState } from 'react';

// Small line chart. series: [{ name, color, dashed, points: [{ x, y }] }], x is a number.
// Each line is labelled at its end, and touching or hovering reads out the nearest point.
export default function PaceChart({ series, xTicks, format, xLabel, label, height = 190 }) {
  const box = useRef(null);
  const [w, setW] = useState(0);
  const [at, setAt] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const pts = series.flatMap(s => s.points);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = (y1 - y0 || Math.abs(y1) || 1) * 0.12;
  y0 = y0 >= 0 && y0 - pad < 0 ? 0 : y0 - pad; y1 += pad;
  const L = 4, R = 8, T = 10, B = 24;
  const X = x => L + ((x - x0) / (x1 - x0 || 1)) * (w - L - R);
  const Y = y => T + (1 - (y - y0) / (y1 - y0)) * (height - T - B);

  const allX = [...new Set(series.filter(s => !s.dashed).flatMap(s => s.points.map(p => p.x)))].sort((a, b) => a - b);
  function read(e) {
    const r = box.current.getBoundingClientRect();
    const px = e.clientX - r.left;
    if (allX.length) setAt(allX.reduce((a, b) => (Math.abs(X(b) - px) < Math.abs(X(a) - px) ? b : a)));
  }
  const hits = at == null ? [] : series.filter(s => !s.dashed).map(s => ({ s, p: s.points.find(p => p.x === at) })).filter(h => h.p);

  return (
    <div>
      <div ref={box} className="relative select-none" style={{ height, touchAction: 'pan-y' }}
        onPointerMove={read} onPointerDown={read} onPointerLeave={() => setAt(null)}>
        {w > 0 && (
          <svg width={w} height={height} role="img" aria-label={label} className="block">
            {[y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1].map((y, i) => (
              <g key={i}>
                <line x1={L} x2={w - R} y1={Y(y)} y2={Y(y)} stroke="var(--hair)" />
              </g>
            ))}
            {xTicks.map(t => (
              <text key={t.x} x={X(t.x)} y={height - 6} fontSize="11" fill="var(--text-2)"
                textAnchor={X(t.x) < 20 ? 'start' : X(t.x) > w - 24 ? 'end' : 'middle'}>{t.label}</text>
            ))}
            {series.map(s => (
              <path key={s.name} d={s.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('')}
                fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 5' : undefined} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {[y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1].map((y, i) => (
              <g key={i}>
                <text x={L} y={Y(y) - 4} fontSize="11" fill="var(--text-2)" stroke="var(--card)" strokeWidth="3" paintOrder="stroke">{format(y)}</text>
              </g>
            ))}
            {at != null && <line x1={X(at)} x2={X(at)} y1={T} y2={height - B} stroke="var(--text-3)" />}
            {series.filter(s => !s.dashed && s.points.length).map(s => {
              const p = s.points[s.points.length - 1];
              return <circle key={s.name} cx={X(p.x)} cy={Y(p.y)} r="4.5" fill={s.color} stroke="var(--card)" strokeWidth="2" />;
            })}
            {hits.map(({ s, p }) => <circle key={s.name} cx={X(p.x)} cy={Y(p.y)} r="4.5" fill={s.color} stroke="var(--card)" strokeWidth="2" />)}
          </svg>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[12.5px] text-tx-2 min-h-[20px]">
        {at == null ? series.map(s => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <svg width="18" height="4" aria-hidden="true"><line x1="0" x2="18" y1="2" y2="2" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dashed ? '4 4' : undefined} /></svg>{s.name}
          </span>
        )) : <span className="text-tx">{xLabel(at)}: {hits.map(h => `${series.filter(s => !s.dashed).length > 1 ? h.s.name + ' ' : ''}${format(h.p.y)}`).join(', ')}</span>}
      </div>
    </div>
  );
}
