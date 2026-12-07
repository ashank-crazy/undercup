const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[29, 29], [71, 71]],
  3: [[27, 27], [50, 50], [73, 73]],
  4: [[29, 29], [71, 29], [29, 71], [71, 71]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[29, 25], [71, 25], [29, 50], [71, 50], [29, 75], [71, 75]],
};

export function Die({ face, size = 40, gold = false, dim = false, title }: { face: number; size?: number; gold?: boolean; dim?: boolean; title?: string }) {
  return (
    <svg className={"die" + (dim ? " dim" : "")} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={title ?? `a ${face}`}>
      <rect x="5" y="5" width="90" height="90" rx="20" fill={gold ? "#f2b544" : "#fbf7ee"} stroke="#00000040" strokeWidth="3" />
      {(PIPS[face] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={face === 1 ? 13 : 9.5} fill={face === 1 ? "#c2412d" : "#2a1f17"} />
      ))}
    </svg>
  );
}

/** A closed cup with n dice under it. */
export function Cup({ n, size = 44, lifted = false, bare = false }: { n: number; size?: number; lifted?: boolean; bare?: boolean }) {
  return (
    <span className={"cup" + (lifted ? " lifted" : "")} title={`${n} ${n === 1 ? "die" : "dice"} under the cup`}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
        <path d="M14 14h36l-5 40H19z" fill="#3a2418" stroke="#f2b544" strokeWidth="3" strokeLinejoin="round" />
        <rect x="11" y="9" width="42" height="8" rx="3.5" fill="#f2b544" />
        <path d="M22 24h20" stroke="#f2b54455" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {!bare && <b>{n}</b>}
    </span>
  );
}

export function Hand({ dice, face, size = 34 }: { dice: number[]; face?: number; size?: number }) {
  return (
    <span className="hand">
      {dice.map((d, i) => (
        <Die key={i} face={d} size={size} gold={!!face && (d === face || (d === 1 && face !== 1))} />
      ))}
    </span>
  );
}
