import { useMemo } from "react";
import type { Analysis, LevelKey } from "@/lib/trace/engine";

type Props = {
  analysis: Analysis;
  focusId: string | null;
  depth: 1 | 2;
  chainId: string | null;
  onFocus: (id: string) => void;
};

const W = 920;
const H = 560;

function levelColor(level: LevelKey): string {
  if (level === "high") return "var(--color-high)";
  if (level === "medium") return "var(--color-mid)";
  return "var(--color-low)";
}

function layoutForce(ids: string[], links: { a: string; b: string }[]) {
  const pos = new Map<string, { x: number; y: number }>();
  const vel = new Map<string, { x: number; y: number }>();
  ids.forEach((id, i) => {
    const ang = (i / Math.max(1, ids.length)) * Math.PI * 2;
    const rad = Math.min(W, H) * (ids.length > 24 ? 0.36 : 0.28);
    pos.set(id, { x: W / 2 + Math.cos(ang) * rad, y: H / 2 + Math.sin(ang) * rad * 0.72 });
    vel.set(id, { x: 0, y: 0 });
  });
  const steps = ids.length > 40 ? 90 : 140;
  for (let iter = 0; iter < steps; iter++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const A = pos.get(ids[i])!;
        const B = pos.get(ids[j])!;
        const dx = A.x - B.x;
        const dy = A.y - B.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = 1400 / (dist * dist);
        const va = vel.get(ids[i])!;
        const vb = vel.get(ids[j])!;
        va.x += (dx / dist) * force;
        va.y += (dy / dist) * force;
        vb.x -= (dx / dist) * force;
        vb.y -= (dy / dist) * force;
      }
    }
    for (const link of links) {
      const A = pos.get(link.a);
      const B = pos.get(link.b);
      if (!A || !B) continue;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = (dist - 120) * 0.018;
      const va = vel.get(link.a)!;
      const vb = vel.get(link.b)!;
      va.x += (dx / dist) * f;
      va.y += (dy / dist) * f;
      vb.x -= (dx / dist) * f;
      vb.y -= (dy / dist) * f;
    }
    for (const id of ids) {
      const p = pos.get(id)!;
      const v = vel.get(id)!;
      v.x += (W / 2 - p.x) * 0.012;
      v.y += (H / 2 - p.y) * 0.012;
      v.x *= 0.8;
      v.y *= 0.8;
      p.x = Math.max(48, Math.min(W - 48, p.x + Math.max(-18, Math.min(18, v.x))));
      p.y = Math.max(46, Math.min(H - 46, p.y + Math.max(-18, Math.min(18, v.y))));
    }
  }
  return pos;
}

export function GraphPane({ analysis, focusId, depth, chainId, onFocus }: Props) {
  const model = useMemo(() => {
    const accById = new Map(analysis.accounts.map((a) => [a.id, a]));
    const chain = analysis.chains.find((c) => c.id === chainId) ?? null;
    let ids: string[] = [];
    if (chain) {
      ids = [...chain.accounts];
    } else if (focusId) {
      const seen = new Set<string>([focusId]);
      let frontier = [focusId];
      for (let step = 0; step < depth; step++) {
        const next: string[] = [];
        for (const id of frontier) {
          for (const edge of analysis.edges) {
            const other = edge.from === id ? edge.to : edge.to === id ? edge.from : null;
            if (other && !seen.has(other)) {
              seen.add(other);
              next.push(other);
            }
          }
        }
        frontier = next;
      }
      ids = [...seen];
    } else {
      const set = new Set<string>();
      for (const acc of analysis.accounts) if (acc.score >= 70) set.add(acc.id);
      for (const item of analysis.chains) for (const id of item.accounts) set.add(id);
      ids = [...set];
    }

    const idSet = new Set(ids);
    const chainPairs = new Set<string>();
    if (chain) {
      for (let i = 0; i < chain.accounts.length - 1; i++) {
        chainPairs.add(`${chain.accounts[i]}|${chain.accounts[i + 1]}`);
      }
    }
    const links = analysis.edges.filter((edge) => {
      if (!idSet.has(edge.from) || !idSet.has(edge.to)) return false;
      if (chain) return chainPairs.has(`${edge.from}|${edge.to}`);
      if (focusId) return true;
      return edge.score >= 55 || chainPairs.has(`${edge.from}|${edge.to}`);
    });

    let pos: Map<string, { x: number; y: number }>;
    if (chain && chain.accounts.length > 1) {
      pos = new Map();
      chain.accounts.forEach((id, i) => {
        const x = 70 + (i * (W - 140)) / (chain.accounts.length - 1);
        pos.set(id, { x, y: H / 2 });
      });
    } else {
      pos = layoutForce(
        ids,
        links.map((edge) => ({ a: edge.from, b: edge.to })),
      );
    }

    return { ids, links, pos, accById, chain };
  }, [analysis, focusId, depth, chainId]);

  if (!model.ids.length) {
    return (
      <p className="rounded-lg border border-line bg-surface px-4 py-8 text-center text-sm text-muted">
        На этом срезе нет счетов для графа.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-bg">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[420px] w-full lg:h-[560px]" role="img" aria-label="Граф связей между счетами">
        <defs>
          <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L8,3 L0,6 Z" fill="var(--color-muted)" />
          </marker>
          <marker id="arrow-hot" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L8,3 L0,6 Z" fill="var(--color-accent)" />
          </marker>
        </defs>
        {model.links.map((edge) => {
          const a = model.pos.get(edge.from);
          const b = model.pos.get(edge.to);
          if (!a || !b) return null;
          const hot = edge.score >= 70 || model.chain != null;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const pad = 30;
          return (
            <line
              key={`${edge.from}-${edge.to}`}
              x1={a.x + (dx / dist) * pad}
              y1={a.y + (dy / dist) * pad}
              x2={b.x - (dx / dist) * pad}
              y2={b.y - (dy / dist) * pad}
              stroke={hot ? "var(--color-accent)" : "var(--color-line)"}
              strokeWidth={hot ? 2.2 : 1}
              markerEnd={hot ? "url(#arrow-hot)" : "url(#arrow)"}
            />
          );
        })}
        {model.ids.map((id) => {
          const p = model.pos.get(id);
          const acc = model.accById.get(id);
          if (!p || !acc) return null;
          const selected = id === focusId;
          return (
            <g key={id} onClick={() => onFocus(id)} className="cursor-pointer">
              <circle
                cx={p.x}
                cy={p.y}
                r={selected ? 26 : 22}
                fill="var(--color-surface)"
                stroke={levelColor(acc.level)}
                strokeWidth={selected ? 4 : 2.5}
              />
              <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="12" fill="var(--color-fg)" fontFamily="IBM Plex Mono, ui-monospace, monospace">
                {acc.score}
              </text>
              <text x={p.x} y={p.y + 40} textAnchor="middle" fontSize="11" fill="var(--color-muted)" fontFamily="IBM Plex Mono, ui-monospace, monospace">
                {id}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-4 border-t border-line px-4 py-3 text-xs text-muted">
        <span className="inline-flex items-center gap-2"><i className="inline-block size-2.5 rounded-full bg-high" /> высокий</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block size-2.5 rounded-full bg-mid" /> средний</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block size-2.5 rounded-full bg-low" /> низкий</span>
        <span>Стрелка — направление денег. Число в узле — скор счёта.</span>
      </div>
    </div>
  );
}
