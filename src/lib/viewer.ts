import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  configureRenderer,
  createLitScene,
  createStudio,
  disposeModel,
  forEachMesh,
  getLoader,
  normalizeModel,
} from "./gltf";

export type ViewMode = "slide" | "side";
type Side = "before" | "after";

const CACHE_LIMIT = 8;

function shadowTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(20,35,26,.36)");
  g.addColorStop(0.45, "rgba(20,35,26,.2)");
  g.addColorStop(1, "rgba(20,35,26,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

/** 원본과 결과를 같은 카메라로 한 캔버스에 나눠 그립니다. */
export class CompareViewer {
  split = 0.5;
  private mode: ViewMode = "slide";
  private wire = false;
  private gl: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  private controls: OrbitControls;
  private scenes: Record<Side, THREE.Scene>;
  private shadows: Record<Side, THREE.Mesh>;
  private models: Record<Side, THREE.Group | null> = { before: null, after: null };
  private wanted: Record<Side, string | null> = { before: null, after: null };
  private cache = new Map<string, Promise<THREE.Group>>();
  private retire = new Set<THREE.Group>();
  private touched = false;
  private disposed = false;
  private calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private clock = performance.now();
  private observer: ResizeObserver;
  private clay = new THREE.MeshStandardMaterial({
    color: 0xf3f5ee,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  private lines = new THREE.MeshBasicMaterial({
    color: 0x14231a,
    wireframe: true,
    transparent: true,
    opacity: 0.6,
  });

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.gl.setClearColor(0x000000, 0);
    this.gl.setScissorTest(true);
    configureRenderer(this.gl);
    const studio = createStudio(this.gl);
    this.scenes = {
      before: createLitScene(studio),
      after: createLitScene(studio),
    };
    const texture = shadowTexture();
    const shadow = (side: Side) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scenes[side].add(mesh);
      return mesh;
    };
    this.shadows = { before: shadow("before"), after: shadow("after") };

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotate = !this.calm;
    this.controls.autoRotateSpeed = 1.6;
    this.controls.addEventListener("start", () => {
      this.touched = true;
      this.controls.autoRotate = false;
    });
    this.camera.position.set(0.42, 0.3, 1);
    this.observer = new ResizeObserver(() => {
      this.resize();
      this.render();
    });
    this.observer.observe(canvas.parentElement!);
    this.resize();
    this.gl.setAnimationLoop(this.render);
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.fit();
  }

  setWire(on: boolean) {
    this.wire = on;
    for (const model of Object.values(this.models)) {
      if (model) this.paint(model);
    }
  }

  /** 새 모델이 준비될 때까지 이전 모델을 그대로 보여 줍니다. */
  async show(side: Side, url: string | null): Promise<void> {
    if (this.wanted[side] === url) return;
    this.wanted[side] = url;
    const model = url ? await this.load(side, url) : null;
    if (this.disposed || this.wanted[side] !== url) return;
    const scene = this.scenes[side];
    const previous = this.models[side];
    if (previous) {
      scene.remove(previous);
      if (previous !== model && this.retire.delete(previous)) this.drop(previous);
    }
    this.models[side] = model;
    this.shadows[side].visible = Boolean(model);
    if (!model) return;
    this.paint(model);
    scene.add(model);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    this.shadows[side].position.y = box.min.y - 0.004;
    this.shadows[side].scale.setScalar(Math.hypot(size.x, size.z) * 0.85);
    if (side === "before") {
      this.touched = false;
      this.controls.autoRotate = !this.calm;
      this.fit();
    }
  }

  dispose() {
    this.disposed = true;
    this.gl.setAnimationLoop(null);
    this.observer.disconnect();
    this.controls.dispose();
    for (const model of this.cache.values()) void model.then(this.drop, () => undefined);
    this.gl.dispose();
  }

  private drop = (model: THREE.Group) => {
    this.paint(model, false);
    disposeModel(model);
  };

  // 한 모델은 한 장면에만 들어갈 수 있어서 쪽마다 따로 보관합니다.
  private load(side: Side, url: string): Promise<THREE.Group> {
    const key = `${side} ${url}`;
    let hit = this.cache.get(key);
    if (hit) this.cache.delete(key);
    else {
      hit = getLoader(this.gl)
        .then((loader) => loader.loadAsync(url))
        .then((gltf) => {
          const model = normalizeModel(gltf.scene);
          forEachMesh(model, (mesh) => {
            mesh.userData.look = mesh.material;
          });
          return model;
        });
      hit.catch(() => this.cache.delete(key));
    }
    this.cache.set(key, hit);
    const inUse = new Set<THREE.Group | null>(Object.values(this.models));
    for (const [oldKey, old] of this.cache) {
      if (this.cache.size <= CACHE_LIMIT) break;
      if (oldKey === key) continue;
      this.cache.delete(oldKey);
      void old.then(
        // 아직 화면에 있는 모델은 다음 모델로 바뀔 때까지 둡니다
        (model) => (inUse.has(model) ? this.retire.add(model) : this.drop(model)),
        () => undefined,
      );
    }
    return hit;
  }

  private paint(model: THREE.Object3D, wire = this.wire) {
    const meshes: THREE.Mesh[] = [];
    forEachMesh(model, (mesh) => meshes.push(mesh));
    for (const mesh of meshes) {
      if (mesh.userData.isWire) {
        mesh.visible = wire;
        continue;
      }
      mesh.material = wire ? this.clay : mesh.userData.look;
      if (wire && !mesh.children.some((c) => c.userData.isWire)) {
        const overlay = new THREE.Mesh(mesh.geometry, this.lines);
        overlay.userData.isWire = true;
        mesh.add(overlay);
      }
    }
  }

  private resize() {
    const parent = this.gl.domElement.parentElement!;
    const { clientWidth: w, clientHeight: h } = parent;
    if (w && h) this.gl.setSize(w, h, false);
    this.fit();
  }

  private viewAspect(): number {
    const { clientWidth: w, clientHeight: h } = this.gl.domElement.parentElement!;
    return (this.mode === "side" ? w / 2 : w) / Math.max(h, 1);
  }

  /** 모델이 화면을 채우도록 거리를 맞춥니다. 사용자가 돌려 본 뒤에는 건드리지 않습니다. */
  private fit() {
    const model = this.models.before;
    if (!model || this.touched) return;
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const radius = Math.hypot(size.x, size.z) / 2;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const tall = (size.y / 2 + radius * 0.28) / tan;
    const wide = radius / (tan * this.viewAspect());
    const dist = Math.max(tall, wide) * 1.1 + radius * 0.2;
    this.camera.position.normalize().multiplyScalar(dist);
    this.controls.minDistance = dist * 0.25;
    this.controls.maxDistance = dist * 2;
  }

  private render = () => {
    const now = performance.now();
    this.controls.update((now - this.clock) / 1000);
    this.clock = now;
    const { clientWidth: w, clientHeight: h } = this.gl.domElement.parentElement!;
    if (!w || !h) return;
    this.camera.aspect = this.viewAspect();
    this.camera.updateProjectionMatrix();
    const cut = Math.round(w * (this.mode === "side" ? 0.5 : this.split));
    const draw = (side: Side, x: number, width: number) => {
      if (this.mode === "side") this.gl.setViewport(x, 0, w / 2, h);
      else this.gl.setViewport(0, 0, w, h);
      this.gl.setScissor(x, 0, width, h);
      this.gl.render(this.scenes[side], this.camera);
    };
    draw("before", 0, cut);
    draw("after", cut, w - cut);
  };
}
