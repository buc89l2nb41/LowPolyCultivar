import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CompareViewer, type ViewMode } from "../lib/viewer";
import { glide } from "../lib/useRolling";
import { formatBytes, formatNumber } from "../utils";

interface StageProps {
  before: string | null;
  after: string | null;
  beforeFaces?: number | null;
  afterFaces?: number | null;
  beforeBytes?: number;
  afterBytes?: number;
}

export function Stage({
  before,
  after,
  beforeFaces,
  afterFaces,
  beforeBytes,
  afterBytes,
}: StageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CompareViewer | null>(null);
  const [mode, setMode] = useState<ViewMode>("slide");
  const [wire, setWire] = useState(false);
  const [split, setSplit] = useState(0.5);
  const revealed = useRef(false);
  const stopReveal = useRef<() => void>(() => undefined);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    // 캔버스를 매번 새로 만들어야 개발 모드에서 두 번 실행돼도 WebGL이 살아 있습니다.
    const canvas = document.createElement("canvas");
    hostRef.current!.append(canvas);
    let viewer: CompareViewer | null = null;
    try {
      viewer = new CompareViewer(canvas);
    } catch {
      setProblem("이 브라우저에서는 3D 화면을 열 수 없습니다.");
    }
    viewerRef.current = viewer;
    return () => {
      viewer?.dispose();
      viewerRef.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    let live = true;
    setProblem(null);
    viewerRef.current?.show("before", before).catch(() => {
      if (live) setProblem("원본을 3D로 열지 못했습니다.");
    });
    return () => {
      live = false;
    };
  }, [before]);

  useEffect(() => {
    let live = true;
    if (!after) {
      stopReveal.current();
      revealed.current = false;
    } else if (!revealed.current) {
      setSplit(1);
    }
    void viewerRef.current
      ?.show("after", after)
      .catch(() => undefined)
      .then(() => {
        if (!live || !after || revealed.current) return;
        // 결과가 처음 나오면 경계선이 오른쪽에서 가운데로 들어오며 보여 줍니다.
        revealed.current = true;
        stopReveal.current = glide(1, 0.5, 1100, setSplit);
      });
    return () => {
      live = false;
    };
  }, [after]);

  useEffect(() => () => stopReveal.current(), []);

  useEffect(() => {
    viewerRef.current?.setMode(after ? mode : "slide");
  }, [mode, after]);

  useEffect(() => {
    viewerRef.current?.setWire(wire);
  }, [wire]);

  useEffect(() => {
    // 결과가 아직 없으면 원본을 화면 가득 보여 줍니다.
    if (viewerRef.current) viewerRef.current.split = after ? split : 1;
  }, [split, after]);

  const clamp = (value: number) => Math.min(0.97, Math.max(0.03, value));

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    stopReveal.current();
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    setSplit(clamp((event.clientX - box.left) / box.width));
  };

  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -0.04, ArrowRight: 0.04 }[event.key];
    if (!step) return;
    event.preventDefault();
    stopReveal.current();
    setSplit((value) => clamp(value + step));
  };

  return (
    <div className="stage">
      <div className="stage-canvas" ref={hostRef} />
      {problem && <p className="stage-problem">{problem}</p>}

      {before && (
        <p className="stage-tag stage-tag-before">
          <span>원본</span>
          {beforeFaces != null && <strong>{formatNumber(beforeFaces)}면</strong>}
          {beforeBytes != null && <b>{formatBytes(beforeBytes)}</b>}
        </p>
      )}
      {after && (
        <p className="stage-tag stage-tag-after">
          <span>결과</span>
          {afterFaces != null && <strong>{formatNumber(afterFaces)}면</strong>}
          {afterBytes != null && <b>{formatBytes(afterBytes)}</b>}
        </p>
      )}

      {after && mode === "slide" && (
        <div
          className="divider"
          style={{ left: `${split * 100}%` }}
          role="slider"
          tabIndex={0}
          aria-label="원본과 결과 경계"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split * 100)}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={drag}
          onKeyDown={nudge}
        >
          <i aria-hidden="true" />
        </div>
      )}
      {after && mode === "side" && (
        <div className="divider divider-fixed" style={{ left: "50%" }} />
      )}

      {after && (
        <div className="stage-tools">
          <div className="segment" role="group" aria-label="비교 방법">
            <button type="button" aria-pressed={mode === "slide"} onClick={() => setMode("slide")}>
              밀어서 비교
            </button>
            <button type="button" aria-pressed={mode === "side"} onClick={() => setMode("side")}>
              나란히
            </button>
          </div>
          <div className="segment">
            <button type="button" aria-pressed={wire} onClick={() => setWire((on) => !on)}>
              면 보기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
