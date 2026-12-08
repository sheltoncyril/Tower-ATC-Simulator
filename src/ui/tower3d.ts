import * as THREE from 'three';
import type { Airport } from '../sim/airport';
import type { Aircraft, Game } from '../sim/game';
import { type Vec, dirFromHeading } from '../sim/geom';

/*
 * Experimental 3D "out of the tower window" view, built with three.js.
 * World mapping: sim (x east, y north, alt up) -> three (x, y = alt, z = -north).
 * The camera sits in the tower cab and looks at the selected aircraft (or the active runway).
 */

const TOWER_HEIGHT = 75;

const toV3 = (p: Vec, alt = 0) => new THREE.Vector3(p.x, alt, -p.y);

interface AcMesh {
  group: THREE.Group;
  label: THREE.Sprite;
  key: string;
}

export class Tower3DView {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private meshes = new Map<number, AcMesh>();
  private airportId = '';
  private lookAt = new THREE.Vector3();
  private airportGroup = new THREE.Group();

  private hemi = new THREE.HemisphereLight(0xcfe8ff, 0x3a5a3a, 1.1);
  private sun = new THREE.DirectionalLight(0xffffff, 1.4);
  private skyKey = '';

  /** Sky colour and light for the local time and visibility: day, dusk/dawn, night. */
  private applySky(game: Game): void {
    const hour = (game.clock / 3600) % 24;
    const vis = game.wx.state.visibilityM;
    const night = hour < 5.5 || hour >= 20;
    const twilight = !night && (hour < 7 || hour >= 18.5);
    const key = `${night}|${twilight}|${vis < 8000}`;
    if (key === this.skyKey) return;
    this.skyKey = key;
    const sky = night ? 0x0b1626 : twilight ? 0x6a7fa0 : vis < 8000 ? 0xa9b4bd : 0x8ec5ff;
    this.scene.background = new THREE.Color(sky);
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color = new THREE.Color(sky);
    this.hemi.intensity = night ? 0.35 : twilight ? 0.8 : 1.1;
    this.sun.intensity = night ? 0.15 : twilight ? 0.7 : 1.4;
  }

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 5, 60000);
    this.scene.add(this.hemi);
    this.sun.position.set(-2000, 4000, 1500);
    this.scene.add(this.sun);
    this.scene.add(this.airportGroup);
    this.resize();
  }

  resize(): void {
    const w = this.container.clientWidth || 400;
    const h = this.container.clientHeight || 240;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    disposeObject(this.scene);
    this.meshes.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private buildAirport(game: Game): void {
    const ap = game.airport;
    this.airportId = ap.icao;
    for (const c of [...this.airportGroup.children]) disposeObject(c);
    this.airportGroup.clear();
    const vis = game.wx.state.visibilityM;
    const sky = vis < 8000 ? 0xa9b4bd : 0x8ec5ff;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, Math.min(2000, vis * 0.25), Math.max(400, vis * 1.1));
    this.skyKey = '';

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000), new THREE.MeshLambertMaterial({ color: 0x4f6b3c }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(ap.view.center.x, -0.5, -ap.view.center.y);
    this.airportGroup.add(ground);

    for (const p of ap.polygons) {
      const shape = new THREE.Shape(p.points.map((q) => new THREE.Vector2(q.x, q.y)));
      const color = p.kind === 'water' ? 0x2d5f8a : p.kind === 'apron' ? 0x8a8f94 : p.kind === 'terminal' ? 0xd7dde3 : 0x4f6b3c;
      const height = p.kind === 'terminal' ? 18 : 0.3;
      const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = p.kind === 'water' ? -0.2 : 0;
      this.airportGroup.add(mesh);
    }

    const taxiMat = new THREE.MeshLambertMaterial({ color: 0x6d7276 });
    for (const e of ap.edges) {
      if (e.runway) continue;
      const a = ap.nodes.get(e.from)!.pos;
      const b = ap.nodes.get(e.to)!.pos;
      this.airportGroup.add(this.strip(a, b, 23, 0.4, taxiMat));
    }
    const rwyMat = new THREE.MeshLambertMaterial({ color: 0x3b3f44 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const r of ap.runways) {
      const a = r.ends[0].threshold;
      const b = r.ends[1].threshold;
      this.airportGroup.add(this.strip(a, b, r.width, 0.6, rwyMat));
      // Centreline dashes.
      const d = dirFromHeading(r.ends[0].heading);
      for (let s = 80; s < r.length - 80; s += 60) {
        const p1 = { x: a.x + d.x * s, y: a.y + d.y * s };
        const p2 = { x: a.x + d.x * (s + 30), y: a.y + d.y * (s + 30) };
        this.airportGroup.add(this.strip(p1, p2, 1, 0.7, lineMat));
      }
      for (const end of r.ends) {
        const dd = dirFromHeading(end.heading);
        const n = { x: -dd.y, y: dd.x };
        for (let i = -3; i <= 3; i++) {
          if (!i) continue;
          const off = (i / 3.5) * (r.width / 2);
          const p1 = { x: end.threshold.x + n.x * off + dd.x * 10, y: end.threshold.y + n.y * off + dd.y * 10 };
          const p2 = { x: p1.x + dd.x * 45, y: p1.y + dd.y * 45 };
          this.airportGroup.add(this.strip(p1, p2, 2, 0.7, lineMat));
        }
      }
    }
    // Tower.
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(6, 9, TOWER_HEIGHT - 6, 12), new THREE.MeshLambertMaterial({ color: 0xe6e6e6 }));
    tower.position.copy(toV3(ap.tower, (TOWER_HEIGHT - 6) / 2));
    this.airportGroup.add(tower);
    this.lookAt.copy(toV3(game.arrEnd.threshold));
  }

  private strip(a: Vec, b: Vec, width: number, y: number, mat: THREE.Material): THREE.Mesh {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, len + width * 0.5), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -Math.atan2(b.x - a.x, b.y - a.y);
    m.position.set((a.x + b.x) / 2, y, -(a.y + b.y) / 2);
    return m;
  }

  private aircraftMesh(ac: Aircraft, color: string): AcMesh {
    const group = new THREE.Group();
    const s = ac.type.span;
    const mat = new THREE.MeshLambertMaterial({ color: 0xf4f6f8 });
    const accent = new THREE.MeshLambertMaterial({ color: new THREE.Color(color) });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.06, s * 0.05, s * 0.95, 10), mat);
    body.rotation.x = Math.PI / 2;
    group.add(body);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(s * 0.06, 10, 8), mat);
    nose.position.z = -s * 0.47;
    group.add(nose);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.015, s * 0.14), mat);
    wing.position.z = -s * 0.05;
    group.add(wing);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(s * 0.36, s * 0.012, s * 0.08), mat);
    stab.position.z = s * 0.42;
    group.add(stab);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(s * 0.012, s * 0.18, s * 0.12), accent);
    fin.position.set(0, s * 0.1, s * 0.42);
    group.add(fin);
    for (const side of [-1, 1]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.035, s * 0.035, s * 0.12, 8), accent);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(side * s * 0.2, -s * 0.05, -s * 0.12);
      group.add(eng);
    }
    const label = this.makeLabel(ac.callsign, color);
    group.add(label);
    label.position.set(0, s * 0.2, 0);
    this.scene.add(group);
    return { group, label, key: color };
  }

  private makeLabel(text: string, color: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(10,16,20,0.75)';
    ctx.fillRect(0, 8, 256, 48);
    ctx.font = 'bold 34px ui-monospace, Menlo, monospace';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);
    const tex = new THREE.CanvasTexture(c);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
    sprite.scale.set(0.07, 0.0175, 1);
    sprite.renderOrder = 10;
    sprite.center.set(0.5, -0.8);
    return sprite;
  }

  update(game: Game, selected: string | null, colorFor: (ac: Aircraft) => string): void {
    if (this.airportId !== game.airport.icao) this.buildAirport(game);
    this.applySky(game);
    // Live visibility: fog closes in with the weather.
    const vis = game.wx.state.visibilityM;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = Math.min(2000, vis * 0.25);
      this.scene.fog.far = Math.max(400, vis * 1.1);
    }
    const seen = new Set<number>();
    for (const ac of game.aircraft) {
      seen.add(ac.id);
      const color = colorFor(ac);
      let m = this.meshes.get(ac.id);
      if (m && m.key !== color) {
        this.scene.remove(m.group);
        disposeObject(m.group);
        this.meshes.delete(ac.id);
        m = undefined;
      }
      if (!m) {
        m = this.aircraftMesh(ac, color);
        this.meshes.set(ac.id, m);
      }
      m.group.position.copy(toV3(ac.pos, ac.alt + ac.type.span * 0.08));
      m.group.rotation.set(0, -(ac.hdg * Math.PI) / 180, 0);
      // Pitch up on climb / go-around.
      if (ac.phase === 'climb' || ac.phase === 'goaround') m.group.rotateX(0.12);
      m.label.visible = true;
    }
    for (const [id, m] of this.meshes) {
      if (!seen.has(id)) {
        this.scene.remove(m.group);
        disposeObject(m.group);
        this.meshes.delete(id);
      }
    }
    // Camera in the tower cab, smoothly turning to the selected aircraft.
    const eye = toV3(game.airport.tower, TOWER_HEIGHT);
    this.camera.position.copy(eye);
    const sel = selected ? game.byCallsign(selected) : null;
    const target = sel ? toV3(sel.pos, sel.alt) : toV3(game.arrEnd.threshold);
    this.lookAt.lerp(target, 0.08);
    this.camera.lookAt(this.lookAt);
    // Zoom in on distant targets like binoculars.
    const d = eye.distanceTo(this.lookAt);
    const fov = Math.max(8, Math.min(55, (2 * Math.atan(220 / Math.max(1, d)) * 180) / Math.PI));
    this.camera.fov += (fov - this.camera.fov) * 0.08;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  /** Is WebGL available in this browser? */
  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  }
}

/** Free GPU resources held by an object tree. */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshBasicMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

export type { Airport };
