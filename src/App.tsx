import { useEffect, useRef, useState } from "react";
import { QueueView } from "./components/QueueView";
import { Stage } from "./components/Stage";
import { TrialView } from "./components/TrialView";
import { filesFromDrop, usableModels } from "./lib/files";

// 실제로 이 도구로 줄인 나무 모델입니다 (README의 실측 예시와 같은 파일).
const SAMPLE = { url: "/samples/tree.glb", faces: 17559, bytes: 2_593_948 };
const SAMPLE_LIGHT = { url: "/samples/tree-light.glb", faces: 7929, bytes: 157_840 };

export default function App() {
  const [files, setFiles] = useState<File[]>([]);
  const [turn, setTurn] = useState(0);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const depth = useRef(0);

  const open = (list: File[]) => {
    const models = usableModels(list);
    setProblem(
      models.length > 0
        ? null
        : "열 수 있는 모델이 없습니다. .glb, .gltf, .obj 파일을 골라 주세요.",
    );
    if (models.length === 0) return;
    setFiles(models);
    setTurn((n) => n + 1);
  };

  useEffect(() => {
    const count = (event: DragEvent, delta: number) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      depth.current = Math.max(0, depth.current + delta);
      setOver(depth.current > 0);
    };
    const enter = (event: DragEvent) => count(event, 1);
    const leave = (event: DragEvent) => count(event, -1);
    const allow = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      if (event.dataTransfer?.types.includes("Files")) {
        void filesFromDrop(event.dataTransfer).then(open);
      }
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", allow);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", allow);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const openSample = async () => {
    const blob = await (await fetch(SAMPLE.url)).blob();
    open([new File([blob], "tree.glb")]);
  };

  const picker = (label: string, className: string) => (
    <label className={className}>
      <input
        type="file"
        accept=".glb,.gltf,.obj"
        multiple
        onChange={(event) => {
          open([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      {label}
    </label>
  );

  return (
    <div className="app">
      <header className="top">
        <button type="button" className="brand" onClick={() => setFiles([])}>
          LowPoly Cultivar
        </button>
        {files.length > 0 && (
          <>
            <span className="top-file">
              {files.length === 1 ? files[0].name : `모델 ${files.length}개`}
            </span>
            {picker("다른 모델 열기", "btn")}
          </>
        )}
      </header>

      {files.length === 0 && (
        <main className="landing">
          <section className="intro">
            <h1>
              무거운 3D 모델을
              <br />
              가볍게 줄입니다
            </h1>
            <p>
              모델을 놓으면 여러 방법으로 줄여 보고, 원본과 비슷한 것 중 가장 가벼운 결과를 골라
              줍니다.
            </p>
            <div className="intro-actions">
              {picker("모델 고르기", "btn btn-main")}
              <button type="button" className="btn" onClick={openSample}>
                예시 나무로 해 보기
              </button>
            </div>
            <p className="hint">파일이나 폴더를 이 화면에 끌어다 놓아도 됩니다.</p>
          </section>
          <Stage
            before={SAMPLE.url}
            after={SAMPLE_LIGHT.url}
            beforeFaces={SAMPLE.faces}
            afterFaces={SAMPLE_LIGHT.faces}
            beforeBytes={SAMPLE.bytes}
            afterBytes={SAMPLE_LIGHT.bytes}
          />
        </main>
      )}
      {files.length === 1 && <TrialView key={turn} file={files[0]} />}
      {files.length > 1 && <QueueView key={turn} files={files} />}

      {problem && (
        <p className="notice toast" role="alert">
          {problem}
        </p>
      )}
      {over && <div className="drop-veil">여기에 놓으세요</div>}
    </div>
  );
}
