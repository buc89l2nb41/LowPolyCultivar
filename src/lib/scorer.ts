import * as THREE from "three";
import {
  configureRenderer,
  createLitScene,
  createStudio,
  disposeModel,
  getLoader,
  normalizeModel,
} from "./gltf";

/**
 * 4각도 화면 비교. 계산 방법은 자동 처리(server/sprite/compare.html)와 같습니다.
 * 한쪽을 고치면 다른 쪽도 같이 고칩니다.
 */
const CELL = 256;
const THUMB = 144;
const ANGLES = [0, 90, 180, 270];
const BG = [26, 34, 48] as const;
const BG_TOLERANCE = 14;

interface Crop {
  x: number;
  y: number;
  side: number;
}

interface Frame {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  near: number;
  far: number;
}

export interface Reference {
  frames: Frame[];
  crops: Crop[];
  pixels: Uint8ClampedArray[];
  thumb: string;
}

export interface Score {
  perAngle: number[];
  maxDiff: number;
  meanDiff: number;
}

let gl: THREE.WebGLRenderer | null = null;
let studio: THREE.Texture | null = null;

function renderer(): THREE.WebGLRenderer {
  if (!gl) {
    gl = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    gl.setSize(CELL, CELL, false);
    configureRenderer(gl);
    studio = createStudio(gl);
  }
  return gl;
}

function canvas2d(size: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("이 브라우저에서는 화면 비교를 할 수 없습니다.");
  return ctx;
}

function isBackground(data: Uint8ClampedArray, i: number): boolean {
  return (
    Math.abs(data[i] - BG[0]) <= BG_TOLERANCE &&
    Math.abs(data[i + 1] - BG[1]) <= BG_TOLERANCE &&
    Math.abs(data[i + 2] - BG[2]) <= BG_TOLERANCE
  );
}

/** 모델이 있는 부분만 정사각형으로 자릅니다. */
function findCrop(data: Uint8ClampedArray): Crop {
  let minX = CELL;
  let minY = CELL;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      if (isBackground(data, (y * CELL + x) * 4)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return { x: 0, y: 0, side: CELL };
  const inner = Math.max(maxX - minX + 1, maxY - minY + 1);
  const margin = Math.round(inner * 0.06);
  const x = Math.max(0, Math.round((minX + maxX) / 2 - inner / 2) - margin);
  const y = Math.max(0, Math.round((minY + maxY) / 2 - inner / 2) - margin);
  let side = inner + margin * 2;
  if (x + side > CELL) side = CELL - x;
  if (y + side > CELL) side = CELL - y;
  return { x, y, side };
}

function readCropped(crop: Crop): Uint8ClampedArray {
  const ctx = canvas2d(CELL);
  ctx.drawImage(
    renderer().domElement,
    crop.x, crop.y, crop.side, crop.side,
    0, 0, CELL, CELL,
  );
  return ctx.getImageData(0, 0, CELL, CELL).data;
}

function meanAbsDiff(ref: Uint8ClampedArray, cmp: Uint8ClampedArray): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < ref.length; i += 4) {
    if (isBackground(ref, i)) continue;
    sum +=
      (Math.abs(ref[i] - cmp[i]) +
        Math.abs(ref[i + 1] - cmp[i + 1]) +
        Math.abs(ref[i + 2] - cmp[i + 2])) /
      3;
    count += 1;
  }
  return count === 0 ? 1 : sum / count / 255;
}

function fitCamera(camera: THREE.PerspectiveCamera, model: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const dist =
    (maxDim / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.28;
  camera.position.set(
    center.x + dist * 0.42,
    center.y + dist * 0.34,
    center.z + dist,
  );
  camera.lookAt(center);
  camera.near = dist / 100;
  camera.far = dist * 20;
}

async function withModel<T>(
  url: string,
  fn: (draw: (angle: number, alpha: number) => void, camera: THREE.PerspectiveCamera, model: THREE.Group) => T,
): Promise<T> {
  const r = renderer();
  const gltf = await (await getLoader(r)).loadAsync(url);
  const model = normalizeModel(gltf.scene);
  const scene = createLitScene(studio!);
  scene.add(model);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1000);
  try {
    return fn(
      (angle, alpha) => {
        model.rotation.set(0, THREE.MathUtils.degToRad(angle), 0);
        r.setClearColor(0x1a2230, alpha);
        camera.updateProjectionMatrix();
        r.render(scene, camera);
      },
      camera,
      model,
    );
  } finally {
    disposeModel(model);
  }
}

function takeThumb(crop: Crop): string {
  const ctx = canvas2d(THUMB);
  ctx.drawImage(
    renderer().domElement,
    crop.x, crop.y, crop.side, crop.side,
    0, 0, THUMB, THUMB,
  );
  return ctx.canvas.toDataURL("image/webp", 0.85);
}

export function captureReference(url: string): Promise<Reference> {
  return withModel(url, (draw, camera, model) => {
    const ref: Reference = { frames: [], crops: [], pixels: [], thumb: "" };
    for (const angle of ANGLES) {
      model.rotation.set(0, THREE.MathUtils.degToRad(angle), 0);
      fitCamera(camera, model);
      draw(angle, 1);
      ref.frames.push({
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        near: camera.near,
        far: camera.far,
      });
      const crop = findCrop(readCropped({ x: 0, y: 0, side: CELL }));
      ref.crops.push(crop);
      ref.pixels.push(readCropped(crop));
      if (angle === 0) {
        draw(0, 0);
        ref.thumb = takeThumb(crop);
      }
    }
    return ref;
  });
}

export function scoreAgainst(
  ref: Reference,
  url: string,
): Promise<{ score: Score; thumb: string }> {
  return withModel(url, (draw, camera) => {
    let thumb = "";
    const perAngle = ANGLES.map((angle, i) => {
      const frame = ref.frames[i];
      camera.position.copy(frame.position);
      camera.quaternion.copy(frame.quaternion);
      camera.near = frame.near;
      camera.far = frame.far;
      draw(angle, 1);
      const diff = meanAbsDiff(ref.pixels[i], readCropped(ref.crops[i]));
      if (i === 0) {
        draw(angle, 0);
        thumb = takeThumb(ref.crops[0]);
      }
      return diff;
    });
    return {
      thumb,
      score: {
        perAngle,
        maxDiff: Math.max(...perAngle),
        meanDiff: perAngle.reduce((a, b) => a + b, 0) / perAngle.length,
      },
    };
  });
}
