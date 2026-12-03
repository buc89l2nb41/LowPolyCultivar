import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const KTX2_BASIS_PATH =
  "https://cdn.jsdelivr.net/gh/pmndrs/drei-assets@master/basis/";
const ENV_MAP_INTENSITY = 1.4;
const TARGET_SIZE = 1.5;

let loader: Promise<GLTFLoader> | null = null;

export function getLoader(renderer: THREE.WebGLRenderer): Promise<GLTFLoader> {
  loader ??= (async () => {
    await MeshoptDecoder.ready;
    const ktx2 = new KTX2Loader()
      .setTranscoderPath(KTX2_BASIS_PATH)
      .detectSupport(renderer);
    return new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .setKTX2Loader(ktx2);
  })();
  return loader;
}

/** 화면 보기와 점수 계산이 같은 조명을 씁니다 (server/sprite/compare.html과도 같음). */
export function configureRenderer(gl: THREE.WebGLRenderer): void {
  gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.28;
}

export function createStudio(gl: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(gl);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return texture;
}

export function createLitScene(studio: THREE.Texture): THREE.Scene {
  const scene = new THREE.Scene();
  scene.environment = studio;
  scene.add(new THREE.AmbientLight(0xffffff, 0.38));
  return scene;
}

export function forEachMesh(
  root: THREE.Object3D,
  fn: (mesh: THREE.Mesh) => void,
): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) fn(child);
  });
}

export function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

/** 가운데 정렬하고 가장 긴 변을 같은 길이로 맞춥니다. */
export function normalizeModel(scene: THREE.Object3D): THREE.Group {
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  scene.scale.multiplyScalar(
    TARGET_SIZE / Math.max(size.x, size.y, size.z, 0.001),
  );
  const center = new THREE.Box3()
    .setFromObject(scene)
    .getCenter(new THREE.Vector3());
  scene.position.sub(center);
  forEachMesh(scene, (mesh) => {
    for (const material of materialsOf(mesh)) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissive.setHex(0x000000);
        material.emissiveIntensity = 0;
        material.envMapIntensity = ENV_MAP_INTENSITY;
      }
    }
  });
  const root = new THREE.Group();
  root.add(scene);
  return root;
}

export function disposeModel(root: THREE.Object3D): void {
  forEachMesh(root, (mesh) => {
    mesh.geometry.dispose();
    for (const material of materialsOf(mesh)) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}
