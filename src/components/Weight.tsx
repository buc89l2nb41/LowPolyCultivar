import { useRolling } from "../lib/useRolling";
import { formatBytes, formatNumber } from "../utils";

interface WeightProps {
  label: string;
  before: number | null | undefined;
  after: number | null | undefined;
  kind: "faces" | "bytes";
}

/** 원본과 결과를 같은 눈금의 막대로 보여 줍니다. */
export function Weight({ label, before, after, kind }: WeightProps) {
  const text = (n: number) =>
    kind === "bytes" ? formatBytes(Math.round(n)) : formatNumber(Math.round(n));
  const now = useRolling(after ?? before ?? null);
  const ratio = before && after != null ? after / before : null;
  return (
    <div className="weight">
      <p className="weight-label">{label}</p>
      <p className="weight-now">
        {now ? text(now) : "…"}
        {ratio != null && ratio < 0.995 && (
          <strong>
            {Math.round((1 - ratio) * 100)}%<small>감소</small>
          </strong>
        )}
      </p>
      <div className="weight-bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${before ? Math.min(1, Math.max(ratio ?? 1, 0.012)) : 0})` }} />
      </div>
      <p className="weight-was">{before ? `원본 ${text(before)}` : " "}</p>
    </div>
  );
}
