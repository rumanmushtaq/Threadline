"use client";

import { Environment, MeshReflectorMaterial, Sparkles, Text, useGLTF, useTexture } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { StoreItem } from "@/server/store";
import { shopAt, STREET, type Side, type StreetShop } from "./street-layout";

export type PickRect = { left: number; top: number; width: number; height: number };
/** What the shopper is looking at: the shop on each side just ahead, which side they turned to. */
export type StreetView = { left: string | null; right: string | null; focus: Side | 0; place: "gate" | "street" | "end" };

const SERIF = "/store/fraunces-600.woff";
const SANS = "/store/inter-600.woff";
const GOLD = "#d8b46a";
/** Festoon bulbs: brighter than white, so the bloom pass gives them a halo. */
const BULB = new THREE.Color(5, 3.5, 1.7);
const EYE = 1.65;
/** Height of the brass rail in each shop window. */
const RAIL_Y = 2.55;
/** Ground-floor height: shop fronts stop here and the upper floors begin. */
const GROUND = 3.95;
const FLOOR_H = 2.25;
/** How deep the buildings are, so their sides read as solid from any angle. */
const DEPTH = 3;
/** postprocessing's ToneMappingMode.ACES_FILMIC (the composer turns the renderer's own tone mapping off). */
const ACES_FILMIC = 6;

/**
 * Each building's character: painted woodwork and plaster colour, wall finish, roof and whether
 * it has a long iron balcony on the first floor. Floors vary from two to four.
 */
const FACADES = [
  { wall: "#f1e4cf", trim: "#2f4a3a" }, // cream and racing green
  { wall: "#efd8cc", trim: "#2f3e52" }, // blush and navy
  { wall: "#e9e3d2", trim: "#6b2a32" }, // stone and burgundy
  { wall: "#f3e7c3", trim: "#1f1d1b" }, // butter and black
  { wall: "#dfe5dc", trim: "#545b34" }, // sage and olive
  { wall: "#f0dccd", trim: "#8e4a31" }, // apricot and terracotta
];
function character(look: number) {
  const colours = FACADES[look % FACADES.length];
  return {
    ...colours,
    finish: (["stucco", "plaster-brick", "brick"] as const)[look % 3],
    roof: look % 2 ? "clay_roof_tiles" : "grey_roof_tiles",
    floors: 2 + ((look * 5 + 1) % 3),
    balcony: look % 2 === 0,
  } as const;
}
const topOf = (from: number, floors: number) => from + floors * FLOOR_H + 0.3;
/** About two windows in five have a lamp on inside; the same ones on every visit. */
const litWindow = (look: number, floor: number, i: number) => seeded(look * 131 + floor * 17 + i * 7 + 3)() < 0.4;

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Threadline Street in 3D at dusk: photo-scanned materials and models (Poly Haven, CC0), an evening
 * sky, a low golden sun with long soft shadows, lamps and festoon bulbs glowing, lit rooms upstairs
 * and, on desktops, rain-wet cobbles that reflect it all. `walk` is how far the shopper has walked
 * (metres) and `steer` where they point, -1 (left) to 1 (right).
 */
export function StreetScene(props: {
  shops: StreetShop[];
  endZ: number;
  brand: string;
  prices: Record<string, string>;
  walk: React.RefObject<number>;
  steer: React.RefObject<number>;
  lowPower: boolean;
  onPick: (item: StoreItem, rect: PickRect) => void;
  onView: (view: StreetView) => void;
}) {
  const rich = !props.lowPower;
  return (
    <Canvas
      shadows={rich ? "soft" : false}
      dpr={rich ? [1, 1.5] : [1, 1.25]}
      gl={{ antialias: false, powerPreference: "high-performance" }}
      camera={{ fov: 58, near: 0.1, far: 140, position: [0, EYE, STREET.walkStartZ] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <fog attach="fog" args={["#d7b79a", 30, 90]} />
      <CameraRig walk={props.walk} steer={props.steer} shops={props.shops} endZ={props.endZ} onView={props.onView} />
      <Suspense fallback={null}>
        <Environment files="/street/sky-evening.hdr" background environmentIntensity={0.72} backgroundIntensity={0.95} />
        <Sun shadows={rich} />
        <Street endZ={props.endZ} shops={props.shops} wet={rich} />
        <Gateway />
        <EndBuilding endZ={props.endZ} brand={props.brand} />
        {props.shops.map((shop) => (
          <Shop key={shop.key} shop={shop} prices={props.prices} onPick={props.onPick} lights={rich} />
        ))}
        <Props shops={props.shops} endZ={props.endZ} />
        {rich && <Dust endZ={props.endZ} />}
        {rich && <ShadowFlags />}
      </Suspense>
      {rich && (
        <EffectComposer multisampling={0}>
          <N8AO aoRadius={0.9} intensity={2.4} distanceFalloff={1.2} halfRes />
          <Bloom luminanceThreshold={0.9} intensity={0.75} radius={0.75} mipmapBlur />
          <ToneMapping mode={ACES_FILMIC} />
          <SMAA />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/* ---------------------------------------------------------------- camera, sun, shadows */

function CameraRig(props: {
  walk: React.RefObject<number>;
  steer: React.RefObject<number>;
  shops: StreetShop[];
  endZ: number;
  onView: (view: StreetView) => void;
}) {
  const at = useRef({ walk: 0, steer: 0, bob: 0, lastKey: "" });
  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    // Phones held upright see a narrow slice; a wider lens keeps the shops on both sides in view.
    const fov = state.size.width < state.size.height ? 74 : 58;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const a = at.current;
    const before = a.walk;
    a.walk = THREE.MathUtils.damp(a.walk, props.walk.current, 2.4, dt);
    a.steer = THREE.MathUtils.damp(a.steer, props.steer.current, 2.8, dt);
    // A faint step in the walk while moving.
    a.bob += Math.abs(a.walk - before) * 4.2;
    const moving = THREE.MathUtils.clamp(Math.abs(a.walk - before) / Math.max(dt, 1e-3) / 3, 0, 1);

    const z = STREET.walkStartZ - a.walk;
    // Pointing right steps towards the right-hand shops and turns to face them (left the same).
    const s = Math.sign(a.steer) * smooth(THREE.MathUtils.clamp((Math.abs(a.steer) - 0.08) / 0.92, 0, 1));
    cam.position.set(s * 1.0, EYE + Math.sin(a.bob) * 0.02 * moving, z);
    const dir = new THREE.Vector3(0, -0.03, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -s * 1.0);
    cam.lookAt(cam.position.clone().add(dir));

    const ahead = z - 2.5;
    const view: StreetView = {
      left: shopAt(props.shops, -1, ahead)?.title ?? null,
      right: shopAt(props.shops, 1, ahead)?.title ?? null,
      focus: s > 0.3 ? 1 : s < -0.3 ? -1 : 0,
      place: z > STREET.gateZ - 0.5 ? "gate" : z < props.endZ + 7 ? "end" : "street",
    };
    const key = `${view.left}|${view.right}|${view.focus}|${view.place}`;
    if (key !== a.lastKey) {
      a.lastKey = key;
      props.onView(view);
    }
  });
  return null;
}

/** A low golden evening sun across the street. Its shadow box travels with the shopper. */
function Sun({ shadows }: { shadows: boolean }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    scene.add(l.target);
    return () => void scene.remove(l.target);
  }, [scene]);
  useFrame(({ camera }) => {
    const l = light.current;
    if (!l) return;
    const z = camera.position.z - 7;
    l.position.set(17, 8, z + 10);
    l.target.position.set(0, 0, z);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      intensity={2.7}
      color="#ffbf86"
      castShadow={shadows}
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.03}
      shadow-camera-left={-16}
      shadow-camera-right={16}
      shadow-camera-top={16}
      shadow-camera-bottom={-16}
      shadow-camera-near={1}
      shadow-camera-far={60}
    />
  );
}

/** Everything solid casts and catches shadows, except glass, overlays and the hanging pieces (noShadow). */
function ShadowFlags() {
  const { scene } = useThree();
  const tick = useRef(0);
  useFrame(() => {
    // Models and textures arrive over time; refresh the flags about once a second.
    if (tick.current++ % 60) return;
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.userData.noShadow) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  });
  return null;
}

/* ---------------------------------------------------------------- materials */

type Surface =
  | "white_stucco"
  | "plastered_wall_04"
  | "brick_wall_001"
  | "rough_plaster_brick"
  | "cobblestone_floor_001"
  | "concrete_pavement"
  | "oak_wood_planks"
  | "marble_01"
  | "large_sandstone_blocks"
  | "clay_roof_tiles"
  | "grey_roof_tiles";

/**
 * A photo-scanned surface: colour, surface bumps (normal map) and roughness, tiled `repeat` times,
 * optionally tinted (the plaster takes each building's colour). Ambient occlusion comes from the
 * N8AO pass; the scans' own AO channel blacked out floors in shadow.
 */
function useSurface(name: Surface, repeat: [number, number], tint = "#ffffff", glow?: string) {
  const [diff, nor, arm] = useTexture([`/street/tex/${name}/diff.jpg`, `/street/tex/${name}/nor.jpg`, `/street/tex/${name}/arm.jpg`]);
  const [rx, ry] = repeat;
  return useMemo(() => {
    const tile = (t: THREE.Texture, colour: boolean) => {
      const c = t.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(rx, ry);
      c.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      c.anisotropy = 8;
      c.needsUpdate = true;
      return c;
    };
    const m = new THREE.MeshStandardMaterial({ map: tile(diff, true), normalMap: tile(nor, false), roughnessMap: tile(arm, false), color: tint });
    if (glow) {
      m.emissive.set(glow);
      m.emissiveIntensity = 0.22;
    }
    return m;
  }, [diff, nor, arm, rx, ry, tint, glow]);
}

/** Painted wood: the shop fronts' colour, a satin finish. */
function usePaint(colour: string) {
  return useMemo(() => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.42 }), [colour]);
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, colour = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

/** Small seeded random numbers, so the weathering is the same on every visit (and render stays pure). */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Awning canvas: wide stripes of the shop colour and cream. */
function useStripes(colour: string, length: number) {
  return useMemo(() => {
    const tex = canvasTexture(256, 64, (g) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "#f4ecdc" : colour;
        g.fillRect(i * 32, 0, 32, 64);
      }
    });
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, length / 1.4), 1);
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide });
  }, [colour, length]);
}

/** Shared, built once: brass, glass, curtains, window interiors (dark and lamp-lit), grime, iron, light pools. */
const shared = (() => {
  if (typeof document === "undefined") return null;
  const random = seeded(5);
  // Rain streaks and the dirt that collects near the ground, as an alpha mask over a wall.
  const grime = canvasTexture(
    256,
    512,
    (g) => {
      g.fillStyle = "#000";
      g.fillRect(0, 0, 256, 512);
      const bottom = g.createLinearGradient(0, 300, 0, 512);
      bottom.addColorStop(0, "rgba(255,255,255,0)");
      bottom.addColorStop(1, "rgba(255,255,255,0.55)");
      g.fillStyle = bottom;
      g.fillRect(0, 300, 256, 212);
      for (let i = 0; i < 70; i++) {
        const x = random() * 256, y = random() * 380, len = 40 + random() * 160;
        const streak = g.createLinearGradient(0, y, 0, y + len);
        streak.addColorStop(0, `rgba(255,255,255,${0.08 + random() * 0.14})`);
        streak.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = streak;
        g.fillRect(x, y, 1 + random() * 3, len);
      }
    },
    false,
  );
  // Soft cream curtains with folds, drawn to either side of each window.
  const curtain = canvasTexture(128, 64, (g) => {
    for (let x = 0; x < 128; x++) {
      const v = 214 + Math.round(Math.sin(x * 0.42) * 18 + Math.sin(x * 0.11) * 8);
      g.fillStyle = `rgb(${v},${v - 6},${v - 18})`;
      g.fillRect(x, 0, 1, 64);
    }
  });
  // The warm pool a lamp throws on the pavement: a soft round falloff.
  const pool = canvasTexture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,0.45)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
  // Inside the flagship's windows: warm light, a rail of clothes in silhouette and a wooden floor.
  const flagship = canvasTexture(360, 210, (g) => {
    const wall = g.createLinearGradient(0, 0, 0, 210);
    wall.addColorStop(0, "#ffe6b8");
    wall.addColorStop(0.75, "#e9b57a");
    wall.addColorStop(1, "#8a5a36");
    g.fillStyle = wall;
    g.fillRect(0, 0, 360, 210);
    g.fillStyle = "#6b4a30";
    g.fillRect(0, 172, 360, 38);
    g.fillStyle = "#8c6a3f";
    g.fillRect(30, 40, 300, 4);
    const tones = ["#5c3b2e", "#2f3e52", "#9a5b3c", "#d9cbb3", "#2f4a3a", "#6b2a32", "#b08b5a"];
    for (let i = 0; i < 9; i++) {
      const x = 48 + i * 33;
      const long = i % 3 === 1;
      g.fillStyle = tones[i % tones.length];
      g.beginPath();
      g.moveTo(x - 9, 50);
      g.lineTo(x + 9, 50);
      g.lineTo(x + 13, 62);
      g.lineTo(x + 11, long ? 150 : 118);
      g.lineTo(x - 11, long ? 150 : 118);
      g.lineTo(x - 13, 62);
      g.closePath();
      g.fill();
    }
  });
  return {
    flagship: new THREE.MeshStandardMaterial({ color: "#2a2018", emissive: "#ffffff", emissiveMap: flagship, emissiveIntensity: 1, roughness: 0.9 }),
    brass: new THREE.MeshStandardMaterial({ color: "#c39a52", metalness: 0.9, roughness: 0.28 }),
    iron: new THREE.MeshStandardMaterial({ color: "#1d1f1e", metalness: 0.6, roughness: 0.45 }),
    shopGlass: new THREE.MeshStandardMaterial({ color: "#e3ecf0", metalness: 0.9, roughness: 0.03, transparent: true, opacity: 0.14, depthWrite: false }),
    windowGlass: new THREE.MeshStandardMaterial({ color: "#a9bccb", metalness: 0.95, roughness: 0.04, transparent: true, opacity: 0.42, depthWrite: false }),
    room: new THREE.MeshStandardMaterial({ color: "#2e2622", roughness: 0.9 }),
    curtain: new THREE.MeshStandardMaterial({ map: curtain, roughness: 0.95 }),
    // Someone is home: a lamp on inside, glowing through the curtains.
    litRoom: new THREE.MeshStandardMaterial({ color: "#3a2a1c", emissive: "#ffae5c", emissiveIntensity: 1.1, roughness: 0.9 }),
    litCurtain: new THREE.MeshStandardMaterial({ map: curtain, emissive: "#ffc98a", emissiveMap: curtain, emissiveIntensity: 0.75, roughness: 0.95 }),
    litGlass: new THREE.MeshStandardMaterial({ color: "#c9b79c", metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false }),
    pool: new THREE.MeshBasicMaterial({ map: pool, color: "#ffb766", transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    globe: new THREE.MeshStandardMaterial({ color: "#fff3da", emissive: "#ffc77a", emissiveIntensity: 4, roughness: 0.3 }),
    white: new THREE.MeshStandardMaterial({ color: "#f4efe6", roughness: 0.55 }),
    grime: new THREE.MeshStandardMaterial({ color: "#3a2f25", alphaMap: grime, transparent: true, depthWrite: false, roughness: 1 }),
    gutter: new THREE.MeshStandardMaterial({ color: "#2f2a25", transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.4 }),
  };
})();
const mat = () => shared!;

/** Turns a Poly Haven lamp on: its bulb burns and its glass glows. The materials are shared by every copy. */
function lightUp(scene: THREE.Object3D) {
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      if (m.name.endsWith("_bulb")) {
        m.emissive.set("#ffd28f");
        m.emissiveIntensity = 9;
      } else if (m.name.endsWith("_glass")) {
        m.emissive.set("#ffc27a");
        m.emissiveIntensity = 1.4;
      }
    }
  });
  return scene;
}

/** A soft warm pool of light on the ground, under a lamp. */
function Pool({ position, size = 3.2 }: { position: [number, number, number]; size?: number }) {
  return (
    <mesh position={position} rotation-x={-Math.PI / 2} material={mat().pool} userData={{ noShadow: true }} renderOrder={2}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

/** Dust and the odd moth drifting in the warm light along the street. */
function Dust({ endZ }: { endZ: number }) {
  const near = STREET.gateZ;
  const length = near - endZ;
  return <Sparkles count={140} scale={[STREET.frontX * 2 - 1, 4.5, length]} position={[0, 3, near - length / 2]} size={2.2} speed={0.22} opacity={0.55} noise={0.6} color="#ffd9a0" />;
}

/* ---------------------------------------------------------------- the street */

function Street({ endZ, shops, wet }: { endZ: number; shops: StreetShop[]; wet: boolean }) {
  const near = STREET.walkStartZ + 12;
  const far = endZ - 10;
  const length = near - far;
  const mid = (near + far) / 2;
  const pave = STREET.frontX + 1.4 - STREET.kerbX;
  const road = useSurface("cobblestone_floor_001", [STREET.kerbX, length / 2]);
  const pavement = useSurface("concrete_pavement", [pave / 2, length / 2]);
  const kerb = useSurface("large_sandstone_blocks", [0.15, length / 1.5], "#f1ebe0");

  // Strings of bulbs across the street, building to building, every few metres; bunting in between.
  const strings = useMemo(() => {
    const out: number[] = [];
    for (let z = STREET.gateZ - 2.5; z > endZ + 1; z -= 6) out.push(z);
    return out;
  }, [endZ]);
  const flags = useMemo(() => strings.map((z) => z - 3).filter((z) => z > endZ + 1), [strings, endZ]);

  // Plain buildings where there is no shop: before the first shop and after the last.
  const fillers = useMemo(() => {
    const out: { side: Side; z0: number; z1: number; look: number }[] = [];
    for (const side of [-1, 1] as Side[]) {
      const own = shops.filter((s) => s.side === side);
      const last = own.length ? Math.min(...own.map((s) => s.z1)) - STREET.alley : STREET.startZ;
      out.push({ side, z0: STREET.gateZ + 5, z1: STREET.startZ + 0.05, look: side > 0 ? 2 : 4 });
      if (last > endZ - 1) out.push({ side, z0: last, z1: endZ - 2, look: side > 0 ? 3 : 5 });
    }
    return out;
  }, [shops, endZ]);

  return (
    <group>
      {wet ? (
        // After the rain: the cobbles keep their texture but mirror the lamps, bulbs and lit windows, softly blurred.
        <mesh rotation-x={-Math.PI / 2} position={[0, 0, mid]}>
          <planeGeometry args={[STREET.kerbX * 2, length]} />
          <MeshReflectorMaterial
            map={road.map}
            normalMap={road.normalMap}
            normalScale={[0.6, 0.6]}
            roughnessMap={road.roughnessMap}
            color="#9a9792"
            roughness={0.5}
            metalness={0.1}
            resolution={256}
            blur={[260, 90]}
            mixBlur={1.2}
            mixStrength={2.2}
            mixContrast={1.1}
            depthScale={0.4}
            minDepthThreshold={0.5}
            maxDepthThreshold={1.4}
            mirror={0}
          />
        </mesh>
      ) : (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0, mid]} material={road}>
          <planeGeometry args={[STREET.kerbX * 2, length]} />
        </mesh>
      )}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (STREET.kerbX + pave / 2), 0.07, mid]} material={pavement}>
            <boxGeometry args={[pave, 0.14, length]} />
          </mesh>
          <mesh position={[side * (STREET.kerbX + 0.1), 0.08, mid]} material={kerb}>
            <boxGeometry args={[0.22, 0.16, length]} />
          </mesh>
          {/* The damp, darker gutter along the kerb. */}
          <mesh rotation-x={-Math.PI / 2} position={[side * (STREET.kerbX - 0.2), 0.004, mid]} material={mat().gutter} userData={{ noShadow: true }}>
            <planeGeometry args={[0.4, length]} />
          </mesh>
          {/* Shade at the back of the narrow alleys between buildings. */}
          <mesh position={[side * (STREET.frontX + DEPTH), 6, mid]}>
            <boxGeometry args={[0.3, 12, length]} />
            <meshStandardMaterial color="#5e554c" roughness={1} />
          </mesh>
        </group>
      ))}
      {fillers.map((f, i) => (
        <Building key={i} {...f} />
      ))}
      <Bulbs strings={strings} />
      <Bunting strings={flags} />
    </group>
  );
}

/** Festoon bulbs hanging in a gentle curve across the street, from one building to the other. */
function Bulbs({ strings }: { strings: number[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const wire = useMemo(() => {
    const curve = (t: number, z: number) => new THREE.Vector3(THREE.MathUtils.lerp(-STREET.frontX, STREET.frontX, t), 5.4 - Math.sin(t * Math.PI) * 0.8, z);
    const pts: THREE.Vector3[] = [];
    for (const z of strings) for (let k = 0; k < 24; k++) pts.push(curve(k / 24, z), curve((k + 1) / 24, z));
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [strings]);
  const per = 19;
  const count = strings.length * per;
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const m = new THREE.Matrix4();
    let i = 0;
    for (const z of strings) {
      for (let k = 0; k < per; k++) {
        const t = (k + 0.5) / per;
        m.makeTranslation(THREE.MathUtils.lerp(-STREET.frontX, STREET.frontX, t), 5.32 - Math.sin(t * Math.PI) * 0.8, z);
        mesh.current.setMatrixAt(i++, m);
      }
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [strings]);
  if (!count) return null;
  return (
    <>
      <lineSegments geometry={wire}>
        <lineBasicMaterial color="#2a2622" />
      </lineSegments>
      <instancedMesh ref={mesh} args={[undefined, undefined, count]} userData={{ noShadow: true }}>
        <sphereGeometry args={[0.05, 10, 8]} />
        <meshBasicMaterial color={BULB} toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/** Pennant colours: the shop paints, cream and gold. */
const PENNANTS = ["#9a5b3c", "#f4ecdc", "#2f4a3a", "#d8b46a", "#6b2a32", "#f4ecdc", "#2f3e52", "#d8b46a"];

/** Where the bunting string is, `t` of the way across the street. */
const buntingAt = (t: number, z: number) => new THREE.Vector3(THREE.MathUtils.lerp(-STREET.frontX, STREET.frontX, t), 5.8 - Math.sin(t * Math.PI) * 0.7, z);

/** Bunting: strings of cloth pennants across the street, stirring in the breeze. */
function Bunting({ strings }: { strings: number[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const per = 22;
  const count = strings.length * per;
  const wire = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (const z of strings) for (let k = 0; k < 24; k++) pts.push(buntingAt(k / 24, z), buntingAt((k + 1) / 24, z));
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [strings]);
  const pennant = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.14, 0, 0, 0.14, 0, 0, 0, -0.32, 0], 3));
    g.computeVertexNormals();
    return g;
  }, []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), []);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const colour = new THREE.Color();
    for (let i = 0; i < count; i++) m.setColorAt(i, colour.set(PENNANTS[i % PENNANTS.length]));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [count]);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const t = clock.elapsedTime;
    let i = 0;
    for (const z of strings) {
      for (let k = 0; k < per; k++) {
        const u = (k + 0.5) / per;
        o.position.copy(buntingAt(u, z));
        o.rotation.set(Math.sin(t * 1.7 + k * 0.6 + z) * 0.28, 0, 0);
        o.updateMatrix();
        m.setMatrixAt(i++, o.matrix);
      }
    }
    m.instanceMatrix.needsUpdate = true;
  });
  if (!count) return null;
  return (
    <>
      <lineSegments geometry={wire}>
        <lineBasicMaterial color="#2a2622" />
      </lineSegments>
      {/* Not culled: the pennants move every frame, so the bounds three.js caches would go stale. */}
      <instancedMesh ref={mesh} args={[pennant, material, count]} frustumCulled={false} userData={{ noShadow: true }} />
    </>
  );
}

/* ---------------------------------------------------------------- buildings */

/**
 * A building above its ground floor, built facing +z: a solid block (so its sides read from any
 * angle) in plaster, plaster-and-brick or brick; stone quoins at the corners and stone bands
 * between floors; framed windows with curtains and shutters, flower boxes or a long iron balcony;
 * a drainpipe, weathering, and a tiled roof with chimneys.
 */
function Facade({ length, look, from, clear = 0 }: { length: number; look: number; from: number; clear?: number }) {
  const c = character(look);
  const top = topOf(from, c.floors);
  const height = top - from;
  const stucco = useSurface("white_stucco", [length / 3, height / 3], c.wall);
  const plasterBrick = useSurface("rough_plaster_brick", [length / 3, height / 3], c.wall);
  const brick = useSurface("brick_wall_001", [length / 2.4, height / 2.4]);
  const stone = useSurface("large_sandstone_blocks", [length / 2, 0.15], "#e8dccb");
  const quoin = useSurface("large_sandstone_blocks", [0.3, 0.2], "#eadfce");
  const wall = c.finish === "brick" ? brick : c.finish === "plaster-brick" ? plasterBrick : stucco;
  const count = Math.max(1, Math.floor((length - 0.6) / 1.75));
  const xs = Array.from({ length: count }, (_, i) => -length / 2 + 0.3 + ((length - 0.6) / count) * (i + 0.5));
  const quoins = useMemo(() => {
    const out: { y: number; wide: boolean }[] = [];
    for (let y = from + 0.2, i = 0; y < top - 0.2; y += 0.36, i++) out.push({ y, wide: i % 2 === 0 });
    return out;
  }, [from, top]);
  return (
    <group>
      <mesh position={[0, from + height / 2, -DEPTH / 2]} material={wall}>
        <boxGeometry args={[length, height, DEPTH]} />
      </mesh>
      {/* Weathering: dirt near the bottom and rain streaks, laid over the wall. */}
      <mesh position={[0, from + height / 2, 0.003]} material={mat().grime} userData={{ noShadow: true }}>
        <planeGeometry args={[length, height]} />
      </mesh>
      {/* Stone bands between the floors. */}
      {Array.from({ length: c.floors }, (_, f) => (
        <mesh key={f} position={[0, from + f * FLOOR_H + 0.05, 0.04]} material={stone}>
          <boxGeometry args={[length, 0.16, 0.1]} />
        </mesh>
      ))}
      {/* Quoins: stone blocks up both corners, alternately long and short. */}
      {[-1, 1].map((e) =>
        quoins.map((q) => (
          <mesh key={`${e}${q.y}`} position={[e * (length / 2 - (q.wide ? 0.25 : 0.17)), q.y, 0.025]} material={quoin}>
            <boxGeometry args={[q.wide ? 0.5 : 0.34, 0.32, 0.06]} />
          </mesh>
        )),
      )}
      {/* Windows, floor by floor. */}
      {Array.from({ length: c.floors }, (_, f) => {
        const base = from + f * FLOOR_H;
        const french = c.balcony && f === 0;
        return xs
          .filter((x) => f > 0 || Math.abs(x) > clear / 2)
          .map((x, i) => (
            <Window
              key={`${f}-${x}`}
              position={[x, base + (french ? 1.12 : 1.22), 0]}
              tall={french}
              trim={c.trim}
              shutters={!french}
              flowers={!c.balcony && f === 0}
              lit={litWindow(look, f, i)}
            />
          ));
      })}
      {c.balcony && <Balcony length={length - 0.7} y={from + 0.12} />}
      {/* Drainpipe down one corner, from the gutter to the pavement. */}
      <mesh position={[length / 2 - 0.62, top / 2, 0.09]} material={mat().iron}>
        <cylinderGeometry args={[0.045, 0.045, top, 10]} />
      </mesh>
      <mesh position={[length / 2 - 0.62, top - 0.15, 0.12]} material={mat().iron}>
        <boxGeometry args={[0.2, 0.22, 0.18]} />
      </mesh>
      {/* Cornice and gutter at the roofline. */}
      <mesh position={[0, top - 0.1, 0.12]} material={mat().white}>
        <boxGeometry args={[length + 0.12, 0.26, 0.4]} />
      </mesh>
      <mesh position={[0, top + 0.05, 0.3]} material={mat().iron}>
        <boxGeometry args={[length + 0.12, 0.1, 0.14]} />
      </mesh>
      <Roof length={length} top={top} kind={c.roof} chimneys={length > 3.5 ? 2 : 1} />
    </group>
  );
}

/** A pitched roof running along the street, tiles or slate, with brick chimneys. */
function Roof({ length, top, kind, chimneys }: { length: number; top: number; kind: "clay_roof_tiles" | "grey_roof_tiles"; chimneys: number }) {
  const rise = 1.9;
  const run = DEPTH - 0.2 + 0.4;
  const slope = Math.hypot(rise, run);
  const tiles = useSurface(kind, [length / 1.6, slope / 1.6]);
  const brick = useSurface("brick_wall_001", [0.4, 0.8]);
  const angle = Math.atan2(rise, run);
  // The roof's triangular ends, closing the gap above the neighbours.
  const gable = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0.4, 0);
    s.lineTo(-(DEPTH - 0.2), 0);
    s.lineTo(-(DEPTH - 0.2), rise);
    s.lineTo(0.4, 0);
    return new THREE.ShapeGeometry(s);
  }, []);
  return (
    <group position={[0, top, 0]}>
      <mesh position={[0, rise / 2, 0.4 - run / 2]} rotation-x={-(Math.PI / 2 - angle)} material={tiles}>
        <planeGeometry args={[length + 0.25, slope]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} geometry={gable} position={[e * (length / 2 + 0.12), 0, 0]} rotation-y={-Math.PI / 2} material={brick} />
      ))}
      {Array.from({ length: chimneys }, (_, i) => {
        const x = chimneys === 1 ? length / 4 : (i ? 1 : -1) * (length / 3);
        return (
          <group key={i} position={[x, rise * 0.65, -run * 0.55]}>
            <mesh position={[0, 0.55, 0]} material={brick}>
              <boxGeometry args={[0.55, 1.5, 0.55]} />
            </mesh>
            <mesh position={[0, 1.33, 0]} material={mat().white}>
              <boxGeometry args={[0.66, 0.08, 0.66]} />
            </mesh>
            {[-0.12, 0.12].map((px) => (
              <mesh key={px} position={[px, 1.5, 0]}>
                <cylinderGeometry args={[0.08, 0.09, 0.3, 10]} />
                <meshStandardMaterial color="#9c5a3c" roughness={0.8} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/**
 * One window: a dim room behind half-drawn curtains, reflective glass, a white frame with a sill
 * and a small pediment, painted shutters and sometimes a box of shrubs. `tall` is a French window
 * opening onto a balcony.
 */
function Window(props: { position: [number, number, number]; tall: boolean; trim: string; shutters: boolean; flowers: boolean; lit?: boolean }) {
  const { position, tall, trim, shutters, flowers, lit } = props;
  const paint = usePaint(trim);
  const { scene: box } = useGLTF("/street/models/planter_box_01/planter_box_01.gltf");
  const { scene: shrubs } = useGLTF("/street/models/shrub_03/shrub_03.gltf");
  const w = 0.9;
  const h = tall ? 2.0 : 1.55;
  const m = mat();
  return (
    <group position={position}>
      <mesh position={[0, 0, 0.004]} material={lit ? m.litRoom : m.room} userData={{ noShadow: true }}>
        <planeGeometry args={[w, h]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} position={[e * (w / 2 - 0.14), 0.02, 0.008]} material={lit ? m.litCurtain : m.curtain} userData={{ noShadow: true }}>
          <planeGeometry args={[0.28, h - 0.06]} />
        </mesh>
      ))}
      <mesh position={[0, 0, 0.012]} material={lit ? m.litGlass : m.windowGlass} userData={{ noShadow: true }}>
        <planeGeometry args={[w, h]} />
      </mesh>
      {[
        [0, h / 2 + 0.04, w + 0.16, 0.08],
        [0, -h / 2 - 0.04, w + 0.16, 0.08],
        [-w / 2 - 0.04, 0, 0.08, h + 0.16],
        [w / 2 + 0.04, 0, 0.08, h + 0.16],
        [0, h * 0.18, w, 0.035],
        [0, 0, 0.035, h],
      ].map(([x, y, bw, bh], k) => (
        <mesh key={k} position={[x, y, 0.04]} material={m.white}>
          <boxGeometry args={[bw, bh, 0.07]} />
        </mesh>
      ))}
      {!tall && (
        <mesh position={[0, -h / 2 - 0.1, 0.1]} material={m.white}>
          <boxGeometry args={[w + 0.32, 0.07, 0.22]} />
        </mesh>
      )}
      <mesh position={[0, h / 2 + 0.17, 0.08]} material={m.white}>
        <boxGeometry args={[w + 0.34, 0.12, 0.18]} />
      </mesh>
      {shutters &&
        [-1, 1].map((e) => (
          <mesh key={e} position={[e * (w / 2 + 0.27), 0, 0.03]} material={paint}>
            <boxGeometry args={[0.44, h + 0.06, 0.04]} />
          </mesh>
        ))}
      {flowers && (
        <group position={[0, -h / 2 - 0.08, 0.22]}>
          <primitive object={box.clone()} scale={0.92} />
          <primitive object={shrubs.clone()} position={[-0.38, 0.33, 0]} scale={0.8} />
        </group>
      )}
    </group>
  );
}

/** A long first-floor balcony: a stone slab on brackets and a wrought-iron railing. */
function Balcony({ length, y }: { length: number; y: number }) {
  const bars = useRef<THREE.InstancedMesh>(null);
  const count = Math.max(2, Math.floor(length / 0.13));
  const slab = useSurface("large_sandstone_blocks", [length / 2, 0.2], "#e8dccb");
  useLayoutEffect(() => {
    if (!bars.current) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      m.makeTranslation(-length / 2 + (length / (count - 1)) * i, y + 0.55, 0.62);
      bars.current.setMatrixAt(i, m);
    }
    bars.current.instanceMatrix.needsUpdate = true;
  }, [count, length, y]);
  return (
    <group>
      <mesh position={[0, y, 0.35]} material={slab}>
        <boxGeometry args={[length + 0.1, 0.14, 0.7]} />
      </mesh>
      {[-1, -0.33, 0.33, 1].map((k) => (
        <mesh key={k} position={[k * (length / 2 - 0.1), y - 0.18, 0.2]} material={slab}>
          <boxGeometry args={[0.12, 0.24, 0.4]} />
        </mesh>
      ))}
      <instancedMesh ref={bars} args={[undefined, mat().iron, count]}>
        <cylinderGeometry args={[0.011, 0.011, 0.9, 6]} />
      </instancedMesh>
      {[y + 1.02, y + 0.12].map((ry) => (
        <mesh key={ry} position={[0, ry, 0.62]} material={mat().iron}>
          <boxGeometry args={[length, 0.035, 0.05]} />
        </mesh>
      ))}
    </group>
  );
}

/** A building without a shop: a stone base, a front door and windows, and the building above. */
function Building({ side, z0, z1, look }: { side: Side; z0: number; z1: number; look: number }) {
  const length = z0 - z1;
  const c = character(look);
  const ground = useSurface(c.finish === "brick" ? "brick_wall_001" : "white_stucco", [Math.max(0.3, length / 3), GROUND / 3], c.finish === "brick" ? "#ffffff" : c.wall);
  const base = useSurface("large_sandstone_blocks", [Math.max(0.3, length / 2), 0.3], "#e3d7c5");
  const door = usePaint(c.trim);
  if (length < 0.4) return null;
  const windows = length > 4 ? [-length / 4 - 0.3, length / 4 + 0.3] : [];
  return (
    <group position={[side * STREET.frontX, 0, (z0 + z1) / 2]} rotation-y={side > 0 ? -Math.PI / 2 : Math.PI / 2}>
      <mesh position={[0, GROUND / 2, -DEPTH / 2]} material={ground}>
        <boxGeometry args={[length, GROUND, DEPTH]} />
      </mesh>
      <mesh position={[0, 0.35, 0.03]} material={base}>
        <boxGeometry args={[length, 0.7, 0.08]} />
      </mesh>
      <mesh position={[0, GROUND / 2, 0.003]} material={mat().grime} userData={{ noShadow: true }}>
        <planeGeometry args={[length, GROUND]} />
      </mesh>
      {length > 2.2 && (
        <group>
          <mesh position={[0, 1.35, 0.02]} material={door}>
            <boxGeometry args={[1.1, 2.6, 0.06]} />
          </mesh>
          {[-0.25, 0.25].map((x) => (
            <mesh key={x} position={[x, 1.75, 0.06]} material={door}>
              <boxGeometry args={[0.38, 1.0, 0.03]} />
            </mesh>
          ))}
          <mesh position={[0.4, 1.3, 0.08]} material={mat().brass}>
            <sphereGeometry args={[0.045, 12, 8]} />
          </mesh>
          <mesh position={[0, 2.95, 0.08]} material={mat().white}>
            <boxGeometry args={[1.5, 0.16, 0.18]} />
          </mesh>
          <mesh position={[0, 0.07, 0.25]} material={base}>
            <boxGeometry args={[1.5, 0.14, 0.5]} />
          </mesh>
        </group>
      )}
      {windows.map((x) => (
        <Window key={x} position={[x, 2.05, 0]} tall={false} trim={c.trim} shutters flowers lit={litWindow(look, -1, x > 0 ? 1 : 0)} />
      ))}
      <Facade length={length} look={look} from={GROUND} />
    </group>
  );
}

/** The gateway at the start: sandstone pillars and a dark beam carrying the street's name in gold. */
function Gateway() {
  const stone = useSurface("large_sandstone_blocks", [0.6, 2.5], "#efe6d8");
  const beam = usePaint("#2b2520");
  return (
    <group position={[0, 0, STREET.gateZ]}>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 3.35, 0, 0]}>
          <mesh position={[0, 2.5, 0]} material={stone}>
            <boxGeometry args={[0.62, 5, 0.62]} />
          </mesh>
          <mesh position={[0, 0.3, 0]} material={stone}>
            <boxGeometry args={[0.85, 0.6, 0.85]} />
          </mesh>
          <mesh position={[0, 5.1, 0]} material={stone}>
            <boxGeometry args={[0.8, 0.2, 0.8]} />
          </mesh>
          <mesh position={[0, 5.42, 0]} material={mat().globe} userData={{ noShadow: true }}>
            <sphereGeometry args={[0.2, 20, 14]} />
          </mesh>
          <mesh position={[0, 5.24, 0]} material={mat().brass}>
            <cylinderGeometry args={[0.12, 0.16, 0.08, 16]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 4.45, 0]} material={beam}>
        <boxGeometry args={[7.3, 1.1, 0.42]} />
      </mesh>
      <mesh position={[0, 4.45, 0.215]} material={mat().brass}>
        <boxGeometry args={[6.9, 0.9, 0.01]} />
      </mesh>
      <mesh position={[0, 4.45, 0.222]} material={beam}>
        <boxGeometry args={[6.8, 0.8, 0.01]} />
      </mesh>
      <Text font={SERIF} fontSize={0.4} letterSpacing={0.12} position={[0, 4.48, 0.235]} anchorX="center" anchorY="middle">
        THREADLINE STREET
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} emissive="#7a5a20" emissiveIntensity={0.5} />
      </Text>
    </group>
  );
}

/**
 * The far end: the Threadline flagship closing the street. Two big lit windows either side of a
 * glazed double door, the brand in gold on the fascia, brass wall lamps, and a station clock above
 * that keeps the shopper's own time.
 */
function EndBuilding({ endZ, brand }: { endZ: number; brand: string }) {
  const width = STREET.frontX * 2 + 6.2;
  const look = 1;
  const c = character(look);
  const ground = useSurface("white_stucco", [width / 3, GROUND / 3], "#efe2cc");
  const base = useSurface("large_sandstone_blocks", [width / 2, 0.3], "#e3d7c5");
  const paint = usePaint(c.trim);
  const m = mat();
  return (
    <group position={[0, 0, endZ - 3]}>
      <mesh position={[0, GROUND / 2, -DEPTH / 2]} material={ground}>
        <boxGeometry args={[width, GROUND, DEPTH]} />
      </mesh>
      <mesh position={[0, 0.35, 0.03]} material={base}>
        <boxGeometry args={[width, 0.7, 0.08]} />
      </mesh>
      {/* Fascia with the brand in gold. */}
      <mesh position={[0, 3.4, 0.12]} material={paint}>
        <boxGeometry args={[width - 1.2, 0.8, 0.24]} />
      </mesh>
      <mesh position={[0, 3.4, 0.245]} material={m.brass}>
        <boxGeometry args={[width - 1.6, 0.6, 0.01]} />
      </mesh>
      <mesh position={[0, 3.4, 0.25]} material={paint}>
        <boxGeometry args={[width - 1.7, 0.52, 0.01]} />
      </mesh>
      <Text font={SERIF} fontSize={0.36} letterSpacing={0.24} position={[0, 3.42, 0.26]} anchorX="center" anchorY="middle">
        {brand.toUpperCase()}
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} emissive="#7a5a20" emissiveIntensity={0.6} />
      </Text>
      {/* Two lit display windows. */}
      {[-1, 1].map((e) => (
        <group key={e} position={[e * 4.1, 0, 0]}>
          <mesh position={[0, 1.75, 0.01]} material={m.flagship} userData={{ noShadow: true }}>
            <planeGeometry args={[3.6, 2.1]} />
          </mesh>
          <mesh position={[0, 1.75, 0.03]} material={m.litGlass} userData={{ noShadow: true }}>
            <planeGeometry args={[3.6, 2.1]} />
          </mesh>
          {[
            [0, 2.84, 3.8, 0.12],
            [0, 0.66, 3.8, 0.12],
            [-1.86, 1.75, 0.12, 2.3],
            [1.86, 1.75, 0.12, 2.3],
            [0, 1.75, 0.06, 2.1],
            [0, 2.35, 3.6, 0.05],
          ].map(([x, y, bw, bh], k) => (
            <mesh key={k} position={[x, y, 0.06]} material={paint}>
              <boxGeometry args={[bw, bh, 0.1]} />
            </mesh>
          ))}
          <Pool position={[0, 0.155, 1.4]} size={3.6} />
        </group>
      ))}
      {/* The glazed double door, lit from within. */}
      <mesh position={[0, 1.5, 0.01]}>
        <planeGeometry args={[1.9, 2.9]} />
        <meshStandardMaterial color="#3a2a1c" emissive="#ffc27a" emissiveIntensity={1} roughness={0.9} />
      </mesh>
      {[
        [0, 2.98, 2.2, 0.14],
        [-1.0, 1.5, 0.14, 3.0],
        [1.0, 1.5, 0.14, 3.0],
        [0, 1.4, 0.07, 2.8],
        [0, 2.35, 1.9, 0.06],
        [-0.48, 0.45, 0.86, 0.7],
        [0.48, 0.45, 0.86, 0.7],
      ].map(([x, y, bw, bh], k) => (
        <mesh key={k} position={[x, y, 0.05]} material={paint}>
          <boxGeometry args={[bw, bh, 0.1]} />
        </mesh>
      ))}
      {[-0.12, 0.12].map((x) => (
        <mesh key={x} position={[x, 1.3, 0.12]} material={m.brass}>
          <boxGeometry args={[0.03, 0.4, 0.04]} />
        </mesh>
      ))}
      <mesh position={[0, 0.07, 0.4]} material={base}>
        <boxGeometry args={[2.6, 0.14, 0.8]} />
      </mesh>
      {/* Brass wall lamps beside the door. */}
      {[-1.45, 1.45].map((x) => (
        <group key={x} position={[x, 2.45, 0.12]}>
          <mesh material={m.brass}>
            <boxGeometry args={[0.12, 0.3, 0.08]} />
          </mesh>
          <mesh position={[0, 0.22, 0.16]} material={m.globe} userData={{ noShadow: true }}>
            <sphereGeometry args={[0.11, 16, 12]} />
          </mesh>
        </group>
      ))}
      <Pool position={[0, 0.006, 1.2]} size={3.4} />
      <Facade length={width} look={look} from={GROUND} clear={2.6} />
      <StationClock position={[0, GROUND + 1.25, 0.1]} />
    </group>
  );
}

/** A round station clock in a gilded ring, showing the shopper's own time. */
function StationClock({ position }: { position: [number, number, number] }) {
  const hour = useRef<THREE.Group>(null);
  const minute = useRef<THREE.Group>(null);
  const second = useRef<THREE.Group>(null);
  useFrame(() => {
    const now = new Date();
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const min = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + min / 60;
    if (hour.current) hour.current.rotation.z = -(h / 12) * Math.PI * 2;
    if (minute.current) minute.current.rotation.z = -(min / 60) * Math.PI * 2;
    if (second.current) second.current.rotation.z = -(Math.floor(s) / 60) * Math.PI * 2;
  });
  const m = mat();
  const hand = (len: number, width: number, colour: string) => (
    <mesh position={[0, len / 2 - 0.06, 0]}>
      <boxGeometry args={[width, len, 0.012]} />
      <meshStandardMaterial color={colour} metalness={0.4} roughness={0.4} />
    </mesh>
  );
  return (
    <group position={position}>
      <mesh rotation-x={Math.PI / 2} position={[0, 0, 0.02]} material={m.brass}>
        <cylinderGeometry args={[0.8, 0.8, 0.12, 48]} />
      </mesh>
      <mesh position={[0, 0, 0.085]}>
        <circleGeometry args={[0.7, 48]} />
        <meshStandardMaterial color="#fbf4e4" emissive="#ffe2b0" emissiveIntensity={0.55} roughness={0.6} />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => (
        <group key={i} rotation-z={(-i / 12) * Math.PI * 2}>
          <mesh position={[0, 0.6, 0.09]}>
            <boxGeometry args={[i % 3 ? 0.025 : 0.05, i % 3 ? 0.09 : 0.14, 0.01]} />
            <meshStandardMaterial color="#2b2520" />
          </mesh>
        </group>
      ))}
      <group ref={hour} position={[0, 0, 0.1]}>
        {hand(0.42, 0.05, "#2b2520")}
      </group>
      <group ref={minute} position={[0, 0, 0.11]}>
        {hand(0.62, 0.035, "#2b2520")}
      </group>
      <group ref={second} position={[0, 0, 0.12]}>
        {hand(0.64, 0.012, "#9a3b2c")}
      </group>
      <mesh position={[0, 0, 0.13]} material={m.brass}>
        <circleGeometry args={[0.04, 16]} />
      </mesh>
    </group>
  );
}

/* ---------------------------------------------------------------- shops */

/**
 * One shop: a painted wooden shop front with the category's name in gold on the fascia and on a
 * hanging sign, a big lit window where its pieces hang from a brass rail, a glazed door, a striped
 * awning, and the building above. Built facing +z, then turned to face the street.
 */
function Shop({ shop, prices, onPick, lights }: { shop: StreetShop; prices: Record<string, string>; onPick: (item: StoreItem, rect: PickRect) => void; lights: boolean }) {
  const c = character(shop.look);
  const length = shop.z0 - shop.z1;
  const mid = (shop.z0 + shop.z1) / 2;
  const flip = shop.side > 0 ? 1 : -1;
  const local = (z: number) => (z - mid) * flip;
  const post = STREET.pillar;
  // Window from the near post to the door; the door sits at the far end.
  const wa = local(shop.z0 - post);
  const wb = local(shop.z1 + post + STREET.door);
  const wx = (wa + wb) / 2;
  const ww = Math.abs(wa - wb) - 0.12;
  const dx = local(shop.z1 + post + STREET.door / 2);
  const signX = local(shop.z0 - post / 2);
  const paint = usePaint(c.trim);
  const stripes = useStripes(c.trim, ww);
  const floor = useSurface("oak_wood_planks", [ww / 2, 0.6]);
  const marble = useSurface("marble_01", [length / 2, 0.1], "#e8e2d8");
  const inside = useSurface("plastered_wall_04", [ww / 2.5, 1], "#f7efe2", "#ffcf9a");
  const mullions = Math.max(1, Math.round(ww / 1.9));
  const { scene: lantern } = useGLTF("/street/models/street_lamp_02/street_lamp_02.gltf");
  useMemo(() => lightUp(lantern), [lantern]);
  const m = mat();
  return (
    <group position={[shop.side * STREET.frontX, 0, mid]} rotation-y={shop.side > 0 ? -Math.PI / 2 : Math.PI / 2}>
      {/* Posts at both ends and between the window and the door. */}
      {[-(length / 2 - post / 2), length / 2 - post / 2].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh position={[0, GROUND / 2, -0.05]} material={paint}>
            <boxGeometry args={[post, GROUND, 0.5]} />
          </mesh>
          <mesh position={[0, 2.95, 0.22]} material={paint}>
            <boxGeometry args={[post + 0.08, 0.16, 0.12]} />
          </mesh>
        </group>
      ))}
      <mesh position={[local(shop.z1 + post + STREET.door), 1.5, 0]} material={paint}>
        <boxGeometry args={[0.14, 3, 0.3]} />
      </mesh>
      {/* Marble step along the front, the stall riser under the window, the fascia with the name, the cornice. */}
      <mesh position={[0, 0.07, 0.06]} material={marble}>
        <boxGeometry args={[length - 2 * post, 0.14, 0.46]} />
      </mesh>
      <mesh position={[wx, 0.38, -0.02]} material={paint}>
        <boxGeometry args={[ww, 0.5, 0.3]} />
      </mesh>
      <mesh position={[wx, 0.66, 0.02]} material={paint}>
        <boxGeometry args={[ww, 0.06, 0.38]} />
      </mesh>
      <mesh position={[0, 3.35, 0]} material={paint}>
        <boxGeometry args={[length, 0.86, 0.36]} />
      </mesh>
      <mesh position={[0, 3.35, 0.185]} material={m.brass}>
        <boxGeometry args={[length - 2 * post - 0.2, 0.62, 0.01]} />
      </mesh>
      <mesh position={[0, 3.35, 0.19]} material={paint}>
        <boxGeometry args={[length - 2 * post - 0.3, 0.54, 0.01]} />
      </mesh>
      <Text font={SERIF} fontSize={0.3} letterSpacing={0.14} maxWidth={length - 2 * post - 0.6} position={[0, 3.37, 0.2]} anchorX="center" anchorY="middle" textAlign="center">
        {shop.title.toUpperCase()}
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} emissive="#6e5020" emissiveIntensity={0.35} />
      </Text>
      <mesh position={[0, GROUND - 0.12, 0.06]} material={paint}>
        <boxGeometry args={[length + 0.12, 0.24, 0.5]} />
      </mesh>

      {/* The window: glazing bars, the glass, and the lit display behind it. */}
      {Array.from({ length: mullions - 1 }, (_, i) => (
        <mesh key={i} position={[wx - ww / 2 + (ww / mullions) * (i + 1), 1.83, 0.03]} material={paint}>
          <boxGeometry args={[0.06, 2.3, 0.08]} />
        </mesh>
      ))}
      <mesh position={[wx, 2.86, 0.03]} material={paint}>
        <boxGeometry args={[ww, 0.06, 0.08]} />
      </mesh>
      <mesh position={[wx, 1.8, 0.01]} material={m.shopGlass} userData={{ noShadow: true }}>
        <planeGeometry args={[ww, 2.3]} />
      </mesh>
      <mesh position={[wx, 0.7, -0.6]} material={floor}>
        <boxGeometry args={[ww, 0.04, 1.2]} />
      </mesh>
      <mesh position={[wx, 1.85, -1.2]} material={inside}>
        <planeGeometry args={[ww, 2.4]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} position={[wx + e * (ww / 2), 1.85, -0.6]} rotation-y={-e * (Math.PI / 2)} material={inside}>
          <planeGeometry args={[1.2, 2.4]} />
        </mesh>
      ))}
      <mesh position={[wx, 3.05, -0.6]} rotation-x={Math.PI / 2} material={inside}>
        <planeGeometry args={[ww, 1.2]} />
      </mesh>
      {lights ? (
        <pointLight position={[wx, 2.9, -0.2]} intensity={8} distance={5} decay={1.8} color="#ffd9a8" />
      ) : (
        <mesh position={[wx, 1.85, -1.19]} userData={{ noShadow: true }}>
          <planeGeometry args={[ww, 2.4]} />
          <meshBasicMaterial color="#fff3df" transparent opacity={0.25} />
        </mesh>
      )}
      {/* Window light spilling across the pavement. */}
      <mesh position={[wx, 0.152, 0.95]} rotation-x={-Math.PI / 2} material={m.pool} userData={{ noShadow: true }} renderOrder={2} scale={[1, 0.5, 1]}>
        <planeGeometry args={[ww + 1, 3]} />
      </mesh>
      <mesh position={[wx, RAIL_Y, -0.5]} rotation-z={Math.PI / 2} material={m.brass}>
        <cylinderGeometry args={[0.018, 0.018, ww - 0.3, 12]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} position={[wx + e * (ww / 2 - 0.2), (RAIL_Y + 3.05) / 2, -0.5]} material={m.brass}>
          <cylinderGeometry args={[0.01, 0.01, 3.05 - RAIL_Y, 8]} />
        </mesh>
      ))}

      {/* The door: a dark lobby, a glazed panelled door with a brass handle, and a fanlight. */}
      <group position={[dx, 0, 0]}>
        <mesh position={[0, 1.45, -0.35]} material={m.room}>
          <boxGeometry args={[1.0, 2.9, 0.05]} />
        </mesh>
        <mesh position={[0, 1.3, -0.25]} material={paint}>
          <boxGeometry args={[0.96, 2.4, 0.06]} />
        </mesh>
        <mesh position={[0, 1.7, -0.215]} material={m.windowGlass} userData={{ noShadow: true }}>
          <planeGeometry args={[0.66, 1.2]} />
        </mesh>
        <mesh position={[0, 0.65, -0.215]} material={paint}>
          <boxGeometry args={[0.66, 0.6, 0.02]} />
        </mesh>
        <mesh position={[0.36, 1.25, -0.19]} material={m.brass}>
          <boxGeometry args={[0.03, 0.32, 0.04]} />
        </mesh>
        <mesh position={[0, 2.78, -0.22]} material={m.windowGlass} userData={{ noShadow: true }}>
          <planeGeometry args={[0.96, 0.38]} />
        </mesh>
      </group>

      {/* Striped awning over the window. */}
      <group position={[wx, 2.98, 0.2]} rotation-x={0.42}>
        <mesh position={[0, 0, 0.65]} rotation-x={-Math.PI / 2} material={stripes}>
          <planeGeometry args={[ww, 1.3]} />
        </mesh>
        <mesh position={[0, -0.1, 1.3]} material={stripes}>
          <boxGeometry args={[ww, 0.2, 0.015]} />
        </mesh>
      </group>
      {/* A hanging sign on an iron bracket, readable from down the street, and a lantern. */}
      <group position={[signX, 4.45, 0]}>
        <mesh position={[0, 0.32, 0.55]} material={m.iron}>
          <boxGeometry args={[0.04, 0.04, 1.1]} />
        </mesh>
        <group position={[0, 0, 0.62]} rotation-y={Math.PI / 2}>
          <mesh material={paint}>
            <boxGeometry args={[0.8, 0.52, 0.05]} />
          </mesh>
          {[0.03, -0.03].map((z) => (
            <Text key={z} font={SERIF} fontSize={0.075} maxWidth={0.66} textAlign="center" position={[0, 0, z]} rotation-y={z > 0 ? 0 : Math.PI} anchorX="center" anchorY="middle">
              {shop.title.toUpperCase()}
              <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
            </Text>
          ))}
        </group>
      </group>
      <primitive object={lantern.clone()} position={[local(shop.z1 + post / 2), 2.5, 0.2]} scale={0.8} />
      <Pool position={[local(shop.z1 + post / 2), 0.15, 0.9]} size={2.4} />

      <Facade length={length} look={shop.look} from={GROUND} />

      {shop.items.map(({ item, z }) => (
        <Garment key={item.slug} item={item} x={local(z)} price={prices[item.slug] ?? ""} onPick={onPick} />
      ))}
    </group>
  );
}

/** Pavement life: street lamps between the shops, bollards along the kerb, potted plants by the doors, café tables. */
function Props({ shops, endZ }: { shops: StreetShop[]; endZ: number }) {
  const { scene: plant } = useGLTF("/street/models/potted_plant_02/potted_plant_02.gltf");
  const { scene: cafe } = useGLTF("/street/models/outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf");
  const { scene: lamp } = useGLTF("/street/models/street_lamp_01/street_lamp_01.gltf");
  useMemo(() => lightUp(lamp), [lamp]);
  const bollards = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);

  const layout = useMemo(() => {
    const lamps: [number, number, number][] = [];
    const plants: { position: [number, number, number]; rotation: number }[] = [];
    for (const [i, s] of shops.entries()) {
      // Lamps stand between shops, so they never block a window.
      lamps.push([s.side * (STREET.kerbX + 0.4), 0.14, s.z1 - STREET.alley / 2]);
      plants.push({ position: [s.side * (STREET.frontX - 0.5), 0.14, s.z0 - 0.3], rotation: i });
    }
    lamps.push([STREET.kerbX + 0.4, 0.14, STREET.gateZ - 1.2], [-(STREET.kerbX + 0.4), 0.14, STREET.gateZ - 1.2]);
    const near = lamps.map((p) => p[2]);
    const posts: [number, number, number][] = [];
    for (const side of [-1, 1])
      for (let z = STREET.gateZ - 2.4; z > endZ + 2; z -= 2.6) if (!near.some((n) => Math.abs(n - z) < 1.1)) posts.push([side * (STREET.kerbX + 0.3), 0.14, z]);
    return { lamps, plants, posts };
  }, [shops, endZ]);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    layout.posts.forEach(([x, y, z], i) => {
      bollards.current?.setMatrixAt(i, m.makeTranslation(x, y + 0.42, z));
      caps.current?.setMatrixAt(i, m.makeTranslation(x, y + 0.88, z));
    });
    if (bollards.current) bollards.current.instanceMatrix.needsUpdate = true;
    if (caps.current) caps.current.instanceMatrix.needsUpdate = true;
  }, [layout]);

  return (
    <>
      {layout.lamps.map((p, i) => (
        <group key={`l${i}`}>
          <primitive object={lamp.clone()} position={p} />
          <Pool position={[p[0], 0.155, p[2]]} />
        </group>
      ))}
      {layout.plants.map((p, i) => (
        <primitive key={`p${i}`} object={plant.clone()} position={p.position} rotation-y={p.rotation} />
      ))}
      <primitive object={cafe.clone()} position={[-(STREET.frontX - 1.0), 0.14, STREET.startZ + 1.2]} rotation-y={0.3} />
      <primitive object={cafe.clone()} position={[STREET.frontX - 1.0, 0.14, Math.max(endZ + 2, -8)]} rotation-y={-0.4} />
      {layout.posts.length > 0 && (
        <>
          <instancedMesh ref={bollards} args={[undefined, mat().iron, layout.posts.length]}>
            <cylinderGeometry args={[0.07, 0.085, 0.84, 12]} />
          </instancedMesh>
          <instancedMesh ref={caps} args={[undefined, mat().iron, layout.posts.length]}>
            <sphereGeometry args={[0.085, 12, 8]} />
          </instancedMesh>
        </>
      )}
    </>
  );
}

for (const m of ["street_lamp_01", "street_lamp_02", "planter_box_01", "shrub_03", "potted_plant_02", "outdoor_table_chair_set_01"]) {
  useGLTF.preload(`/street/models/${m}/${m}.gltf`);
}

/* ---------------------------------------------------------------- hanging pieces */

function Garment({ item, x, price, onPick }: { item: StoreItem; x: number; price: string; onPick: (item: StoreItem, rect: PickRect) => void }) {
  const url = item.cutoutThumbUrl ?? item.photoThumbUrl;
  return url ? <GarmentWithImage item={item} x={x} url={url} cutout={!!item.cutoutThumbUrl} price={price} onPick={onPick} /> : null;
}

function GarmentWithImage(props: { item: StoreItem; x: number; url: string; cutout: boolean; price: string; onPick: (item: StoreItem, rect: PickRect) => void }) {
  const { item, cutout } = props;
  const tex = useTexture(props.url, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
  });
  const swing = useRef<THREE.Group>(null);
  const body = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const { camera, size } = useThree();
  // Each piece sways on its own rhythm, fixed per product.
  const phase = useMemo(() => ([...item.slug].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 628) / 100, [item.slug]);

  const img = tex.image as { width: number; height: number };
  const aspect = img.height / img.width;
  const w = cutout ? 0.84 : 0.72;
  const h = Math.min(1.5, w * aspect);

  useFrame((state, dt) => {
    if (!swing.current) return;
    const t = state.clock.elapsedTime;
    swing.current.rotation.z = Math.sin(t * 0.9 + phase) * (hover ? 0.06 : 0.018);
    const s = THREE.MathUtils.damp(swing.current.scale.x, hover ? 1.06 : 1, 8, dt);
    swing.current.scale.setScalar(s);
  });

  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!body.current) return;
    // Where the piece is on screen, so the page can lift it out from exactly there.
    const box = new THREE.Box3().setFromObject(body.current);
    const pts = [
      [box.min.x, box.min.y, box.min.z],
      [box.max.x, box.max.y, box.max.z],
      [box.min.x, box.max.y, box.max.z],
      [box.max.x, box.min.y, box.min.z],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z).project(camera));
    const xs = pts.map((p) => ((p.x + 1) / 2) * size.width);
    const ys = pts.map((p) => ((1 - p.y) / 2) * size.height);
    const rect = e.nativeEvent.target instanceof HTMLElement ? e.nativeEvent.target.getBoundingClientRect() : { left: 0, top: 0 };
    props.onPick(item, {
      left: rect.left + Math.min(...xs),
      top: rect.top + Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    });
  };

  return (
    <group position={[props.x, RAIL_Y, -0.5]}>
      <group ref={swing}>
        {/* Hanger: a brass hook over the rail and a wooden bar. */}
        <mesh position={[0, 0.03, 0]} rotation-x={Math.PI / 2} material={mat().brass} userData={{ noShadow: true }}>
          <torusGeometry args={[0.035, 0.006, 6, 16, Math.PI * 1.3]} />
        </mesh>
        <mesh position={[0, -0.07, 0.01]} userData={{ noShadow: true }}>
          <boxGeometry args={[w * 0.78, 0.026, 0.026]} />
          <meshStandardMaterial color="#9c6b42" roughness={0.5} />
        </mesh>
        {!cutout && (
          <mesh position={[0, -0.09 - h / 2, -0.004]} userData={{ noShadow: true }}>
            <boxGeometry args={[w + 0.05, h + 0.05, 0.01]} />
            <meshStandardMaterial color="#ffffff" roughness={0.6} />
          </mesh>
        )}
        <mesh
          ref={body}
          position={[0, -0.09 - h / 2, 0.004]}
          userData={{ noShadow: true }}
          onClick={pick}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHover(true);
            document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => {
            setHover(false);
            document.body.style.cursor = "";
          }}
        >
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial map={tex} transparent={cutout} alphaTest={cutout ? 0.35 : 0} roughness={0.85} side={THREE.DoubleSide} />
        </mesh>
        {/* A small card price tag under the piece. */}
        {props.price && (
          <group position={[0, -0.2 - h, 0.02]}>
            <mesh userData={{ noShadow: true }}>
              <planeGeometry args={[0.34, 0.12]} />
              <meshStandardMaterial color="#fbf7ef" roughness={0.8} />
            </mesh>
            <Text font={SANS} fontSize={0.06} position={[0, 0, 0.002]} anchorX="center" anchorY="middle">
              {props.price}
              <meshStandardMaterial color="#2b2520" />
            </Text>
          </group>
        )}
      </group>
    </group>
  );
}
