import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Trial } from "../useTrial";
import { formatNumber } from "../utils";

interface TrialStripProps {
  trials: Trial[];
  pickId: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** 면 수가 같은 결과는 점수가 가장 좋은 하나만 보여 줍니다. */
function uniqueByFaces(trials: Trial[], keep: (string | null)[]): Trial[] {
  const best = new Map<number, Trial>();
  for (const trial of trials) {
    const faces = trial.cultivar.stats.triangles;
    const old = best.get(faces);
    const better =
      !old ||
      (!keep.includes(old.id) &&
        (keep.includes(trial.id) ||
          (trial.score?.maxDiff ?? 9) < (old.score?.maxDiff ?? 9)));
    if (better) best.set(faces, trial);
  }
  return [...best.values()].sort(
    (a, b) => b.cultivar.stats.triangles - a.cultivar.stats.triangles,
  );
}

export function TrialStrip({ trials, pickId, selectedId, onSelect }: TrialStripProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const cells = useMemo(
    () => uniqueByFaces(trials, [selectedId, pickId]),
    [trials, selectedId, pickId],
  );

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

  const scrub = (event: PointerEvent) => {
    if (event.buttons !== 1 || event.pointerType === "touch") return;
    const id = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-trial]")?.dataset.trial;
    const cell = cells.find((c) => c.id === id);
    if (cell?.score && cell.id !== selectedId) onSelect(cell.id);
  };

  const step = (event: KeyboardEvent) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!delta) return;
    event.preventDefault();
    const next = cells[cells.findIndex((c) => c.id === selectedId) + delta];
    if (!next?.score) return;
    onSelect(next.id);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-trial="${CSS.escape(next.id)}"]`)
      ?.focus();
  };

  return (
    <section className="strip" aria-label="줄인 결과 고르기">
      <div className="strip-cells" ref={listRef} onPointerMove={scrub} onKeyDown={step}>
        {cells.map((trial) => {
          const faces = formatNumber(trial.cultivar.stats.triangles);
          const isPick = trial.id === pickId;
          return (
            <button
              key={trial.id}
              type="button"
              data-trial={trial.id}
              className={`cell ${trial.verdict ? `cell-${trial.verdict}` : ""}`}
              aria-pressed={trial.id === selectedId}
              aria-label={`${faces}면${isPick ? ", 추천" : ""}`}
              disabled={!trial.score}
              onClick={() => onSelect(trial.id)}
            >
              {trial.thumb ? <img src={trial.thumb} alt="" draggable={false} /> : <i />}
              {isPick && <em>추천</em>}
              <b>{faces}면</b>
            </button>
          );
        })}
      </div>
      <p className="strip-key">
        <span className="key-similar">비슷함</span>
        <span className="key-caution">조금 다름</span>
        <span className="key-different">많이 다름</span>
      </p>
    </section>
  );
}
