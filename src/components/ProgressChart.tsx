import type { SubjectScore } from '../types/school';

interface ProgressChartProps {
  scores: SubjectScore[];
  title?: string;
}

export function ProgressChart({ scores, title = 'Average Performance Across Terms' }: ProgressChartProps) {
  const groupMap = new Map<string, { label: string; sub: string; totals: number[] }>();
  for (const sc of scores) {
    const key = `${sc.sessionId}::${sc.termId}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.totals.push(sc.total);
    } else {
      groupMap.set(key, {
        label: sc.className,
        sub: `${sc.sessionName.slice(2, 4)}/${sc.sessionName.slice(7, 9)} ${sc.termName}`,
        totals: [sc.total],
      });
    }
  }

  const points = Array.from(groupMap.values()).map((g) => ({
    label: g.label,
    sub: g.sub,
    avg: Math.round((g.totals.reduce((a, b) => a + b, 0) / g.totals.length) * 10) / 10,
  }));

  if (points.length === 0) {
    return (
      <div className="p-6 text-center text-sm text-[#5E547A] border border-[#E4DCF8] rounded-2xl bg-white">
        No multi-term scores recorded yet.
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const padL = 42;
  const padR = 24;
  const padT = 22;
  const padB = 46;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  const coords = points.map((p, i) => {
    const x = points.length === 1 ? padL + chartW / 2 : padL + (i / (points.length - 1)) * chartW;
    const clamped = Math.max(40, Math.min(100, p.avg));
    const y = padT + ((100 - clamped) / 60) * chartH;
    return { ...p, x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${padT + chartH} L ${coords[0].x} ${padT + chartH} Z`
      : '';

  return (
    <div className="bg-white border border-[#E4DCF8] rounded-2xl p-5">
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1F1635]">{title}</h3>
          <p className="text-xs text-[#5E547A] mt-0.5">Calculated from stored illustrative demo results</p>
        </div>
        <span className="text-xs font-mono font-semibold text-[#5E2FD6] tabular-nums">
          Latest: {points[points.length - 1].avg.toFixed(1)}%
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[360px] h-auto" role="img" aria-label={title}>
          {[40, 60, 80, 100].map((tick) => {
            const y = padT + ((100 - tick) / 60) * chartH;
            return (
              <g key={tick}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E4DCF8" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-[#5E547A]" fontSize="11" fontFamily="IBM Plex Mono">
                  {tick}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="#5E2FD6" fillOpacity="0.10" />}
          {coords.length > 1 && (
            <path d={linePath} fill="none" stroke="#5E2FD6" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          )}

          {coords.map((c) => (
            <g key={`${c.label}-${c.sub}`}>
              <circle cx={c.x} cy={c.y} r="5.5" fill="#F5B71A" stroke="#4B1FA6" strokeWidth="2.5" />
              <text x={c.x} y={c.y - 12} textAnchor="middle" className="fill-[#28115B]" fontSize="11" fontWeight="700" fontFamily="IBM Plex Mono">
                {c.avg.toFixed(1)}%
              </text>
              <text x={c.x} y={padT + chartH + 18} textAnchor="middle" className="fill-[#1F1635]" fontSize="11" fontWeight="600">
                {c.label}
              </text>
              <text x={c.x} y={padT + chartH + 33} textAnchor="middle" className="fill-[#5E547A]" fontSize="10" fontFamily="IBM Plex Mono">
                {c.sub}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
