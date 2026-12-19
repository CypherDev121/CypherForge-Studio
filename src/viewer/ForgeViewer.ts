import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { AssetRecord } from '../modules/assetAnalyzer';
import { extensionOf } from '../modules/assetAnalyzer';

export class ForgeViewer {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly loadedRoot = new THREE.Group();
  private readonly resizeObserver: ResizeObserver;
  private wireframe = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.fog = new THREE.Fog(0x0b1020, 40, 160);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
    this.camera.position.set(7, 5, 9);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 1, 0);

    const grid = new THREE.GridHelper(80, 80, 0x345271, 0x1b2a3f);
    this.scene.add(grid);
    this.scene.add(new THREE.HemisphereLight(0xb8d8ff, 0x111827, 1.6));

    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(8, 12, 6);
    this.scene.add(sun);
    this.scene.add(this.loadedRoot);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.animate();
  }

  async loadMesh(file: File): Promise<void> {
    const extension = extensionOf(file.name);
    const url = URL.createObjectURL(file);
    try {
      let object: THREE.Object3D;
      if (extension === '.glb' || extension === '.gltf') {
        const gltf = await new GLTFLoader().loadAsync(url);
        object = gltf.scene;
      } else if (extension === '.obj') {
        object = await new OBJLoader().loadAsync(url);
      } else {
        throw new Error(`Format mesh non pris en charge: ${extension || 'inconnu'}`);
      }
      object.name = file.name;
      this.prepareObject(object);
      this.loadedRoot.add(object);
      this.focusObject(object);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  addProxy(record: AssetRecord): void {
    const geometry = new THREE.BoxGeometry(1.8, 1.8, 1.8);
    const material = new THREE.MeshStandardMaterial({
      color: record.support === 'rage-binary' ? 0xf0abfc : 0x4cc2ff,
      roughness: 0.45,
      metalness: 0.15,
      transparent: true,
      opacity: 0.82
    });
    const proxy = new THREE.Mesh(geometry, material);
    proxy.name = `proxy:${record.name}`;
    proxy.position.set((Math.random() - 0.5) * 4, 0.9, (Math.random() - 0.5) * 4);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    proxy.add(edges);
    this.loadedRoot.add(proxy);
    this.focusObject(proxy);
  }

  clearLoaded(): void {
    this.loadedRoot.clear();
  }

  setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    this.loadedRoot.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if ('wireframe' in material) {
            (material as THREE.MeshStandardMaterial).wireframe = enabled;
          }
        }
      }
    });
  }

  getWireframe(): boolean {
    return this.wireframe;
  }

  private prepareObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    this.setWireframe(this.wireframe);
  }

  private focusObject(object: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const distance = Math.max(size * 1.35, 4);
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(distance, distance * 0.65, distance));
    this.camera.near = Math.max(distance / 1000, 0.01);
    this.camera.far = Math.max(distance * 20, 200);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
