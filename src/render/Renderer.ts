import * as THREE from "three";
import type { GameFrame, SportId } from "../core/types";
import { Athlete, sportsProp } from "./actors";
import { arenas, buildArena } from "./arenas";
import { FlatView } from "./flat";
import { cameraShot } from "./camera";
import { contactColors, drawContactOverlay, type ContactLayer } from "./tennisContactOverlay";
import type { Vec3 } from "../motion/types";

class TennisTrace extends THREE.Group {
  private positions = new THREE.BufferAttribute(new Float32Array(256 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#fff2a1" }));
  private contact = new THREE.Mesh(
    new THREE.RingGeometry(.12, .17, 24),
    new THREE.MeshBasicMaterial({ color: "#ff714f", side: THREE.DoubleSide, depthTest: false }),
  );

  // Four rackets with their margins, three ball rings, vectors and a miss marker.
  private overlayPosition = new THREE.BufferAttribute(new Float32Array(1024 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private overlayColor = new THREE.BufferAttribute(new Float32Array(1024 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private overlay = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
  private colors = new Map(Object.entries(contactColors).map(([layer, color]) => [layer, new THREE.Color(color)]));
  private vertex = 0;
  private segment = (layer: ContactLayer, from: Vec3, to: Vec3) => {
    const color = this.colors.get(layer)!;
    this.overlayPosition.setXYZ(this.vertex, from.x, from.y, from.z);
    this.overlayPosition.setXYZ(this.vertex + 1, to.x, to.y, to.z);
    this.overlayColor.setXYZ(this.vertex, color.r, color.g, color.b);
    this.overlayColor.setXYZ(this.vertex + 1, color.r, color.g, color.b);
    this.vertex += 2;
  };

  constructor() {
    super();
    this.overlay.geometry.setAttribute("position", this.overlayPosition);
    this.overlay.geometry.setAttribute("color", this.overlayColor);
    this.overlay.frustumCulled = false;
    this.overlay.renderOrder = 1;
    this.add(this.overlay);
    this.trail.geometry.setAttribute("position", this.positions);
    this.trail.frustumCulled = false;
    this.contact.renderOrder = 2;
    this.add(this.trail, this.contact);
  }

  update(tennis: NonNullable<GameFrame["tennis"]>, camera: THREE.Camera, ball?: Vec3) {
    this.vertex = 0;
    drawContactOverlay(tennis, ball, this.segment);
    this.overlayPosition.needsUpdate = this.overlayColor.needsUpdate = true;
    this.overlay.geometry.setDrawRange(0, this.vertex);
    const points = tennis.trail;
    const count = Math.min(points.length, this.positions.count);
    const start = points.length - count;
    for (let i = 0; i < count; i++) {
      const p = points[start + i];
      this.positions.setXYZ(i, p.x, p.y, p.z);
    }
    this.positions.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, count);
    this.contact.visible = !!tennis.impact;
    if (tennis.impact) {
      this.contact.position.copy(tennis.impact.position);
      this.contact.quaternion.copy(camera.quaternion);
    }
  }

  dispose() {
    this.overlay.geometry.dispose();
    this.overlay.material.dispose();
    this.trail.geometry.dispose();
    this.trail.material.dispose();
    this.contact.geometry.dispose();
    this.contact.material.dispose();
    this.removeFromParent();
  }
}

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
  private trace?: TennisTrace;
  private time = 0;
  private elapsed = 0;
  private samples = 0;
  private ratio = 1;
  private size = [0, 0];
  private destroyed = false;
  private cameraReady = false;
  private target = new THREE.Vector3();
  private cameraVector = new THREE.Vector3();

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
  render(frame: GameFrame, dt: number, diagnostics = false) {
    this.time += dt;
    if (this.flat) {
      this.flat.render(frame, this.time, diagnostics);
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
    }
    const shot = cameraShot(this.sport, frame, w / h, area.depth);
    const easing = this.cameraReady ? 1 - Math.exp(-7 * dt) : 1;
    this.cameraReady = true;
    this.camera.position.lerp(this.cameraVector.set(...shot.eye), easing);
    this.target.lerp(this.cameraVector.set(...shot.target), easing);
    this.camera.lookAt(this.target);
    if (Math.abs(this.camera.fov - shot.fov) > .02) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, shot.fov, easing);
      this.camera.updateProjectionMatrix();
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
    if (diagnostics && frame.tennis) {
      if (!this.trace) {
        this.trace = new TennisTrace();
        this.scene.add(this.trace);
      }
      this.trace.visible = true;
      this.trace.update(frame.tennis, this.camera, frame.entities.find(e => e.id === "ball"));
    } else if (this.trace) this.trace.visible = false;
    view.render(this.scene, this.camera);
  }
  dispose() {
    this.destroyed = true;
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.trace?.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.material.dispose();
    this.view?.dispose();
    this.fallback?.remove();
  }
}
