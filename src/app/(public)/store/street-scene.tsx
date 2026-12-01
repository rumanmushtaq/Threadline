"use client";

import { Environment, Text, useGLTF, useTexture } from "@react-three/drei";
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
const EYE = 1.65;
/** Height of the brass rail in each shop window. */
const RAIL_Y = 2.55;
/** Ground-floor height: shop fronts stop here and the upper floors begin. */
const GROUND = 3.95;
const ROOF = 8.6;
/** postprocessing's ToneMappingMode.ACES_FILMIC (the composer turns the renderer's own tone mapping off). */
const ACES_FILMIC = 6;

/**
 * Painted shop fronts: deep, classic boutique colours for the woodwork and the sign, with soft
 * plaster above. Every third building is bare brick instead.
 */
const FACADES = [
  { wall: "#f1e4cf", trim: "#2f4a3a" }, // cream and racing green
  { wall: "#efd8cc", trim: "#2f3e52" }, // blush and navy
  { wall: "#e9e3d2", trim: "#6b2a32" }, // stone and burgundy
  { wall: "#f3e7c3", trim: "#1f1d1b" }, // butter and black
  { wall: "#dfe5dc", trim: "#545b34" }, // sage and olive
  { wall: "#f0dccd", trim: "#8e4a31" }, // apricot and terracotta
];

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Threadline Street in 3D: real photo-scanned materials (Poly Haven, CC0), a real sky lighting the
 * scene, soft sun shadows and ambient occlusion. `walk` is how far the shopper has walked (metres)
 * and `steer` where they point, -1 (left) to 1 (right): the camera follows both smoothly.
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
      camera={{ fov: 58, near: 0.1, far: 120, position: [0, EYE, STREET.walkStartZ] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <fog attach="fog" args={["#dfe3e2", 30, 80]} />
      <CameraRig walk={props.walk} steer={props.steer} shops={props.shops} endZ={props.endZ} onView={props.onView} />
      <Suspense fallback={null}>
        <Environment files="/street/sky.hdr" background environmentIntensity={0.85} />
        <Sun shadows={rich} />
        <Street endZ={props.endZ} shops={props.shops} />
        <Gateway />
        <EndBuilding endZ={props.endZ} brand={props.brand} />
        {props.shops.map((shop) => (
          <Shop key={shop.key} shop={shop} prices={props.prices} onPick={props.onPick} lights={rich} />
        ))}
        <Props shops={props.shops} endZ={props.endZ} />
        {rich && <ShadowFlags />}
      </Suspense>
      {rich && (
        <EffectComposer multisampling={0}>
          <N8AO aoRadius={0.9} intensity={2.2} distanceFalloff={1.2} halfRes />
          <Bloom luminanceThreshold={0.95} intensity={0.35} mipmapBlur />
          <ToneMapping mode={ACES_FILMIC} />
          <SMAA />
          <Vignette offset={0.35} darkness={0.4} />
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
    const dir = new THREE.Vector3(0, -0.05, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -s * 1.0);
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

/** Late-afternoon sun. Its shadow box travels with the shopper, so shadows stay sharp everywhere. */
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
    const z = camera.position.z - 6;
    l.position.set(9, 15, z + 7);
    l.target.position.set(0, 0, z);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      intensity={2.4}
      color="#fff0da"
      castShadow={shadows}
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.03}
      shadow-camera-left={-14}
      shadow-camera-right={14}
      shadow-camera-top={14}
      shadow-camera-bottom={-14}
      shadow-camera-near={1}
      shadow-camera-far={45}
    />
  );
}

/** Everything solid casts and catches shadows, except glass and the hanging pieces (marked noShadow). */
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

type Surface = "white_stucco" | "plastered_wall_04" | "brick_wall_001" | "cobblestone_floor_001" | "concrete_pavement" | "oak_wood_planks" | "marble_01";

/**
 * A photo-scanned surface: colour, surface bumps (normal map) and roughness (ambient occlusion
 * comes from the N8AO pass; the scans' own AO channel blacked out floors in shadow),
 * tiled `repeat` times, optionally tinted (the plaster takes each building's colour).
 */
function useSurface(name: Surface, repeat: [number, number], tint = "#ffffff") {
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
    const armTiled = tile(arm, false);
    return new THREE.MeshStandardMaterial({ map: tile(diff, true), normalMap: tile(nor, false), roughnessMap: armTiled, color: tint });
  }, [diff, nor, arm, rx, ry, tint]);
}

/** Painted wood: the shop fronts' colour, a satin finish. */
function usePaint(colour: string) {
  return useMemo(() => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.42 }), [colour]);
}

/** Awning canvas: wide stripes of the shop colour and cream, drawn once. */
function useStripes(colour: string, length: number) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? "#f4ecdc" : colour;
      g.fillRect(i * 32, 0, 32, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, length / 1.4), 1);
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide });
  }, [colour, length]);
}

const brass = new THREE.MeshStandardMaterial({ color: "#c39a52", metalness: 0.9, roughness: 0.28 });
const glass = new THREE.MeshStandardMaterial({ color: "#dfe9ee", metalness: 0.9, roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false });
const windowGlass = new THREE.MeshStandardMaterial({ color: "#3b4b56", metalness: 0.85, roughness: 0.08 });
const white = new THREE.MeshStandardMaterial({ color: "#f6f2ea", roughness: 0.55 });

/* ---------------------------------------------------------------- the street */

function Street({ endZ, shops }: { endZ: number; shops: StreetShop[] }) {
  const near = STREET.walkStartZ + 10;
  const far = endZ - 8;
  const length = near - far;
  const mid = (near + far) / 2;
  const pave = STREET.frontX + 1.4 - STREET.kerbX;
  const road = useSurface("cobblestone_floor_001", [STREET.kerbX, length / 2]);
  const pavement = useSurface("concrete_pavement", [pave / 2, length / 2]);
  const kerb = useSurface("marble_01", [0.1, length / 2], "#d9d2c6");

  // Strings of bulbs across the street, building to building, every few metres.
  const strings = useMemo(() => {
    const out: number[] = [];
    for (let z = STREET.gateZ - 2.5; z > endZ + 1; z -= 6) out.push(z);
    return out;
  }, [endZ]);

  // Plain buildings where there is no shop: before the first shop and after the last.
  const fillers = useMemo(() => {
    const out: { side: Side; z0: number; z1: number; look: number }[] = [];
    for (const side of [-1, 1] as Side[]) {
      const own = shops.filter((s) => s.side === side);
      const last = own.length ? Math.min(...own.map((s) => s.z1)) - STREET.alley : STREET.startZ;
      out.push({ side, z0: STREET.gateZ + 4, z1: STREET.startZ + 0.05, look: side > 0 ? 2 : 4 });
      if (last > endZ - 1) out.push({ side, z0: last, z1: endZ - 2, look: side > 0 ? 0 : 3 });
    }
    return out;
  }, [shops, endZ]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, mid]} material={road}>
        <planeGeometry args={[STREET.kerbX * 2, length]} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (STREET.kerbX + pave / 2), 0.07, mid]} material={pavement}>
            <boxGeometry args={[pave, 0.14, length]} />
          </mesh>
          <mesh position={[side * (STREET.kerbX + 0.08), 0.075, mid]} material={kerb}>
            <boxGeometry args={[0.18, 0.15, length]} />
          </mesh>
          {/* The backs of the buildings, seen through the gaps between shops. */}
          <mesh position={[side * (STREET.frontX + 1.6), ROOF / 2, mid]} material={white}>
            <boxGeometry args={[0.3, ROOF, length]} />
          </mesh>
        </group>
      ))}
      {fillers.map((f, i) => (
        <Building key={i} {...f} />
      ))}
      <Bulbs strings={strings} />
    </group>
  );
}

/** Festoon bulbs hanging in a gentle curve across the street, from one building to the other. */
function Bulbs({ strings }: { strings: number[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const wire = useMemo(() => {
    const curve = (t: number, z: number) => new THREE.Vector3(THREE.MathUtils.lerp(-STREET.frontX, STREET.frontX, t), 5.3 - Math.sin(t * Math.PI) * 0.8, z);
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
        m.makeTranslation(THREE.MathUtils.lerp(-STREET.frontX, STREET.frontX, t), 5.22 - Math.sin(t * Math.PI) * 0.8, z);
        mesh.current.setMatrixAt(i++, m);
      }
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [strings]);
  if (!count) return null;
  return (
    <>
      <lineSegments geometry={wire}>
        <lineBasicMaterial color="#3a3530" />
      </lineSegments>
      <instancedMesh ref={mesh} args={[undefined, undefined, count]} userData={{ noShadow: true }}>
        <sphereGeometry args={[0.05, 10, 8]} />
        <meshBasicMaterial color="#ffe9b8" toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/* ---------------------------------------------------------------- buildings */

/**
 * Upper floors over a shop or a plain building: plaster (or brick) with framed, shuttered windows,
 * flower boxes on the first floor and a cornice at the roofline. Built facing +z.
 */
function UpperFloors({ length, look, from }: { length: number; look: number; from: number }) {
  const colours = FACADES[look % FACADES.length];
  const brick = look % 3 === 2;
  const height = ROOF - from;
  const plaster = useSurface("white_stucco", [length / 3, height / 3], colours.wall);
  const bricks = useSurface("brick_wall_001", [length / 2.4, height / 2.4]);
  const shutters = usePaint(colours.trim);
  const count = Math.max(1, Math.floor(length / 1.75));
  const rows = [from + 1.35, from + 3.3].filter((y) => y + 0.9 < ROOF - 0.2);
  const { scene: flowerBox } = useGLTF("/street/models/planter_box_01/planter_box_01.gltf");
  return (
    <group>
      <mesh position={[0, from + height / 2, -0.2]} material={brick ? bricks : plaster}>
        <boxGeometry args={[length, height, 0.4]} />
      </mesh>
      {rows.map((y, r) =>
        Array.from({ length: count }, (_, i) => {
          const x = -length / 2 + (length / count) * (i + 0.5);
          return (
            <group key={`${r}-${i}`} position={[x, y, 0]}>
              <mesh position={[0, 0, 0.005]} material={windowGlass} userData={{ noShadow: true }}>
                <planeGeometry args={[0.86, 1.5]} />
              </mesh>
              {/* Frame, glazing bars, sill and a small pediment over the window. */}
              {[
                [0, 0.78, 1.02, 0.08],
                [0, -0.78, 1.02, 0.08],
                [-0.47, 0, 0.08, 1.64],
                [0.47, 0, 0.08, 1.64],
                [0, 0.2, 0.86, 0.04],
                [0, 0, 0.04, 1.5],
              ].map(([fx, fy, w, h], k) => (
                <mesh key={k} position={[fx, fy, 0.04]} material={white}>
                  <boxGeometry args={[w, h, 0.07]} />
                </mesh>
              ))}
              <mesh position={[0, -0.86, 0.09]} material={white}>
                <boxGeometry args={[1.18, 0.07, 0.2]} />
              </mesh>
              <mesh position={[0, 0.92, 0.07]} material={white}>
                <boxGeometry args={[1.2, 0.12, 0.16]} />
              </mesh>
              {[-1, 1].map((e) => (
                <mesh key={e} position={[e * 0.74, 0, 0.03]} material={shutters}>
                  <boxGeometry args={[0.42, 1.56, 0.04]} />
                </mesh>
              ))}
              {r === 0 && <primitive object={flowerBox.clone()} position={[0, -0.84, 0.2]} scale={0.95} />}
            </group>
          );
        }),
      )}
      <mesh position={[0, ROOF - 0.12, 0.08]} material={white}>
        <boxGeometry args={[length + 0.1, 0.3, 0.56]} />
      </mesh>
      <mesh position={[0, ROOF - 0.34, 0.03]} material={white}>
        <boxGeometry args={[length, 0.1, 0.46]} />
      </mesh>
    </group>
  );
}

/** A building without a shop: a plain ground floor with a door, and the upper floors. */
function Building({ side, z0, z1, look }: { side: Side; z0: number; z1: number; look: number }) {
  const length = z0 - z1;
  const colours = FACADES[look % FACADES.length];
  const ground = useSurface("white_stucco", [Math.max(0.3, length / 3), GROUND / 3], colours.wall);
  const door = usePaint(colours.trim);
  if (length < 0.4) return null;
  return (
    <group position={[side * STREET.frontX, 0, (z0 + z1) / 2]} rotation-y={side > 0 ? -Math.PI / 2 : Math.PI / 2}>
      <mesh position={[0, GROUND / 2, -0.2]} material={ground}>
        <boxGeometry args={[length, GROUND, 0.4]} />
      </mesh>
      {length > 2.2 && (
        <group>
          <mesh position={[0, 1.25, 0.02]} material={door}>
            <boxGeometry args={[1.1, 2.5, 0.06]} />
          </mesh>
          <mesh position={[0.38, 1.25, 0.07]} material={brass}>
            <sphereGeometry args={[0.04, 12, 8]} />
          </mesh>
          <mesh position={[0, 2.6, 0.05]} material={white}>
            <boxGeometry args={[1.4, 0.16, 0.14]} />
          </mesh>
        </group>
      )}
      <UpperFloors length={length} look={look} from={GROUND} />
    </group>
  );
}

/** The gateway at the start: marble pillars and a dark beam carrying the street's name in gold. */
function Gateway() {
  const marble = useSurface("marble_01", [0.6, 2.5], "#efe9df");
  const beam = usePaint("#2b2520");
  return (
    <group position={[0, 0, STREET.gateZ]}>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 3.35, 0, 0]}>
          <mesh position={[0, 2.5, 0]} material={marble}>
            <boxGeometry args={[0.62, 5, 0.62]} />
          </mesh>
          <mesh position={[0, 0.3, 0]} material={marble}>
            <boxGeometry args={[0.85, 0.6, 0.85]} />
          </mesh>
          <mesh position={[0, 5.1, 0]} material={marble}>
            <boxGeometry args={[0.8, 0.2, 0.8]} />
          </mesh>
          <mesh position={[0, 5.42, 0]} material={brass}>
            <sphereGeometry args={[0.2, 20, 14]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 4.45, 0]} material={beam}>
        <boxGeometry args={[7.3, 1.1, 0.42]} />
      </mesh>
      <mesh position={[0, 4.45, 0.215]} material={brass}>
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

/** The far end: a building closing the street, with the brand painted across it. */
function EndBuilding({ endZ, brand }: { endZ: number; brand: string }) {
  const width = STREET.frontX * 2 + 3.2;
  const plaster = useSurface("white_stucco", [width / 3, ROOF / 3], "#efe2cc");
  return (
    <group position={[0, 0, endZ - 3]}>
      <mesh position={[0, ROOF / 2, -0.2]} material={plaster}>
        <boxGeometry args={[width, ROOF, 0.4]} />
      </mesh>
      <UpperFloors length={width} look={0} from={GROUND + 1.2} />
      <Text font={SERIF} fontSize={0.75} letterSpacing={0.14} position={[0, 3.4, 0.02]} anchorX="center" anchorY="middle">
        {brand.toUpperCase()}
        <meshStandardMaterial color="#2b2520" />
      </Text>
      <Text font={SANS} fontSize={0.15} letterSpacing={0.42} position={[0, 2.6, 0.02]} anchorX="center" anchorY="middle">
        THANK YOU FOR WALKING THREADLINE STREET
        <meshStandardMaterial color="#7a5a3c" />
      </Text>
    </group>
  );
}

/* ---------------------------------------------------------------- shops */

/**
 * One shop: a painted wooden shop front with the category's name in gold on the fascia, a big
 * lit window where its pieces hang from a brass rail, a striped awning and the upper floors.
 * Built facing +z, then turned to face the street.
 */
function Shop({ shop, prices, onPick, lights }: { shop: StreetShop; prices: Record<string, string>; onPick: (item: StoreItem, rect: PickRect) => void; lights: boolean }) {
  const colours = FACADES[shop.look % FACADES.length];
  const length = shop.z0 - shop.z1;
  const mid = (shop.z0 + shop.z1) / 2;
  const post = 0.45;
  const inner = length - 2 * post;
  const paint = usePaint(colours.trim);
  const stripes = useStripes(colours.trim, inner);
  const floor = useSurface("oak_wood_planks", [inner / 2, 0.6]);
  const marble = useSurface("marble_01", [inner / 2, 0.1], "#e8e2d8");
  const inside = useSurface("plastered_wall_04", [inner / 2.5, 1], "#f7efe2");
  const mullions = Math.max(1, Math.round(inner / 1.9));
  const flip = shop.side > 0 ? 1 : -1;
  const { scene: lamp } = useGLTF("/street/models/street_lamp_02/street_lamp_02.gltf");
  return (
    <group position={[shop.side * STREET.frontX, 0, mid]} rotation-y={shop.side > 0 ? -Math.PI / 2 : Math.PI / 2}>
      {/* Shop front: posts with capitals, stall riser on a marble step, fascia with the name, cornice. */}
      {[-1, 1].map((e) => (
        <group key={e} position={[e * (length / 2 - post / 2), 0, 0]}>
          <mesh position={[0, GROUND / 2, -0.05]} material={paint}>
            <boxGeometry args={[post, GROUND, 0.5]} />
          </mesh>
          <mesh position={[0, 2.95, 0.22]} material={paint}>
            <boxGeometry args={[post + 0.08, 0.16, 0.12]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.07, 0.04]} material={marble}>
        <boxGeometry args={[inner, 0.14, 0.42]} />
      </mesh>
      <mesh position={[0, 0.38, -0.02]} material={paint}>
        <boxGeometry args={[inner, 0.5, 0.3]} />
      </mesh>
      <mesh position={[0, 0.66, 0.02]} material={paint}>
        <boxGeometry args={[inner, 0.06, 0.38]} />
      </mesh>
      <mesh position={[0, 3.35, 0]} material={paint}>
        <boxGeometry args={[length, 0.86, 0.36]} />
      </mesh>
      <mesh position={[0, 3.35, 0.185]} material={brass}>
        <boxGeometry args={[inner - 0.2, 0.62, 0.01]} />
      </mesh>
      <mesh position={[0, 3.35, 0.19]} material={paint}>
        <boxGeometry args={[inner - 0.3, 0.54, 0.01]} />
      </mesh>
      <Text font={SERIF} fontSize={0.3} letterSpacing={0.14} maxWidth={inner - 0.6} position={[0, 3.37, 0.2]} anchorX="center" anchorY="middle" textAlign="center">
        {shop.title.toUpperCase()}
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} emissive="#6e5020" emissiveIntensity={0.35} />
      </Text>
      <mesh position={[0, GROUND - 0.12, 0.06]} material={paint}>
        <boxGeometry args={[length + 0.12, 0.24, 0.5]} />
      </mesh>

      {/* The window: glazing bars, the glass, and the lit display behind it. */}
      {Array.from({ length: mullions - 1 }, (_, i) => (
        <mesh key={i} position={[-inner / 2 + (inner / mullions) * (i + 1), 1.83, 0.03]} material={paint}>
          <boxGeometry args={[0.06, 2.3, 0.08]} />
        </mesh>
      ))}
      <mesh position={[0, 2.86, 0.03]} material={paint}>
        <boxGeometry args={[inner, 0.06, 0.08]} />
      </mesh>
      <mesh position={[0, 1.8, 0.01]} material={glass} userData={{ noShadow: true }}>
        <planeGeometry args={[inner, 2.3]} />
      </mesh>
      <mesh position={[0, 0.7, -0.6]} material={floor}>
        <boxGeometry args={[inner, 0.04, 1.2]} />
      </mesh>
      <mesh position={[0, 1.85, -1.2]} material={inside}>
        <planeGeometry args={[inner, 2.4]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} position={[e * (inner / 2), 1.85, -0.6]} rotation-y={-e * (Math.PI / 2)} material={inside}>
          <planeGeometry args={[1.2, 2.4]} />
        </mesh>
      ))}
      <mesh position={[0, 3.05, -0.6]} rotation-x={Math.PI / 2} material={inside}>
        <planeGeometry args={[inner, 1.2]} />
      </mesh>
      {/* Warm shop light on the pieces (only where the device can afford real lights). */}
      {lights ? (
        <pointLight position={[0, 2.9, -0.2]} intensity={6} distance={5} decay={1.8} color="#ffd9a8" />
      ) : (
        <mesh position={[0, 1.85, -1.19]} userData={{ noShadow: true }}>
          <planeGeometry args={[inner, 2.4]} />
          <meshBasicMaterial color="#fff3df" transparent opacity={0.25} />
        </mesh>
      )}
      <mesh position={[0, RAIL_Y, -0.5]} rotation-z={Math.PI / 2} material={brass}>
        <cylinderGeometry args={[0.018, 0.018, inner - 0.3, 12]} />
      </mesh>
      {[-1, 1].map((e) => (
        <mesh key={e} position={[e * (inner / 2 - 0.2), (RAIL_Y + 3.05) / 2, -0.5]} material={brass}>
          <cylinderGeometry args={[0.01, 0.01, 3.05 - RAIL_Y, 8]} />
        </mesh>
      ))}

      {/* Striped awning. */}
      <group position={[0, 2.98, 0.2]} rotation-x={0.42}>
        <mesh position={[0, 0, 0.65]} rotation-x={-Math.PI / 2} material={stripes}>
          <planeGeometry args={[inner, 1.3]} />
        </mesh>
        <mesh position={[0, -0.1, 1.3]} material={stripes}>
          <boxGeometry args={[inner, 0.2, 0.015]} />
        </mesh>
      </group>
      {/* A wall lantern on the first post. */}
      <primitive object={lamp.clone()} position={[length / 2 - post / 2, 2.55, 0.2]} scale={0.8} />

      <UpperFloors length={length} look={shop.look} from={GROUND} />

      {shop.items.map(({ item, z }) => (
        <Garment key={item.slug} item={item} x={(z - mid) * flip} price={prices[item.slug] ?? ""} onPick={onPick} />
      ))}
    </group>
  );
}

/** Pavement life: potted plants by the shop posts and café tables. */
function Props({ shops, endZ }: { shops: StreetShop[]; endZ: number }) {
  const { scene: plant } = useGLTF("/street/models/potted_plant_02/potted_plant_02.gltf");
  const { scene: cafe } = useGLTF("/street/models/outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf");
  const items = useMemo(() => {
    const out: { kind: "plant" | "cafe"; position: [number, number, number]; rotation: number }[] = [];
    shops.forEach((s, i) => {
      const x = s.side * (STREET.frontX - 0.55);
      out.push({ kind: "plant", position: [x, 0.14, s.z1 + 0.35], rotation: i });
      out.push({ kind: "plant", position: [x, 0.14, s.z0 - 0.35], rotation: i + 1 });
    });
    out.push({ kind: "cafe", position: [-(STREET.frontX - 1.0), 0.14, STREET.startZ + 1.2], rotation: 0.3 });
    out.push({ kind: "cafe", position: [STREET.frontX - 1.0, 0.14, Math.max(endZ + 2, -8)], rotation: -0.4 });
    return out;
  }, [shops, endZ]);
  const models = { plant, cafe };
  return (
    <>
      {items.map((p, i) => (
        <primitive key={i} object={models[p.kind].clone()} position={p.position} rotation-y={p.rotation} />
      ))}
    </>
  );
}

useGLTF.preload("/street/models/street_lamp_02/street_lamp_02.gltf");
useGLTF.preload("/street/models/planter_box_01/planter_box_01.gltf");
useGLTF.preload("/street/models/potted_plant_02/potted_plant_02.gltf");
useGLTF.preload("/street/models/outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf");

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
        <mesh position={[0, 0.03, 0]} rotation-x={Math.PI / 2} material={brass} userData={{ noShadow: true }}>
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
