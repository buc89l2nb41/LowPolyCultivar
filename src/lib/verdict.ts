import type { Score } from "./scorer";

export type Verdict = "similar" | "caution" | "different";

/** server/spriteStatus.ts와 같은 기준입니다. */
const SIMILAR = 0.028;
const CAUTION = 0.055;

/** 자동으로 고를 때의 상한. server/spriteStatus.ts의 AUTO_SELECT_MAX_DIFF와 같습니다. */
export const AUTO_PICK_MAX = 0.03;

export function absoluteVerdict(maxDiff: number): Verdict {
  if (maxDiff < SIMILAR) return "similar";
  return maxDiff < CAUTION ? "caution" : "different";
}

/** 한 묶음에서 가장 나쁜 20%는 점수가 낮아도 탈락시킵니다. */
export function verdictIn(score: Score, all: readonly Score[]): Verdict {
  const absolute = absoluteVerdict(score.maxDiff);
  if (all.length < 4) return absolute;
  const worst = all.map((s) => s.maxDiff).sort((a, b) => b - a);
  const cutoff = worst[Math.max(1, Math.ceil(all.length * 0.2)) - 1];
  if (score.maxDiff >= cutoff && score.maxDiff >= 0.02) return "different";
  if (absolute === "different" && score.meanDiff < CAUTION) return "caution";
  return absolute;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  similar: "원본과 비슷합니다",
  caution: "조금 다릅니다",
  different: "많이 다릅니다",
};
