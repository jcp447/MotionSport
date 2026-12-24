import { BowlingEquipment } from './bowlingEquipment'
import { bowlingLane } from '../core/bowling'
import { beachCourt, isPoseSport } from '../core/volleyball'
import { projectTennisShadow } from './tennisAppearance'
import { BowlingLaneView } from './bowlingLaneView'
import { BeachDust } from './beachDust'
import { drawVolleyballContactOverlay, volleyballContactColors } from './volleyballContactOverlay'
import { drawBaseballContactOverlay } from './baseballContactOverlay'
import { baseballBat } from '../core/baseballBat'
import { baseballBoard, baseballFenceHalfWidth, baseballFenceZ } from '../core/baseballField'
import * as THREE from "three";
import type { GameFrame, SportId } from "../core/types";
import { Athlete, sportsProp } from "./actors";
import { arenas, beachNetLines, buildArena } from "./arenas";
import { FlatView } from "./flat";
import { baseballShowsCatcher, cameraShot } from "./camera";
import { contactColors, drawContactOverlay, type ContactLayer } from "./tennisContactOverlay";
import { TennisShadows, netEnd, tennisCallPosition, tennisNetOffset, tennisNetShadow, tennisSun, nextTennisSun } from "./tennisAppearance";
import { tennisMaterial } from "./tennisMaterials";
import { tennisResultWon } from "../games/tennisScore";
import { animateTennisResult, animateVolleyballResult } from "./tennisResult";
import type { Vec3 } from "../motion/types";
import { courtViewports } from "./courtViewports";
import { tennisStrokeStance } from "./tennisLocomotion";

const volleyballTraceColors = Object.fromEntries(Object.entries(volleyballContactColors).map(([key,color])=>[key,new THREE.Color(color)]))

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

  update(tennis: NonNullable<GameFrame["tennis"]>, ball?: Vec3) {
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
    if (tennis.impact) this.contact.position.copy(tennis.impact.position);
  }

  faceCamera(camera: THREE.Camera) {
    this.contact.quaternion.copy(camera.quaternion);
    this.contact.updateWorldMatrix(false,false);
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

function cameraRig() {
  return {camera:new THREE.PerspectiveCamera(42,1,.1,180), target:new THREE.Vector3(), ready:false};
}

export class Renderer {
  private view?: THREE.WebGLRenderer;
  private flat?: FlatView;
  private fallback?: HTMLCanvasElement;
  private scene = new THREE.Scene();
  private cameras = [cameraRig()];
  private material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
  });
  private objects = new Map<string, THREE.Object3D>();
  private crowd?: THREE.Mesh;
  private impact?: THREE.LineSegments<THREE.BufferGeometry,THREE.LineBasicMaterial>;
  private trace?: TennisTrace;
  private volleyTrace?: THREE.LineSegments<THREE.BufferGeometry,THREE.LineBasicMaterial>;
  private tailMatrix = new THREE.Matrix4();
  private baseballTail?: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private baseballTrace?: THREE.LineSegments<THREE.BufferGeometry,THREE.LineBasicMaterial>;
  private baseballBatTrail?: THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  private batTrailSamples: {tip:THREE.Vector3; inner:THREE.Vector3}[] = [];
  private batTrailTip = new THREE.Vector3();
  private batTrailSpeed = 0;
  private baseballScoreboard?: {
    ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture; material: THREE.MeshBasicMaterial; last: string;
  };
  private bowlingView?: BowlingLaneView;
  private bowlingEquipment?: BowlingEquipment;
  private bowlingTurn?: number;
  private beachDust?: BeachDust;
  private tennisTile?: THREE.DataTexture;
  private tennisShadows?: TennisShadows;
  private tennisNetShadow?: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private netVertices?: THREE.BufferAttribute;
  private netRest?: Float32Array;
  private netMoving = false;
  private environmentShadows: Vec3[] = [];
  private shadowPoint = new THREE.Vector3();
  private shadowAxis = new THREE.Vector3();
  private time = 0;
  private resultTime = 0;
  private resultVariant = crypto.getRandomValues(new Uint8Array(1))[0]%3;
  private elapsed = 0;
  private samples = 0;
  private ratio = 1;
  private size = [0, 0, 0];
  private destroyed = false;
  private cameraVector = new THREE.Vector3();
  get courtLayout() { return this.layout; }
  private layout: "single" | "columns" | "stacked" = "single";

  constructor(
    private canvas: HTMLCanvasElement,
    private sport: SportId,
    private quality: "auto" | "low",
    private focus = "p0",
    private sunDirection = isPoseSport(sport) || sport === "baseball" ? nextTennisSun() : tennisSun,
    private secondary = "p1",
  ) {
    this.scene.matrixWorldAutoUpdate = false;
    try {
      this.view = new THREE.WebGLRenderer({
        canvas,
        antialias: quality === "auto",
        powerPreference: "low-power",
      });
      if (isPoseSport(sport) || sport==="bowling" || sport==="baseball") this.tennisTile = tennisMaterial(this.material,sport==="bowling");
      this.view.outputColorSpace = THREE.SRGBColorSpace;
      const { sky, depth } = arenas[sport];
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.Fog(sky, depth * 3 + 12, depth * 6 + 28);
      this.scene.add(new THREE.HemisphereLight("#fff8e4", "#567c6b", 2.1));
      const sun = new THREE.DirectionalLight("#fff3cf", 2.0);
      sun.position.set(...this.sunDirection);
      this.scene.add(sun);
      const { scenery, crowd, courtNet, shadowTrees } = buildArena(sport);
      this.crowd = crowd.mesh(this.material);
      this.scene.add(scenery.mesh(this.material), this.crowd);
      if (courtNet) {
        const netMesh = courtNet.mesh(this.material);
        const vertices = netMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
        this.netVertices = vertices.setUsage(THREE.DynamicDrawUsage);
        this.netRest = Float32Array.from(vertices.array);
        const shadowVertices: number[] = [];
        if (sport === "tennis") {
          tennisNetShadow((a,b) => shadowVertices.push(a.x,a.y,a.z,b.x,b.y,b.z), this.sunDirection);
        } else {
          beachNetLines((a,b) => {
            for (const [x,y,z] of [a,b]) {
              const shadow=projectTennisShadow({x,y,z},this.sunDirection);
              shadowVertices.push(shadow.x,.012,shadow.z);
            }
          });
        }
        const geometry = new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(shadowVertices,3));
        this.tennisNetShadow = new THREE.LineSegments(geometry,
          new THREE.LineBasicMaterial({color:"#362e27", transparent:true, opacity:.28, depthWrite:false}));
        this.scene.add(netMesh,this.tennisNetShadow);
        this.environmentShadows = shadowTrees;
        this.tennisShadows = new TennisShadows(this.sunDirection);
        this.scene.add(this.tennisShadows);
      }
      if(sport==="boxing"){
        this.tennisShadows=new TennisShadows([.23,1,-.17])
        const light=new THREE.DirectionalLight('#c3eaff',1.25)
        light.position.set(-1,4,-3)
        const rays=[]
        for(let i=0;i<14;i++){
          const a=i*Math.PI/7,d=i%2?.84:1
          for(const k of [.52,d])rays.push(new THREE.Vector3(k*Math.cos(a),k*Math.sin(a),0))
        }
        this.impact=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rays),new THREE.LineBasicMaterial({transparent:true,depthWrite:false,depthTest:false}))
        this.impact.renderOrder=4
        this.scene.add(this.tennisShadows,light,this.impact)
      }
      if(sport==="pingpong"){
        this.tennisShadows=new TennisShadows(this.sunDirection)
        this.scene.add(this.tennisShadows)
      }
      if (sport === "bowling") {
        this.bowlingEquipment=new BowlingEquipment();
        this.bowlingView=new BowlingLaneView(this.material,quality==="low");
        this.tennisShadows=new TennisShadows([.15,1,-.12]);
        this.scene.add(this.bowlingView,this.tennisShadows);
      }
      if (sport === "baseball") {
        this.tennisShadows = new TennisShadows(this.sunDirection);
        for (let x = -baseballFenceHalfWidth; x <= baseballFenceHalfWidth; x += 1.6)
          this.environmentShadows.push({ x, y: 1.4, z: baseballFenceZ(x) });
        this.scene.add(this.tennisShadows);
        const panel = document.createElement("canvas");
        panel.width = 512;
        panel.height = 144;
        const ctx = panel.getContext("2d");
        if (ctx) {
          const texture = new THREE.CanvasTexture(panel);
          texture.colorSpace = THREE.SRGBColorSpace;
          const material = new THREE.MeshBasicMaterial({ map: texture });
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(baseballBoard.width, baseballBoard.height), material);
          mesh.position.set(baseballBoard.x,baseballBoard.y,baseballBoard.z);
          this.baseballScoreboard = { ctx, texture, material, last: "" };
          this.scene.add(mesh);
        }
      }
      if (sport === "volleyball" && quality === "auto") {
        this.beachDust = new BeachDust();
        this.scene.add(this.beachDust);
      }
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
    this.flat = new FlatView(this.fallback, this.sport, this.focus, this.sunDirection,undefined,undefined,this.secondary);
  }
  render(frame: GameFrame, dt: number, diagnostics = false, split = false) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w <= 1 || h <= 1) return;

    this.layout = split ? (w >= h ? "columns" : "stacked") : "single";
    this.time += dt;
    if (isPoseSport(this.sport)) {
      this.resultTime = frame.finished ? this.resultTime+dt : 0;
      if (frame.finished) frame = (this.sport === "tennis" ? animateTennisResult : animateVolleyballResult)(frame,this.resultTime,this.resultVariant);
    }
    if (this.flat) {
      this.flat.render(frame, this.time, diagnostics, courtViewports(w,h,split), split ? 1 : 1.5);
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
      }
      this.elapsed = 0;
      this.samples = 0;
    }
    const ratio = split ? Math.min(this.ratio,1) : this.ratio;
    if (w !== this.size[0] || h !== this.size[1] || ratio !== this.size[2]) {
      this.size = [w, h, ratio];
      view.setPixelRatio(ratio);
      view.setSize(w, h, false);
    }
    if (this.crowd && this.quality !== "low") {
      const winning = frame.finished && (this.sport === "volleyball" ? frame.volleyball?.winner === Number(this.focus.slice(1))%2 : tennisResultWon(frame,Number(this.focus.slice(1))));
      const cheering = frame.baseball?.phase === "home-run";
      this.crowd.position.y = this.sport === "baseball" ? (cheering ? Math.sin(this.time*8)*.047 : 0)
        : !isPoseSport(this.sport) || winning ? Math.sin(this.time*5)*.045 : 0;
    }
    const ripple = frame.tennis?.netRipple ?? frame.volleyball?.netRipple;
    if (this.netVertices && this.netRest && (ripple || this.netMoving)) {
      for (let i=0;i<this.netVertices.count;i++) {
        const at = i*3;
        const phase = ripple ? this.sport === "volleyball"
          ? tennisNetOffset(this.netRest[at],this.netRest[at+1],ripple,beachCourt.width,beachCourt.meshBottom)
          : tennisNetOffset(this.netRest[at],this.netRest[at+1],ripple) : 0;
        this.netVertices.setZ(i,this.netRest[at+2]+phase);
      }
      this.netVertices.needsUpdate = true;
      this.netMoving = !!ripple;
    }
    if (frame.bowling) this.bowlingView?.update(frame.bowling);
    if (frame.baseball?.trail) {
      const path = frame.baseball.trail
      if (!this.baseballTail) {
        this.baseballTail = new THREE.InstancedMesh(new THREE.SphereGeometry(.052, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .14, depthWrite: false }), 45)
        this.baseballTail.frustumCulled = false
        this.scene.add(this.baseballTail)
      }
      const tail = this.baseballTail
      tail.count = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i-1], b = path[i]
        const speed = Math.min(1, Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*9)
        for (let j = 0; j < 5; j++) {
          const t = j/5, size = (i-1+t)/9 * speed
          if (size < .08) continue
          tail.setMatrixAt(tail.count++, this.tailMatrix.makeScale(size,size,size)
            .setPosition(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t))
        }
      }
      tail.instanceMatrix.needsUpdate = true
    }
    if (frame.baseball?.scoreboard && this.baseballScoreboard) {
      const { inning, half, balls, strikes, outs } = frame.baseball.scoreboard;
      const [first, second] = frame.scores;
      const line = `${half === "top" ? "↑" : "↓"} ${inning}     B ${balls}   S ${strikes}   O ${outs}`;
      const panel = this.baseballScoreboard;
      const key = [first.label, first.value, second.label, second.value, line].join("\n");
      if (panel.last !== key) {
        panel.last = key;
        const {ctx} = panel;
        ctx.fillStyle = "#182f2b";
        ctx.fillRect(0,0,512,144);
        ctx.fillStyle = "#3e5b47";
        ctx.fillRect(0,100,512,44);
        ctx.textAlign = "center";
        ctx.fillStyle = "#e9efd6";
        ctx.font = "700 20px system-ui";
        ctx.fillText(first.label, 123, 27, 207);
        ctx.fillText(second.label, 389, 27, 207);
        ctx.fillStyle = "#e9f793";
        ctx.font = "700 52px monospace";
        ctx.fillText(first.value,123,83);
        ctx.fillText(second.value,389,83);
        ctx.font = "700 22px monospace";
        ctx.fillText(line,256,130);
        panel.texture.needsUpdate = true;
      }
    }
    if(this.impact){
      const hit=frame.fight?.impact
      this.impact.visible=!!hit
      if(hit){
        const t=Math.min(1,hit.age/.18)
        this.impact.position.copy(hit.position)
        this.impact.material.color.set(hit.blocked?'#67f6f0':'#ffed97')
        this.impact.material.opacity=1-t
        this.impact.scale.setScalar((.13+.22*t)*(.68+hit.strength*.55))
        this.impact.quaternion.copy(this.cameras[0].camera.quaternion)
      }
    }
    const shadows = this.tennisShadows;
    if (shadows) {
      shadows.count = 0;
      for (const tree of this.environmentShadows) shadows.addShadow(tree,tree.y*.42,tree.y*.34,.29);
      const post=this.sport === "volleyball" ? beachCourt.post : netEnd;
      if (isPoseSport(this.sport)) for (const x of [-post,post]) shadows.addShadow({x,y:.22,z:0},.20,.17,.27);
    }
    for (const object of this.objects.values()) object.visible = false;
    for (const entity of frame.entities) {
      if (this.sport === "baseball" && entity.id === "catcher" && !baseballShowsCatcher(frame)) continue;
      const objectId=this.sport==="bowling" && entity.kind==="ball" ? "bowling-ball-"+entity.color : entity.id;
      let object = this.objects.get(objectId);
      if (object instanceof Athlete && !object.matches(entity)) {
        object.disposeModel();
        object.removeFromParent();
        object = undefined;
      }
      if (!object) {
        object =
          entity.kind === "player"
            ? new Athlete(this.sport, entity, this.material)
            : this.bowlingEquipment && entity.kind==="pin" ? this.bowlingEquipment.pinMesh()
              : this.bowlingEquipment && entity.kind==="ball" ? this.bowlingEquipment.ballMesh(entity.color)
                : sportsProp(this.sport, entity, this.material);
        this.objects.set(objectId, object);
        this.scene.add(object);
      }
      object.visible = true;
      if (object instanceof Athlete) {
        if(frame.bowling) object.bowlingOpacity(frame.bowling.aim.ghost);
        object.update(
          entity,
          dt,
          this.time,
          frame.finished &&
            frame.winner !== undefined &&
            (entity.id === "p" + frame.winner || this.sport==="bowling" && entity.id === "bowler"+frame.winner),
          this.sport === "tennis" ? tennisStrokeStance(frame,entity) : this.sport === "bowling" ? !['approach','backswing','forward'].includes(entity.action??'') : this.sport === "volleyball" && (entity.airborne || entity.crouch!>.09 || !frame.volleyball?.inPlay),
        );
      } else {
        object.position.set(entity.x, entity.y, entity.z);
        if (entity.rotation) {
          const {x, y, z, w} = entity.rotation;
          object.quaternion.set(x, y, z, w);
        } else {
          object.rotation.set(entity.tilt ?? 0, entity.yaw ?? 0, 0);
        }
      }
    }
    if (this.sport === "baseball") {
      const bat = this.objects.get("batter")?.getObjectByName("tracked-baseball-bat");
      if (bat?.visible && frame.entities.some(e=>e.id==="batter" && e.baseballBat)) {
        bat.updateWorldMatrix(true, false);
        // The modeled bat runs along local Z; sample its barrel end in world space.
        const tip = this.batTrailTip.set(0, 0, baseballBat.tip-baseballBat.lowerHand).applyMatrix4(bat.matrixWorld);
        const previous = this.batTrailSamples[0];
        const distance = previous ? tip.distanceTo(previous.tip) : 0;
        if (distance > 2 || dt > .15) {
          this.batTrailSamples.length = 0;
          this.batTrailSpeed = 0;
        } else {
          this.batTrailSpeed = Math.max(this.batTrailSpeed*Math.exp(-dt*23), distance/Math.max(dt, 1/120));
        }
        const sample = this.batTrailSamples.length === 7 ? this.batTrailSamples.pop()!
          : {tip:new THREE.Vector3(), inner:new THREE.Vector3()};
        sample.tip.copy(tip);
        sample.inner.set(0,0,baseballBat.sweetSpot-baseballBat.lowerHand).applyMatrix4(bat.matrixWorld);
        this.batTrailSamples.unshift(sample);
      } else {
        this.batTrailSamples.length = 0;
        this.batTrailSpeed = 0;
      }
      if (!this.baseballBatTrail) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(7 * 6), 3).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(7 * 8), 4).setUsage(THREE.DynamicDrawUsage));
        geometry.setIndex(Array.from({length:6},(_,i)=>[2*i,2*i+1,2*i+2,2*i+2,2*i+1,2*i+3]).flat());
        this.baseballBatTrail = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
          side: THREE.DoubleSide, forceSinglePass: true,
          vertexColors: true, transparent: true, opacity: 0, depthWrite: false,
        }));
        this.baseballBatTrail.frustumCulled = false;
        this.baseballBatTrail.renderOrder = 1;
        this.scene.add(this.baseballBatTrail);
      }
      const trail = this.baseballBatTrail;
      const positions = trail.geometry.getAttribute("position"), colors = trail.geometry.getAttribute("color");
      const speed = THREE.MathUtils.smoothstep(this.batTrailSpeed, 1.8, 8);
      const count = this.batTrailSamples.length;
      for (let i=0; i<count; i++) {
        const {tip,inner}=this.batTrailSamples[i];
        positions.setXYZ(i*2,tip.x,tip.y,tip.z);
        positions.setXYZ(i*2+1,inner.x,inner.y,inner.z);
        colors.setXYZW(i*2,1,.92,.65,1-i/6);
        colors.setXYZW(i*2+1,1,.77,.42,0);
      }
      positions.needsUpdate = colors.needsUpdate = true;
      trail.geometry.setDrawRange(0, Math.max(0,count-1)*6);
      trail.material.opacity = .54 * speed;
      trail.visible = speed > .01 && count > 1;
    }
    this.beachDust?.update(frame.entities,dt);
    if (shadows) {
      for (const e of frame.entities) {
        if (this.sport === "baseball" && e.id === "catcher" && !baseballShowsCatcher(frame)) continue;
        if (e.kind === "ball") {
          if(this.sport==='bowling'&&e.y<.0) continue;
          const height = Math.min(7,e.y);
          const base=this.sport === "volleyball" ? beachCourt.radius : this.sport==='bowling'?bowlingLane.ballRadius
            : this.sport === "baseball" ? .105 : .19;
          const depth=this.sport === "volleyball" ? beachCourt.radius*.84 : .16;
          shadows.addShadow(e,base+height*.026,depth+height*.021,.61-height*.032);
        }
        if (this.sport==="bowling" && e.kind==="pin" && e.y>=-.025) shadows.addShadow(this.shadowPoint.set(e.x,.065+e.y,e.z),.116,.085,.33);
        if (e.kind !== "player") continue;
        const height = this.sport === "volleyball" || this.sport === "baseball" ? e.y : 0;
        shadows.addShadow(this.shadowPoint.set(e.x,.62+height,e.z),.59,.48,.39);
        if (e.baseballBat) {
          const bat = this.objects.get(e.id)?.getObjectByName("tracked-baseball-bat");
          if (bat) {
            this.shadowAxis.set(0,0,1).applyQuaternion(e.baseballBat.rotation).applyAxisAngle(THREE.Object3D.DEFAULT_UP,Math.PI);
            const angle = Math.atan2(-this.shadowAxis.z, this.shadowAxis.x);
            shadows.addShadow(bat.getWorldPosition(this.shadowPoint).addScaledVector(this.shadowAxis, .52), .583, .11, .26, angle);
          }
        }
        if (this.sport !== "tennis") continue;
        const actor = this.objects.get(e.id)!;
        const racket = actor.getObjectByName(e.arm ? "tracked-racket" : "action-racket")!;
        if (e.arm) {
          this.shadowAxis.set(1,0,0).applyQuaternion(e.arm.rotation).applyAxisAngle(THREE.Object3D.DEFAULT_UP,Math.PI);
          const angle = Math.atan2(-this.shadowAxis.z,this.shadowAxis.x);
          shadows.addShadow(racket.getWorldPosition(this.shadowPoint),.32,.128,.26,angle);
        } else {
          racket.getWorldPosition(this.shadowPoint);
          shadows.addShadow(this.shadowPoint,.28,.13,.23);
        }
      }
      shadows.refresh();
    }
    if (diagnostics && frame.tennis) {
      if (!this.trace) {
        this.trace = new TennisTrace();
        this.scene.add(this.trace);
      }
      this.trace.visible = true;
      this.trace.update(frame.tennis, frame.entities.find(e => e.id === "ball"));
    } else if (this.trace) this.trace.visible = false;
    if (diagnostics && frame.volleyball) {
      if (!this.volleyTrace) {
        const geometry=new THREE.BufferGeometry();
        for (const attr of ["position","color"])
          geometry.setAttribute(attr,new THREE.BufferAttribute(new Float32Array(640*3),3).setUsage(THREE.DynamicDrawUsage));
        this.volleyTrace=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({vertexColors:true,depthTest:false}));
        this.volleyTrace.frustumCulled=false;
        this.volleyTrace.renderOrder=2;
        this.scene.add(this.volleyTrace);
      }
      const {geometry}=this.volleyTrace;
      const position=geometry.getAttribute("position"), color=geometry.getAttribute("color");
      let n=0;
      drawVolleyballContactOverlay(frame.volleyball,(a,b,kind)=>{
        const tint=volleyballTraceColors[kind];
        for (const p of [a,b]) {
          position.setXYZ(n,p.x,p.y,p.z);
          color.setXYZ(n++,tint.r,tint.g,tint.b);
        }
      });
      this.volleyTrace.visible=true;
      position.needsUpdate=color.needsUpdate=true;
      geometry.setDrawRange(0,n);
    } else if (this.volleyTrace) this.volleyTrace.visible=false;
    if (diagnostics && frame.baseball?.diagnostics) {
      if (!this.baseballTrace) {
        const geometry = new THREE.BufferGeometry();
        for (const name of ["position","color"])
          geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(256*3),3).setUsage(THREE.DynamicDrawUsage));
        this.baseballTrace = new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({ vertexColors:true, depthTest:false }));
        this.baseballTrace.frustumCulled = false;
        this.baseballTrace.renderOrder = 2;
        this.scene.add(this.baseballTrace);
      }
      const {geometry} = this.baseballTrace;
      const position = geometry.getAttribute("position"), color = geometry.getAttribute("color"), tint = new THREE.Color();
      let n = 0;
      drawBaseballContactOverlay(frame.baseball,(from,to,paint) => {
        tint.set(paint);
        for (const p of [from,to]) {
          position.setXYZ(n,p.x,p.y,p.z);
          color.setXYZ(n++,tint.r,tint.g,tint.b);
        }
      });
      this.baseballTrace.visible = true;
      position.needsUpdate = color.needsUpdate = true;
      geometry.setDrawRange(0,n);
    } else if (this.baseballTrace) this.baseballTrace.visible = false;
    // Update the world once, then draw both views into the same framebuffer.
    // In split view the courts together cover the original pixel area.
    view.setScissorTest(split);
    if (!split && this.cameras[1]) this.cameras[1].ready = false;
    this.scene.updateMatrixWorld();
    const bowlingCut = frame.bowling?.phase==="reset" && this.bowlingTurn!==frame.bowling.turn;
    this.bowlingTurn=frame.bowling?.turn;
    // Divide the actual framebuffer first. Three rounds logical viewport
    // coordinates but floors the canvas dimensions at fractional pixel ratios.
    const panes = courtViewports(this.canvas.width,this.canvas.height,split);
    for (const [index,pane] of panes.entries()) {
      const rig = this.cameras[index] ?? (this.cameras[index] = cameraRig());
      const {camera,target} = rig;
      const aspect = pane.width/pane.height;
      const shot = cameraShot(this.sport,frame,aspect,arenas[this.sport].depth,index === 0 ? this.focus : this.secondary,this.time);
      const baseballRate = frame.baseball?.phase === "field" || frame.baseball?.phase === "throw" ? 9 : 4.8;
      const easing = rig.ready && !bowlingCut && !(frame.baseball && (frame.baseball.resetFade??0)>.75) ? 1-Math.exp(-(this.sport === "baseball" ? baseballRate : isPoseSport(this.sport) ? 4.7 : 7)*dt) : 1;
      rig.ready = true;
      camera.position.lerp(this.cameraVector.set(...shot.eye),easing);
      target.lerp(this.cameraVector.set(...shot.target),easing);
      camera.lookAt(target);
      camera.aspect = aspect;
      camera.fov = THREE.MathUtils.lerp(camera.fov,shot.fov,easing);
      camera.updateProjectionMatrix();
      this.trace?.faceCamera(camera);
      const y = (this.canvas.height-pane.y-pane.height)/ratio;
      view.setViewport(pane.x/ratio,y,pane.width/ratio,pane.height/ratio);
      if (split) view.setScissor(pane.x/ratio,y,pane.width/ratio,pane.height/ratio);
      view.render(this.scene,camera);
    }
    view.setScissorTest(false);
  }
  bowlingListener():Vec3 { return this.flat?.bowlingListener()??this.cameras[0].camera.position; }

  tennisPoint(p: Vec3, pane = 0) {
    if (this.flat) return this.flat.tennisPoint(p,pane);
    const rig = this.cameras[pane];
    if (!rig?.ready) return;
    this.cameraVector.copy(p).project(rig.camera);
    return tennisCallPosition(this.cameraVector.x, this.cameraVector.y);
  }

  dispose() {
    this.destroyed = true;
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.trace?.dispose();
    this.impact?.material.dispose();this.impact?.geometry.dispose();
    this.bowlingView?.dispose();
    this.bowlingEquipment?.dispose();
    this.volleyTrace?.geometry.dispose();
    this.volleyTrace?.material.dispose();
    this.baseballTail?.geometry.dispose();
    this.baseballTail?.material.dispose();
    this.baseballTail?.dispose();
    this.baseballTrace?.geometry.dispose();
    this.baseballTrace?.material.dispose();
    this.baseballBatTrail?.geometry.dispose();
    this.baseballBatTrail?.material.dispose();
    this.baseballScoreboard?.material.dispose();
    this.baseballScoreboard?.texture.dispose();
    this.scene.traverse((object) => {
      if (object instanceof Athlete) object.releaseFace();
      if (object instanceof THREE.Mesh && object.name!=="bowling-ball" && object.name!=="bowling-pin") {
        object.geometry.dispose();
        if (object.name === "volleyball-ball") (object.material as THREE.Material).dispose();
      }
      if (object instanceof BeachDust) { object.geometry.dispose(); (object.material as THREE.Material).dispose(); }
    });
    this.tennisNetShadow?.geometry.dispose();
    this.tennisNetShadow?.material.dispose();
    this.tennisShadows?.material.dispose();
    this.tennisShadows?.dispose();
    this.tennisTile?.dispose();
    this.material.dispose();
    this.view?.dispose();
    this.fallback?.remove();
  }
}
