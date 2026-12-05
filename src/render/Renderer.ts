import * as THREE from "three";
import type { GameFrame, SportId } from "../core/types";
import { Athlete, sportsProp } from "./actors";
import { arenas, buildArena } from "./arenas";
import { FlatView } from "./flat";

export class Renderer {
  private view?: THREE.WebGLRenderer;
  private flat?: FlatView;
  private fallback?: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 180);
  private material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
  });
  private objects = new Map<string, THREE.Object3D>();
  private crowd?: THREE.Mesh;
  private time = 0;
  private elapsed = 0;
  private samples = 0;
  private ratio = 1;
  private size = [0, 0];
  private destroyed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private sport: SportId,
    private quality: "auto" | "low",
  ) {
    try {
      this.view = new THREE.WebGLRenderer({
        canvas,
        antialias: quality === "auto",
        powerPreference: "low-power",
      });
      this.view.outputColorSpace = THREE.SRGBColorSpace;
      const { sky, depth } = arenas[sport];
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.Fog(sky, depth * 3 + 12, depth * 6 + 28);
      this.scene.add(new THREE.HemisphereLight("#fff8e4", "#567c6b", 2.1));
      const sun = new THREE.DirectionalLight("#fff3cf", 2.0);
      sun.position.set(-6, 11, 5);
      this.scene.add(sun);
      const { scenery, crowd } = buildArena(sport);
      this.crowd = crowd.mesh(this.material);
      this.scene.add(scenery.mesh(this.material), this.crowd);
      this.ratio = Math.min(
        devicePixelRatio || 1,
        quality === "auto" ? 1.5 : 1,
      );
      this.canvas.addEventListener("webglcontextlost", this.lost);
    } catch {
      this.useFlat();
    }
  }
  private lost = (event: Event) => {
    event.preventDefault();
    this.useFlat();
  };
  private useFlat() {
    if (this.flat || this.destroyed) return;
    this.fallback = document.createElement("canvas");
    this.fallback.setAttribute("aria-hidden", "true");
    Object.assign(this.fallback.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
    });
    this.canvas.after(this.fallback);
    this.flat = new FlatView(this.fallback, this.sport);
  }
  render(frame: GameFrame, dt: number) {
    this.time += dt;
    if (this.flat) {
      this.flat.render(frame, this.time);
      return;
    }
    const view = this.view!;
    this.elapsed += dt;
    this.samples++;
    if (this.elapsed >= 2) {
      if (
        this.quality === "auto" &&
        this.samples / this.elapsed < 33 &&
        this.ratio > 0.75
      ) {
        this.ratio = Math.max(0.75, this.ratio - 0.25);
        this.size = [0, 0];
      }
      this.elapsed = 0;
      this.samples = 0;
    }
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight,
      area = arenas[this.sport];
    if (w <= 0 || h <= 0) return;
    if (w !== this.size[0] || h !== this.size[1]) {
      this.size = [w, h];
      view.setPixelRatio(this.ratio);
      view.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      const d = area.depth;
      const narrow = Math.max(1, 1.3 / (w / h));
      this.camera.position.set(
        this.sport === "tennis" ? 1.6 : d * 0.71,
        Math.max(4, d * 0.96) * narrow,
        d * 1.52 + 3.1,
      );
      this.camera.lookAt(0, 0.35, -d * 0.13);
    }
    if (this.sport === "bowling") {
      const ball = frame.entities.find((entity) => entity.kind === "ball");
      const progress = THREE.MathUtils.clamp((9 - (ball?.z ?? 9)) / 18, 0, 1);
      const depth = THREE.MathUtils.lerp(17.3, 5.2, progress);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0.12, 8, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 3.8, 8, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, depth, 6, dt);
      this.camera.lookAt(0, 0.47, -6.9);
    }
    if (this.crowd && this.quality !== "low")
      this.crowd.position.y = Math.sin(this.time * 5) * 0.045;
    for (const object of this.objects.values()) object.visible = false;
    for (const entity of frame.entities) {
      let object = this.objects.get(entity.id);
      if (!object) {
        object =
          entity.kind === "player"
            ? new Athlete(this.sport, entity, this.material)
            : sportsProp(this.sport, entity, this.material);
        this.objects.set(entity.id, object);
        this.scene.add(object);
      }
      object.visible = true;
      if (object instanceof Athlete)
        object.update(
          entity,
          dt,
          this.time,
          frame.finished &&
            frame.winner !== undefined &&
            entity.id === "p" + frame.winner,
        );
      else {
        object.position.set(entity.x, entity.y, entity.z);
        if (entity.rotation) {
          const {x, y, z, w} = entity.rotation;
          object.quaternion.set(x, y, z, w);
        } else {
          object.rotation.set(entity.tilt ?? 0, entity.yaw ?? 0, 0);
        }
      }
    }
    view.render(this.scene, this.camera);
  }
  dispose() {
    this.destroyed = true;
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.material.dispose();
    this.view?.dispose();
    this.fallback?.remove();
  }
}
