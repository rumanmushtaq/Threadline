"use client";

import { Text, useTexture } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { StoreItem } from "@/server/store";
import { DOOR, RAIL_Y, ROOM, VIEWS, WALLS, layoutStore, type PlacedItem, type PlacedSign, type WallKey } from "./store-layout";

export type PickRect = { left: number; top: number; width: number; height: number };

const COPPER = "#e08a4f";
const CREAM = "#f4ede4";
const SERIF = "/store/fraunces-600.woff";
const SANS = "/store/inter-600.woff";

/** The scroll tour: where the camera is at each point of the scroll (0 = outside, 1 = the end). */
export const TOUR = [
  { at: 0, pos: [0, 1.7, 8], look: [0, 1.9, 0], stop: "outside" },
  { at: 0.14, pos: [0, 1.7, 2.3], look: [0, 1.85, -4], stop: "door" },
  { at: 0.27, pos: VIEWS.enter.pos, look: VIEWS.enter.look, stop: "enter" },
  { at: 0.43, pos: VIEWS.back.pos, look: VIEWS.back.look, stop: "back" },
  { at: 0.59, pos: VIEWS.right.pos, look: VIEWS.right.look, stop: "right" },
  { at: 0.75, pos: VIEWS.left.pos, look: VIEWS.left.look, stop: "left" },
  { at: 0.92, pos: VIEWS.door.pos, look: VIEWS.door.look, stop: "door-walls" },
  { at: 1, pos: VIEWS.door.pos, look: VIEWS.door.look, stop: "door-walls" },
] as const;
export type TourStop = (typeof TOUR)[number]["stop"];

/**
 * The whole 3D store, driven by scrolling alone. `target` is how far the shopper has scrolled
 * (0 to 1); the camera follows it smoothly: up to the door, through it, then to each wall in turn.
 * `onStop` reports the part of the tour on screen; `onPick` a clicked garment and where it sits.
 */
export function StoreScene(props: {
  sections: Parameters<typeof layoutStore>[0];
  brand: string;
  target: React.RefObject<number>;
  lowPower: boolean;
  onPick: (item: StoreItem, rect: PickRect) => void;
  onStop: (stop: TourStop) => void;
}) {
  const layout = useMemo(() => layoutStore(props.sections), [props.sections]);
  return (
    <Canvas
      dpr={props.lowPower ? [1, 1.25] : [1, 1.75]}
      gl={{ antialias: !props.lowPower, powerPreference: "high-performance" }}
      camera={{ fov: 55, near: 0.1, far: 60, position: [0, 1.7, 8] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <color attach="background" args={["#0a0705"]} />
      <fog attach="fog" args={["#0a0705", 9, 26]} />
      <CameraRig target={props.target} onStop={props.onStop} />
      <Lights />
      <Room brand={props.brand} />
      <Suspense fallback={null}>
        {layout.signs.map((s, i) => (
          <Sign key={i} sign={s} />
        ))}
        <Rails items={layout.items} />
        {layout.items.map((p) => (
          <Garment key={`${p.item.slug}`} placed={p} onPick={props.onPick} />
        ))}
      </Suspense>
    </Canvas>
  );
}

/* ---------------------------------------------------------------- camera */

const smooth = (t: number) => t * t * (3 - 2 * t);

function CameraRig({ target, onStop }: { target: React.RefObject<number>; onStop: (s: TourStop) => void }) {
  const { gl } = useThree();
  const drag = useRef({ yaw: 0, pitch: 0, down: false, x: 0, y: 0 });
  const stop = useRef<TourStop>("outside");
  // The smoothed scroll position the camera is at right now.
  const progress = useRef(0);

  // Inside, dragging peeks left/right/up/down; letting go eases back to the tour.
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => Object.assign(drag.current, { down: true, x: e.clientX, y: e.clientY });
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d.down || progress.current < 0.24) return;
      d.yaw = THREE.MathUtils.clamp(d.yaw - (e.clientX - d.x) * 0.0035, -1.1, 1.1);
      d.pitch = THREE.MathUtils.clamp(d.pitch + (e.clientY - d.y) * 0.0025, -0.35, 0.35);
      d.x = e.clientX;
      d.y = e.clientY;
    };
    const up = () => (drag.current.down = false);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [gl]);

  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    // Phones held upright see a narrow slice; a wider lens keeps several pieces in view.
    const fov = state.size.width < state.size.height ? 78 : 55;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }

    // Follow the scroll smoothly, never jump.
    progress.current = THREE.MathUtils.damp(progress.current, target.current, 3.2, dt);
    const p = progress.current;
    let i = 0;
    while (i < TOUR.length - 2 && p > TOUR[i + 1].at) i++;
    const a = TOUR[i], b = TOUR[i + 1];
    const k = smooth(THREE.MathUtils.clamp((p - a.at) / (b.at - a.at), 0, 1));
    const pos = new THREE.Vector3().fromArray(a.pos).lerp(new THREE.Vector3().fromArray(b.pos), k);
    const look = new THREE.Vector3().fromArray(a.look).lerp(new THREE.Vector3().fromArray(b.look), k);

    // Outside, a slow breathing drift so the shop front feels alive.
    const t = state.clock.elapsedTime;
    const outside = 1 - THREE.MathUtils.clamp(p / 0.08, 0, 1);
    pos.x += Math.sin(t * 0.25) * 0.35 * outside;
    pos.y += Math.sin(t * 0.4) * 0.04 * outside;
    cam.position.copy(pos);

    const d = drag.current;
    if (!d.down) {
      d.yaw = THREE.MathUtils.damp(d.yaw, 0, 2.5, dt);
      d.pitch = THREE.MathUtils.damp(d.pitch, 0, 2.5, dt);
    }
    const dir = look.clone().sub(pos);
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
    dir.y += d.pitch * dir.length();
    cam.lookAt(pos.clone().add(dir));

    const nearest = TOUR.reduce((best, s) => (Math.abs(s.at - p) < Math.abs(best.at - p) ? s : best)).stop;
    if (nearest !== stop.current) {
      stop.current = nearest;
      onStop(nearest);
    }
  });
  return null;
}

/* ---------------------------------------------------------------- lights */

function Lights() {
  return (
    <>
      <ambientLight intensity={0.55} color="#ffe2c4" />
      <hemisphereLight args={["#ffd7b0", "#1a100a", 0.6]} />
      {/* Warm ceiling lights over each wall. */}
      {[
        [0, 3.7, -7.6],
        [2.6, 3.7, -4.6],
        [-2.6, 3.7, -4.6],
        [0, 3.7, -1.6],
      ].map((p, i) => (
        <pointLight key={i} position={p as [number, number, number]} intensity={9} distance={8} decay={1.6} color="#ffc48c" />
      ))}
      {/* Street lamps by the door, outside. */}
      <pointLight position={[-2.2, 3, 1.4]} intensity={6} distance={7} color="#ffb070" />
      <pointLight position={[2.2, 3, 1.4]} intensity={6} distance={7} color="#ffb070" />
    </>
  );
}

/* ---------------------------------------------------------------- room */

/** Small seeded random numbers, so the wood grain is the same on every visit (and render stays pure). */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function useWoodTexture() {
  return useMemo(() => {
    const random = seeded(7);
    // Vertical dark walnut planks with grain, drawn once on a canvas (no downloads).
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const g = c.getContext("2d")!;
    const planks = 8;
    for (let i = 0; i < planks; i++) {
      const shade = 34 + ((i * 37) % 14);
      g.fillStyle = `rgb(${shade + 22},${shade + 8},${shade - 6})`;
      g.fillRect((i * c.width) / planks, 0, c.width / planks, c.height);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(0,0,0,${0.05 + random() * 0.08})`;
        g.lineWidth = random() * 2;
        const x = (i * c.width) / planks + random() * (c.width / planks);
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + 6, 170, x - 6, 340, x + 3, 512);
        g.stroke();
      }
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillRect((i * c.width) / planks, 0, 2, c.height);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }, []);
}

function Room({ brand }: { brand: string }) {
  const wood = useWoodTexture();
  const wall = (repeat: number) => {
    const t = wood.clone();
    t.needsUpdate = true;
    t.repeat.set(repeat, 1);
    return t;
  };
  const sideW = (ROOM.width - DOOR.width) / 2;
  return (
    <group>
      {/* Floor: polished dark stone inside, wet street outside. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -ROOM.depth / 2]}>
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
        <meshStandardMaterial color="#17110d" roughness={0.28} metalness={0.25} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 8]}>
        <planeGeometry args={[40, 16]} />
        <meshStandardMaterial color="#0d0a08" roughness={0.6} />
      </mesh>
      {/* Ceiling with a copper trim. */}
      <mesh rotation-x={Math.PI / 2} position={[0, ROOM.height, -ROOM.depth / 2]}>
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
        <meshStandardMaterial color="#120d0a" roughness={0.9} />
      </mesh>
      {/* Walls. */}
      <mesh position={[0, ROOM.height / 2, -ROOM.depth]}>
        <planeGeometry args={[ROOM.width, ROOM.height]} />
        <meshStandardMaterial map={wall(2)} roughness={0.75} />
      </mesh>
      <mesh position={[ROOM.width / 2, ROOM.height / 2, -ROOM.depth / 2]} rotation-y={-Math.PI / 2}>
        <planeGeometry args={[ROOM.depth, ROOM.height]} />
        <meshStandardMaterial map={wall(2.2)} roughness={0.75} />
      </mesh>
      <mesh position={[-ROOM.width / 2, ROOM.height / 2, -ROOM.depth / 2]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[ROOM.depth, ROOM.height]} />
        <meshStandardMaterial map={wall(2.2)} roughness={0.75} />
      </mesh>
      {/* Front wall with the door opening (a box, so the shop front has an outside face too). */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (DOOR.width / 2 + sideW / 2), ROOM.height / 2, 0]}>
          <boxGeometry args={[sideW, ROOM.height, 0.16]} />
          <meshStandardMaterial map={wall(1)} roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, DOOR.height + (ROOM.height - DOOR.height) / 2, 0]}>
        <boxGeometry args={[DOOR.width, ROOM.height - DOOR.height, 0.16]} />
        <meshStandardMaterial color="#1b130e" roughness={0.6} />
      </mesh>
      {/* Copper door frame. */}
      {[
        [-DOOR.width / 2, DOOR.height / 2, 0.09, 0.07, DOOR.height],
        [DOOR.width / 2, DOOR.height / 2, 0.09, 0.07, DOOR.height],
        [0, DOOR.height, 0.09, DOOR.width + 0.07, 0.07],
      ].map(([x, y, z, w, h], i) => (
        <mesh key={i} position={[x, y, z]}>
          <boxGeometry args={[w, h, 0.05]} />
          <meshStandardMaterial color={COPPER} metalness={0.8} roughness={0.25} emissive={COPPER} emissiveIntensity={0.15} />
        </mesh>
      ))}
      <Door />
      {/* Shop sign over the door, glowing copper. */}
      <Text font={SERIF} fontSize={0.5} letterSpacing={0.18} position={[0, DOOR.height + 0.62, 0.1]} anchorX="center" anchorY="middle">
        {brand.toUpperCase()}
        <meshStandardMaterial color={COPPER} emissive={COPPER} emissiveIntensity={1.4} toneMapped={false} />
      </Text>
      <Text font={SANS} fontSize={0.11} letterSpacing={0.4} position={[0, DOOR.height + 0.24, 0.1]} anchorX="center" anchorY="middle">
        CASH ON DELIVERY · NATIONWIDE
        <meshStandardMaterial color={CREAM} emissive={CREAM} emissiveIntensity={0.25} />
      </Text>
      {/* Window glow either side of the door. */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (DOOR.width / 2 + sideW / 2), 1.6, 0.09]}>
          <planeGeometry args={[sideW - 0.6, 1.9]} />
          <meshStandardMaterial color="#2a1a10" emissive="#ff9a55" emissiveIntensity={0.35} transparent opacity={0.85} />
        </mesh>
      ))}
    </group>
  );
}

function Door() {
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    // The doors slide open as the shopper walks up to them (and close behind on the way out).
    const open = smooth(THREE.MathUtils.clamp((7.4 - state.camera.position.z) / 3.4, 0, 1));
    const slide = open * (DOOR.width / 2 - 0.05);
    if (left.current) left.current.position.x = -DOOR.width / 4 - slide;
    if (right.current) right.current.position.x = DOOR.width / 4 + slide;
  });
  const glass = (
    <>
      <boxGeometry args={[DOOR.width / 2 - 0.04, DOOR.height - 0.06, 0.03]} />
      <meshStandardMaterial color="#c9b7a4" metalness={0.2} roughness={0.05} transparent opacity={0.22} />
    </>
  );
  return (
    <>
      <mesh ref={left} position={[-DOOR.width / 4, DOOR.height / 2, 0.04]}>
        {glass}
      </mesh>
      <mesh ref={right} position={[DOOR.width / 4, DOOR.height / 2, 0.04]}>
        {glass}
      </mesh>
    </>
  );
}

/* ---------------------------------------------------------------- rails, signs, garments */

/** Turns a wall-local point (along the wall, height, out from it) into world space. */
function onWall(wall: WallKey, along: number, y: number, out: number): [number, number, number] {
  const w = WALLS[wall];
  const cos = Math.cos(w.rotY), sin = Math.sin(w.rotY);
  return [w.x + along * cos + out * sin, y, w.z - along * sin + out * cos];
}

function Rails({ items }: { items: PlacedItem[] }) {
  // One rail per used wall row, as long as the pieces on it.
  const rails = useMemo(() => {
    const m = new Map<string, { wall: WallKey; row: 0 | 1; min: number; max: number }>();
    for (const p of items) {
      const key = `${p.wall}:${p.row}`;
      const r = m.get(key) ?? { wall: p.wall, row: p.row, min: p.along, max: p.along };
      r.min = Math.min(r.min, p.along);
      r.max = Math.max(r.max, p.along);
      m.set(key, r);
    }
    return [...m.values()];
  }, [items]);
  return (
    <>
      {rails.map((r) => {
        const len = r.max - r.min + 0.7;
        const mid = (r.min + r.max) / 2;
        const pos = onWall(r.wall, mid, RAIL_Y[r.row], 0.32);
        return (
          <group key={`${r.wall}${r.row}`} position={pos} rotation-y={WALLS[r.wall].rotY}>
            <mesh rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.018, 0.018, len, 10]} />
              <meshStandardMaterial color={COPPER} metalness={0.9} roughness={0.2} />
            </mesh>
            {[-len / 2 + 0.05, len / 2 - 0.05].map((x) => (
              <mesh key={x} position={[x, 0, -0.16]} rotation-x={Math.PI / 2}>
                <cylinderGeometry args={[0.012, 0.012, 0.32, 8]} />
                <meshStandardMaterial color={COPPER} metalness={0.9} roughness={0.2} />
              </mesh>
            ))}
            {/* A soft light strip above the rail. */}
            <mesh position={[0, 0.62, -0.3]}>
              <boxGeometry args={[len, 0.012, 0.012]} />
              <meshStandardMaterial color="#3a2414" emissive="#ff9a55" emissiveIntensity={0.9} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

function Sign({ sign }: { sign: PlacedSign }) {
  const pos = onWall(sign.wall, sign.along, RAIL_Y[sign.row] + 0.32, 0.05);
  return (
    <group position={pos} rotation-y={WALLS[sign.wall].rotY}>
      <Text font={SANS} fontSize={0.085} letterSpacing={0.32} anchorX="center" anchorY="middle" maxWidth={sign.width}>
        {sign.title.toUpperCase()}
        <meshStandardMaterial color={COPPER} emissive={COPPER} emissiveIntensity={0.6} />
      </Text>
    </group>
  );
}

function Garment({ placed, onPick }: { placed: PlacedItem; onPick: (item: StoreItem, rect: PickRect) => void }) {
  const { item } = placed;
  const cutout = !!item.cutoutThumbUrl;
  const url = item.cutoutThumbUrl ?? item.photoThumbUrl;
  return url ? <GarmentWithImage placed={placed} url={url} cutout={cutout} onPick={onPick} /> : null;
}

function GarmentWithImage({ placed, url, cutout, onPick }: { placed: PlacedItem; url: string; cutout: boolean; onPick: (item: StoreItem, rect: PickRect) => void }) {
  const tex = useTexture(url, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
  });
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const { camera, size } = useThree();
  // Each piece sways on its own rhythm, fixed per product.
  const phase = useMemo(() => [...placed.item.slug].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 628 / 100, [placed.item.slug]);

  const img = tex.image as { width: number; height: number };
  const aspect = img.height / img.width;
  // Cut-outs hang at garment size; framed photos are a little smaller.
  const w = cutout ? 0.5 : 0.44;
  const h = Math.min(0.95, w * aspect);
  const pos = onWall(placed.wall, placed.along, RAIL_Y[placed.row], 0.32);

  useFrame((state, dt) => {
    if (!group.current) return;
    const t = state.clock.elapsedTime;
    // A gentle sway, a little more when the shopper points at it.
    group.current.rotation.z = Math.sin(t * 0.9 + phase) * (hover ? 0.05 : 0.018);
    const s = THREE.MathUtils.damp(group.current.scale.x, hover ? 1.08 : 1, 8, dt);
    group.current.scale.setScalar(s);
  });

  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!body.current) return;
    // Where the garment sits on screen, so the page can lift it out from exactly there.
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
    onPick(placed.item, {
      left: rect.left + Math.min(...xs),
      top: rect.top + Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    });
  };

  return (
    <group position={pos} rotation-y={WALLS[placed.wall].rotY}>
      <group ref={group}>
        {/* Hanger: hook over the rail and a curved wooden bar. */}
        <mesh position={[0, 0.03, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.035, 0.006, 6, 16, Math.PI * 1.3]} />
          <meshStandardMaterial color="#b9a58f" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, -0.06, 0]}>
          <boxGeometry args={[w * 0.82, 0.022, 0.022]} />
          <meshStandardMaterial color="#6b4428" roughness={0.6} />
        </mesh>
        {!cutout && (
          <mesh position={[0, -0.08 - h / 2, -0.012]}>
            <boxGeometry args={[w + 0.05, h + 0.05, 0.02]} />
            <meshStandardMaterial color="#20160f" roughness={0.5} />
          </mesh>
        )}
        <mesh
          ref={body}
          position={[0, -0.08 - h / 2, 0.002]}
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
      </group>
    </group>
  );
}
