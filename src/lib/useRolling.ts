import { useEffect, useRef, useState } from "react";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** from에서 to까지 부드럽게 움직입니다. 돌려준 함수를 부르면 멈춥니다. */
export function glide(from: number, to: number, ms: number, onStep: (value: number) => void) {
  if (calm() || from === to) {
    onStep(to);
    return () => undefined;
  }
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const t = Math.min(1, Math.max(0, (now - start) / ms));
    onStep(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/** 값이 바뀌면 이전 숫자에서 새 숫자까지 굴러갑니다. */
export function useRolling(value: number | null): number | null {
  const [shown, setShown] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    const move = (next: number | null) => {
      last.current = next;
      setShown(next);
    };
    if (value == null || last.current == null) return move(value);
    return glide(last.current, value, 700, move);
  }, [value]);
  return shown;
}
