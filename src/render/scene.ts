import {
  AmbientLight,
  Color,
  DoubleSide,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SpotLight,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { AGENT_SIZES } from '../agents/agent';
import { dirOf } from '../core/math';
import { engineRpm } from '../vehicle/engine-rpm';
import type { Settings } from '../core/settings';
import type { Simulation } from '../sim/simulation';
import { createCockpit } from './cockpit';
import { NO_ASSETS, type RenderAssets } from './assets';
import { worldTextures } from './asset-textures';
import { type ModelLibrary, animatePerson, buildModelLibrary, idHash } from './models';
import { type VehicleVisual, createVehicle, updateVehicleLights } from './vehicles';
import { WorldProps } from './props';
import { buildWorldMeshes } from './world-mesh';

export type CameraMode = 'COCKPIT' | 'CHASE' | 'TOP';

interface MirrorView {
  camera: PerspectiveCamera;
  target: WebGLRenderTarget;
  quad: Mesh;
  /** Where the mirror sits relative to the driver, and where it looks. */
  offset: { x: number; y: number; z: number };
  yaw: number;
  /** Screen placement as fractions of the canvas. */
  place: { x: number; y: number; w: number; h: number; anchor: 'left' | 'centre' | 'right' };
}

export class SceneRenderer {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  cameraMode: CameraMode = 'COCKPIT';
  private props: WorldProps;
  private world: ReturnType<typeof buildWorldMeshes>;
  private cockpit = createCockpit();
  private egoVisual: VehicleVisual;
  private pool = new Map<string, VehicleVisual>();
  private pedestrianPool = new Map<string, VehicleVisual>();
  private mirrors: MirrorView[] = [];
  private overlayScene = new Scene();
  private overlayCamera = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  private sun: DirectionalLight;
  private ambient: AmbientLight;
  private hemisphere: HemisphereLight;
  private headlights: SpotLight;
  private frameCount = 0;
  private chaseDistance = 7.5;
  private models: ModelLibrary;
  private lastAnimationTime = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private sim: Simulation,
    private settings: Settings,
    assets: RenderAssets = NO_ASSETS,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: settings.quality !== 'LOW', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.quality === 'HIGH' ? 2 : 1.25));
    this.renderer.shadowMap.enabled = settings.quality === 'HIGH';
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.autoClear = false;

    this.camera = new PerspectiveCamera(72, 1, 0.1, 1400);
    this.models = buildModelLibrary(assets.cars, assets.people, AGENT_SIZES.CAR);
    this.world = buildWorldMeshes(sim.world.graph, worldTextures(assets));
    this.scene.add(this.world.group);
    this.props = new WorldProps(sim.world.graph, sim.world.parkedCars, settings.seed, settings.quality, assets, this.models);
    this.scene.add(this.props.group);

    this.egoVisual = createVehicle('CAR', 0xdfe3e8, this.models);
    this.scene.add(this.egoVisual.group);
    this.scene.add(this.cockpit.group);

    this.hemisphere = new HemisphereLight(0xbcd4ea, 0x5a5a4a, 0.75);
    this.ambient = new AmbientLight(0xffffff, 0.35);
    this.sun = new DirectionalLight(0xfff3e0, 1.25);
    this.sun.position.set(90, 120, 60);
    this.sun.castShadow = settings.quality === 'HIGH';
    if (this.sun.castShadow) {
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.camera.near = 1;
      this.sun.shadow.camera.far = 320;
      this.sun.shadow.camera.left = -70;
      this.sun.shadow.camera.right = 70;
      this.sun.shadow.camera.top = 70;
      this.sun.shadow.camera.bottom = -70;
    }
    this.headlights = new SpotLight(0xfff0cc, 0, 70, 0.52, 0.55, 1.2);
    this.scene.add(this.hemisphere, this.ambient, this.sun, this.sun.target, this.headlights, this.headlights.target);

    this.applyWeather(settings);
    this.buildMirrors();
    this.resize();
  }

  applyWeather(settings: Settings): void {
    this.settings = settings;
    const night = settings.weather === 'NIGHT';
    const rain = settings.weather === 'RAIN';
    const sky = night ? 0x0a1020 : rain ? 0x8d9aa8 : 0x9fc3e8;
    this.scene.background = new Color(sky);
    this.scene.fog = new Fog(sky, night ? 60 : rain ? 90 : 240, night ? 320 : rain ? 420 : 950);
    this.hemisphere.intensity = night ? 0.2 : rain ? 0.55 : 0.75;
    this.ambient.intensity = night ? 0.18 : rain ? 0.42 : 0.35;
    this.sun.intensity = night ? 0.05 : rain ? 0.4 : 1.25;
    this.headlights.intensity = night ? 7 : rain ? 2 : 0;
  }

  private buildMirrors(): void {
    const places: MirrorView['place'][] = [
      { x: 0.5, y: 0.035, w: 0.3, h: 0.085, anchor: 'centre' },
      { x: 0.045, y: 0.62, w: 0.19, h: 0.14, anchor: 'left' },
      { x: 0.045, y: 0.62, w: 0.19, h: 0.14, anchor: 'right' },
    ];
    const offsets = [
      { x: 0.3, y: 0.42, z: 0.18 },
      { x: 0.05, y: -0.05, z: -0.95 },
      { x: 0.05, y: -0.05, z: 0.95 },
    ];
    const yaws = [Math.PI, Math.PI - 0.42, Math.PI + 0.42];
    for (let i = 0; i < 3; i++) {
      const target = new WebGLRenderTarget(384, 160);
      const camera = new PerspectiveCamera(i === 0 ? 46 : 52, 384 / 160, 0.3, 320);
      const quad = new Mesh(
        new PlaneGeometry(1, 1),
        new MeshBasicMaterial({ map: target.texture, side: DoubleSide, depthTest: false, depthWrite: false }),
      );
      quad.scale.x = -1; // mirrors show a flipped image
      this.overlayScene.add(quad);
      const frame = new Mesh(
        new PlaneGeometry(1, 1),
        new MeshBasicMaterial({ color: 0x0d0f12, side: DoubleSide, depthTest: false, depthWrite: false }),
      );
      frame.position.z = -0.1;
      quad.add(frame);
      frame.scale.set(1.06, 1.14, 1);
      this.mirrors.push({ camera, target, quad, offset: offsets[i], yaw: yaws[i], place: places[i] });
    }
  }

  resize(): void {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.overlayCamera.left = 0;
    this.overlayCamera.right = width;
    this.overlayCamera.top = 0;
    this.overlayCamera.bottom = height;
    this.overlayCamera.updateProjectionMatrix();
    for (const mirror of this.mirrors) {
      const w = mirror.place.w * width;
      const h = mirror.place.h * height;
      mirror.quad.scale.set(-w, h, 1);
      const x =
        mirror.place.anchor === 'centre'
          ? width * 0.5
          : mirror.place.anchor === 'left'
            ? width * mirror.place.x + w / 2
            : width * (1 - mirror.place.x) - w / 2;
      mirror.quad.position.set(x, mirror.place.y * height + h / 2, 0);
      mirror.camera.aspect = w / h;
      mirror.camera.updateProjectionMatrix();
    }
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  cycleCamera(): CameraMode {
    this.cameraMode = this.cameraMode === 'COCKPIT' ? 'CHASE' : this.cameraMode === 'CHASE' ? 'TOP' : 'COCKPIT';
    return this.cameraMode;
  }

  /** Syncs all dynamic objects and renders the frame. `throttle` drives the rev counter. */
  render(throttle = 0): void {
    const sim = this.sim;
    const state = sim.car.state;
    const time = sim.time;
    this.frameCount += 1;

    this.egoVisual.group.position.set(state.pos.x, 0, state.pos.z);
    this.egoVisual.group.rotation.y = -state.heading;
    this.egoVisual.group.visible = this.cameraMode !== 'COCKPIT';
    updateVehicleLights(this.egoVisual, state.indicator, state.brakeLights, time);

    this.syncAgents(time);
    this.syncPedestrians();

    this.props.update(sim.signals, time, sim.levelCrossingClosed(), sim.levelCrossingPhase());

    this.sun.position.set(state.pos.x + 90, 140, state.pos.z + 70);
    this.sun.target.position.set(state.pos.x, 0, state.pos.z);

    this.placeCamera(throttle);

    const night = this.settings.weather === 'NIGHT';
    if (night) {
      const dir = dirOf(state.heading);
      this.headlights.position.set(state.pos.x + dir.x * 1.8, 0.75, state.pos.z + dir.z * 1.8);
      this.headlights.target.position.set(state.pos.x + dir.x * 40, 0.2, state.pos.z + dir.z * 40);
    }

    this.renderer.clear();
    if (this.cameraMode === 'COCKPIT' && this.settings.mirrors) this.renderMirrors();
    this.renderer.render(this.scene, this.camera);
    if (this.cameraMode === 'COCKPIT' && this.settings.mirrors) {
      this.renderer.clearDepth();
      this.renderer.render(this.overlayScene, this.overlayCamera);
    }
  }

  private syncAgents(time: number): void {
    const seen = new Set<string>();
    for (const agent of this.sim.traffic.agents) {
      seen.add(agent.id);
      let visual = this.pool.get(agent.id);
      if (!visual) {
        visual = createVehicle(agent.kind, agent.colour, this.models);
        this.pool.set(agent.id, visual);
        this.scene.add(visual.group);
      }
      visual.group.position.set(agent.pos.x, 0, agent.pos.z);
      visual.group.rotation.y = -agent.heading;
      updateVehicleLights(visual, agent.indicator, agent.braking || agent.speed < 0.2, time, agent.siren);
    }
    for (const [id, visual] of this.pool) {
      if (seen.has(id)) continue;
      this.scene.remove(visual.group);
      this.pool.delete(id);
    }
  }

  private syncPedestrians(): void {
    const seen = new Set<string>();
    // Animation follows simulation time, so it freezes while the game is paused.
    const dt = Math.min(0.1, Math.max(0, this.sim.time - this.lastAnimationTime));
    this.lastAnimationTime = this.sim.time;
    for (const pedestrian of this.sim.pedestrians.pedestrians) {
      if (pedestrian.state === 'DONE') continue;
      seen.add(pedestrian.id);
      let visual = this.pedestrianPool.get(pedestrian.id);
      if (!visual) {
        const colour = pedestrian.child ? 0xe0603a : 0x3f5d8a;
        visual = createVehicle('PEDESTRIAN', colour, this.models, idHash(pedestrian.id));
        if (pedestrian.child) visual.group.scale.setScalar(0.62);
        this.pedestrianPool.set(pedestrian.id, visual);
        this.scene.add(visual.group);
      }
      visual.group.position.set(pedestrian.pos.x, 0, pedestrian.pos.z);
      visual.group.rotation.y = -pedestrian.heading;
      if (visual.person) animatePerson(visual.person, pedestrian.state === 'CROSSING' ? pedestrian.speed : 0, dt);
    }
    for (const [id, visual] of this.pedestrianPool) {
      if (seen.has(id)) continue;
      this.scene.remove(visual.group);
      this.pedestrianPool.delete(id);
    }
  }

  private placeCamera(throttle: number): void {
    const state = this.sim.car.state;
    const heading = state.heading;
    const dir = dirOf(heading);
    const right = { x: -dir.z, z: dir.x };
    if (this.cameraMode === 'COCKPIT') {
      const yaw = this.sim.observation.headYaw;
      // Driver's seat: slightly left of centre, eyes at 1.18 m.
      const eye = {
        x: state.pos.x + dir.x * 0.25 - right.x * 0.38,
        z: state.pos.z + dir.z * 0.25 - right.z * 0.38,
      };
      this.camera.position.set(eye.x, 1.2, eye.z);
      this.camera.rotation.set(0, -heading - Math.PI / 2 - yaw, 0);
      this.cockpit.group.visible = true;
      this.cockpit.group.position.set(state.pos.x, 1.2, state.pos.z);
      this.cockpit.group.rotation.y = -heading;
      this.cockpit.wheel.rotation.x = -state.steerAngle * 4.4;
      this.updateCluster(throttle);
      return;
    }
    this.cockpit.group.visible = false;
    if (this.cameraMode === 'CHASE') {
      const distance = this.chaseDistance + Math.abs(state.speed) * 0.12;
      this.camera.position.set(
        state.pos.x - dir.x * distance,
        3.1 + Math.abs(state.speed) * 0.02,
        state.pos.z - dir.z * distance,
      );
      this.camera.lookAt(state.pos.x + dir.x * 8, 1.1, state.pos.z + dir.z * 8);
      return;
    }
    this.camera.position.set(state.pos.x, 48, state.pos.z + 0.01);
    this.camera.lookAt(state.pos.x, 0, state.pos.z);
    this.camera.rotation.z = -heading - Math.PI / 2;
  }

  private updateCluster(throttle: number): void {
    const state = this.sim.car.state;
    const blink = Math.floor(this.sim.time * 1.6) % 2 === 0;
    const left = state.indicator === 'LEFT' || state.indicator === 'HAZARD';
    const right = state.indicator === 'RIGHT' || state.indicator === 'HAZARD';
    this.cockpit.cluster.update({
      speedKmh: Math.abs(state.speed) * 3.6,
      rpm: engineRpm(state.speed, throttle, state.gear),
      gear: state.gear,
      leftLamp: left && blink,
      rightLamp: right && blink,
      handbrake: state.handbrake,
    });
  }

  private renderMirrors(): void {
    // Mirrors are cheap at low resolution and every other frame.
    if (this.frameCount % 2 !== 0) return;
    const state = this.sim.car.state;
    const dir = dirOf(state.heading);
    const right = { x: -dir.z, z: dir.x };
    this.cockpit.group.visible = false;
    this.egoVisual.group.visible = false;
    for (const mirror of this.mirrors) {
      const pos = {
        x: state.pos.x + dir.x * mirror.offset.x + right.x * mirror.offset.z,
        z: state.pos.z + dir.z * mirror.offset.x + right.z * mirror.offset.z,
      };
      mirror.camera.position.set(pos.x, 1.15 + mirror.offset.y, pos.z);
      mirror.camera.rotation.set(0, -state.heading - Math.PI / 2 - mirror.yaw, 0);
      this.renderer.setRenderTarget(mirror.target);
      this.renderer.clear();
      this.renderer.render(this.scene, mirror.camera);
    }
    this.renderer.setRenderTarget(null);
    this.cockpit.group.visible = this.cameraMode === 'COCKPIT';
    this.egoVisual.group.visible = this.cameraMode !== 'COCKPIT';
  }

  dispose(): void {
    this.world.dispose();
    for (const mirror of this.mirrors) mirror.target.dispose();
    this.renderer.dispose();
  }

  stats(): { agents: number; signs: number; draws: number } {
    return {
      agents: this.sim.traffic.agents.length,
      signs: this.props.signCount(),
      draws: this.renderer.info.render.calls,
    };
  }
}
