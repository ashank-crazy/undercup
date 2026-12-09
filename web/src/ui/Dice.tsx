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
      <rect x="5" y="5" width="90" height="90" rx="20" fill={gold ? "#ffd447" : "#fbf5e6"} stroke="#00000040" strokeWidth="3" />
      {(PIPS[face] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={face === 1 ? 13 : 9.5} fill={face === 1 ? "#e0442a" : "#17122a"} />
      ))}
    </svg>
  );
}

/** A closed cup with n dice under it. */
export function Cup({ n, size = 44, lifted = false, bare = false }: { n: number; size?: number; lifted?: boolean; bare?: boolean }) {
  return (
    <span className={"cup" + (lifted ? " lifted" : "")} title={`${n} ${n === 1 ? "die" : "dice"} under the cup`}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
        <path className="cup-body" d="M14 14h36l-5 40H19z" strokeWidth="3" strokeLinejoin="round" />
        <rect className="cup-rim" x="11" y="9" width="42" height="8" rx="3.5" />
        <path className="cup-line" d="M22 24h20" strokeWidth="2.5" strokeLinecap="round" />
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

let audio: AudioContext | null = null;

/** Two soft knocks, as on a tavern table: your turn, while the tab was out of sight. */
export function knock() {
  try {
    audio ??= new AudioContext();
    const t0 = audio.currentTime;
    for (const at of [0, 0.16]) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(180, t0 + at);
      o.frequency.exponentialRampToValueAtTime(70, t0 + at + 0.12);
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.14);
      o.connect(g).connect(audio.destination);
      o.start(t0 + at);
      o.stop(t0 + at + 0.16);
    }
  } catch {
    // no sound: the title still says it
  }
}
