import { Suspense, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Environment, Lightformer, useAnimations, useGLTF } from "@react-three/drei";
import { EffectComposer, N8AO, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";

import characterModel from "@/assets/models/shibak.glb.asset.json";
import { controls, readInput } from "../input";
import { buildBlocks, CELL, MAJOR_CELLS } from "../sim/level";
import { createPlayer, stepPlayer } from "../sim/player";

const HORIZON = "#b4cfe8";
const ZENITH = "#2f7be0";
const SUN_OFFSET = new THREE.Vector3(28, 46, 18);
const VIEW_DISTANCE = 260;
const GROUND_SIZE = 640;
const TILE = CELL * MAJOR_CELLS;
const ZOOM_FOLLOW = 12;
const EYE_HEIGHT = 1.62;
const EYE_FORWARD = 0.05; // eyes sit a little in front of the neck
const EYE_ABOVE_HEAD_JOINT = 0.08; // eyes sit a little above the joint the head turns on
const CAM_FOLLOW = 10;
const CHARACTER_HEIGHT = 1.75;
// Ground speeds the clips were animated for, so feet do not slide.
const WALK_CLIP_SPEED = 1.9;
const SPRINT_CLIP_SPEED = 6.2;
const SPRINT_FROM = 4.6;
const CLIP_FADE = 0.2;
const BLOCK_TINTS = ["#e8794a", "#f2b84b", "#4fa3a5", "#5b7fd6", "#d9dde3"];

const BLOCKS = buildBlocks();

interface Anim {
  set: (clip: string, timeScale: number) => void;
  /** Head joint: the first person camera rides on it. */
  head: THREE.Object3D | undefined;
  /** Stop drawing the head and its hair, so the first person camera does not sit inside them. */
  hideHead: (hidden: boolean) => void;
}

function makeGridTexture() {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#98a4b3";
    ctx.fillRect(0, 0, size, size);
    // Soft speckle so the ground is not one flat color.
    let seed = 11;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 9000; i += 1) {
      const shade = rand() > 0.5 ? 255 : 40;
      ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.02 + rand() * 0.035})`;
      const s = 2 + rand() * 10;
      ctx.fillRect(rand() * size, rand() * size, s, s);
    }
    const cell = size / MAJOR_CELLS;
    ctx.fillStyle = "#6f8198";
    for (let i = 1; i < MAJOR_CELLS; i += 1) {
      ctx.fillRect(Math.round(i * cell) - 1, 0, 3, size);
      ctx.fillRect(0, Math.round(i * cell) - 1, size, 3);
    }
    ctx.fillStyle = "#2f4766";
    ctx.fillRect(0, 0, 4, size);
    ctx.fillRect(size - 4, 0, 4, size);
    ctx.fillRect(0, 0, size, 4);
    ctx.fillRect(0, size - 4, size, 4);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(GROUND_SIZE / TILE, GROUND_SIZE / TILE);
  texture.anisotropy = 16;
  return texture;
}

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: new THREE.Color(HORIZON) },
      zenith: { value: new THREE.Color(ZENITH) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 horizon;
      uniform vec3 zenith;
      varying vec3 vDir;
      void main() {
        float t = pow(clamp(vDir.y, 0.0, 1.0), 0.55);
        gl_FragColor = vec4(mix(horizon, zenith, t), 1.0);
      }`,
  });
}

function Character({
  anim,
  loaded,
}: {
  anim: RefObject<Anim | null>;
  loaded: RefObject<boolean>;
}) {
  const { scene, animations } = useGLTF(characterModel.url);
  const model = useMemo(() => skeletonClone(scene), [scene]);
  // Normalize once: scale to a set height with the feet on the ground.
  const fit = useMemo(() => {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const height = box.max.y - box.min.y;
    const scale = Number.isFinite(height) && height > 0 ? CHARACTER_HEIGHT / height : 1;
    return { scale, y: Number.isFinite(box.min.y) ? -box.min.y * scale : 0 };
  }, [model]);
  const group = useRef<THREE.Group>(null);
  const { actions } = useAnimations(animations, group);

  useLayoutEffect(() => {
    model.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        node.frustumCulled = false;
      }
    });
    let current = "";
    let head: THREE.Object3D | undefined;
    model.traverse((node) => {
      if (!head && node instanceof THREE.Bone && /Head$/.test(node.name)) head = node;
    });
    // Leave out every pixel that moves with the head joint. Shadows still include the head.
    const hide = { value: 0 };
    const headBones = new Set<THREE.Object3D>();
    head?.traverse((node) => headBones.add(node));
    model.traverse((node) => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const ids = node.skeleton.bones.flatMap((bone, i) => (headBones.has(bone) ? [i] : []));
      const material = node.material;
      if (ids.length === 0 || !(material instanceof THREE.Material)) return;
      material.onBeforeCompile = (shader) => {
        shader.uniforms["uHideHead"] = hide;
        shader.uniforms["uHeadBones"] = { value: new THREE.Vector2(ids[0] ?? -1, ids[1] ?? -1) };
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nuniform vec2 uHeadBones;\nvarying float vHeadWeight;")
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            vHeadWeight = 0.0;
            #ifdef USE_SKINNING
            for (int i = 0; i < 4; i++) {
              if (abs(skinIndex[i] - uHeadBones.x) < 0.5 || abs(skinIndex[i] - uHeadBones.y) < 0.5) vHeadWeight += skinWeight[i];
            }
            #endif`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uHideHead;\nvarying float vHeadWeight;")
          .replace(
            "#include <clipping_planes_fragment>",
            "#include <clipping_planes_fragment>\nif (uHideHead > 0.5 && vHeadWeight > 0.2) discard;",
          );
      };
      material.customProgramCacheKey = () => "hide-head";
      material.needsUpdate = true;
    });
    const api: Anim = {
      head,
      hideHead(hidden) {
        hide.value = hidden ? 1 : 0;
      },
      set(clip, timeScale) {
        const next = actions[clip];
        if (!next) return;
        if (clip !== current) {
          actions[current]?.fadeOut(CLIP_FADE);
          next.reset().fadeIn(CLIP_FADE).play();
          current = clip;
        }
        next.timeScale = timeScale;
      },
    };
    api.set("Idle", 1);
    anim.current = api;
    loaded.current = true;
    return () => {
      anim.current = null;
    };
  }, [model, actions, anim, loaded]);

  // The model faces +X; the game's heading faces +Z.
  return (
    <group ref={group} rotation-y={-Math.PI / 2}>
      <primitive object={model} scale={fit.scale} position-y={fit.y} />
    </group>
  );
}

function Blocks() {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    BLOCKS.forEach((b, i) => {
      matrix.makeScale(b.hw * 2, b.h, b.hd * 2);
      matrix.setPosition(b.x, b.h / 2, b.z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.set(BLOCK_TINTS[b.tint] ?? "#d9dde3"));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, BLOCKS.length]} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.75} metalness={0} />
    </instancedMesh>
  );
}

export function World({
  coordRef,
  onReady,
}: {
  coordRef: RefObject<HTMLSpanElement | null>;
  onReady: () => void;
}) {
  const player = useRef(createPlayer());
  const body = useRef<THREE.Group>(null);
  const anim = useRef<Anim | null>(null);
  const loaded = useRef(false);
  const sun = useRef<THREE.DirectionalLight>(null);
  const ground = useRef<THREE.Mesh>(null);
  const sky = useRef<THREE.Mesh>(null);
  const readyFrames = useRef(0);
  const lastCoord = useRef("");
  const look = useRef<THREE.Vector3 | null>(null);
  const distance = useRef(controls.zoom);
  const wasFirstPerson = useRef(false);
  const scratch = useMemo(() => ({ target: new THREE.Vector3(), eye: new THREE.Vector3() }), []);

  const gridTexture = useMemo(makeGridTexture, []);
  const skyMaterial = useMemo(makeSkyMaterial, []);

  // The one stepper: input, rules, then everything that draws their state.
  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const p = player.current;
    stepPlayer(p, readInput(), controls.yaw, dt, BLOCKS);

    const speed = Math.hypot(p.vx, p.vz);
    if (body.current) {
      body.current.position.set(p.x, p.y, p.z);
      // In first person the body faces where the player looks.
      body.current.rotation.y = controls.firstPerson ? controls.yaw + Math.PI : p.heading;
    }
    const head = anim.current?.head;
    anim.current?.hideHead(controls.firstPerson);
    }
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    if (!p.grounded) anim.current?.set("Jump in the air", 1);
    else if (speed > SPRINT_FROM) anim.current?.set("Sprint", clamp(speed / SPRINT_CLIP_SPEED, 0.8, 1.5));
    else if (speed > 0.4) anim.current?.set("Walk", clamp(speed / WALK_CLIP_SPEED, 0.6, 1.9));
    else anim.current?.set("Idle", 1);

    if (sun.current) {
      sun.current.position.set(p.x + SUN_OFFSET.x, SUN_OFFSET.y, p.z + SUN_OFFSET.z);
      sun.current.target.position.set(p.x, 0, p.z);
      sun.current.target.updateMatrixWorld();
    }
    if (ground.current) {
      ground.current.position.set(Math.round(p.x / TILE) * TILE, 0, Math.round(p.z / TILE) * TILE);
    }

    // Follow camera.
    const { target, eye } = scratch;
    const first = controls.firstPerson;
    distance.current += (controls.zoom - distance.current) * (1 - Math.exp(-ZOOM_FOLLOW * dt));
    const reach = first ? 1 : distance.current;
    const flat = Math.cos(controls.pitch) * reach;
    const ox = Math.sin(controls.yaw) * flat;
    const oy = Math.sin(controls.pitch) * reach;
    const oz = Math.cos(controls.yaw) * flat;
    if (first) {
      // Eyes at head height, looking the way the follow camera was looking.
      // The eyes ride on the head joint, so the view follows the body as it leans and bobs.
      if (head) {
        head.getWorldPosition(eye);
        eye.y += EYE_ABOVE_HEAD_JOINT;
      } else {
        eye.set(p.x, p.y + EYE_HEIGHT, p.z);
      }
      eye.x -= Math.sin(controls.yaw) * EYE_FORWARD;
      eye.z -= Math.cos(controls.yaw) * EYE_FORWARD;
      target.set(eye.x - ox, eye.y - oy, eye.z - oz);
    } else {
      target.set(p.x, p.y + 1.3, p.z);
      eye.set(target.x + ox, target.y + oy, target.z + oz);
    }
    const switched = first !== wasFirstPerson.current;
    wasFirstPerson.current = first;
    if (!look.current || first || switched) {
      look.current = look.current ?? target.clone();
      look.current.copy(target);
      state.camera.position.copy(eye);
    } else {
      const k = 1 - Math.exp(-CAM_FOLLOW * dt);
      look.current.lerp(target, k);
      state.camera.position.lerp(eye, k);
    }
    state.camera.lookAt(look.current);
    if (sky.current) sky.current.position.copy(state.camera.position);

    const coord = `${Math.floor(p.x / CELL)}, ${Math.floor(p.z / CELL)}`;
    if (coord !== lastCoord.current && coordRef.current) {
      lastCoord.current = coord;
      coordRef.current.textContent = coord;
    }

    if (readyFrames.current < 3 && loaded.current && state.scene.environment) {
      readyFrames.current += 1;
      if (readyFrames.current === 3) onReady();
    }
  });

  return (
    <>
      <fog attach="fog" args={[HORIZON, 70, VIEW_DISTANCE]} />
      <mesh ref={sky} material={skyMaterial} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[VIEW_DISTANCE * 0.9, 32, 16]} />
      </mesh>

      <Environment resolution={64} frames={1} environmentIntensity={0.4}>
        <Lightformer form="rect" intensity={3} color="#dbe9ff" position={[0, 10, 0]} rotation-x={Math.PI / 2} scale={[40, 40, 1]} />
        <Lightformer form="rect" intensity={2} color="#fff1dc" position={[10, 4, 6]} rotation-y={-Math.PI / 2} scale={[20, 8, 1]} />
        <Lightformer form="rect" intensity={1} color="#a9c4e6" position={[-10, 2, -6]} rotation-y={Math.PI / 2} scale={[20, 6, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#b7c0cb" position={[0, -10, 0]} rotation-x={-Math.PI / 2} scale={[40, 40, 1]} />
      </Environment>

      <directionalLight
        ref={sun}
        color="#fff3e0"
        intensity={2.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-normalBias={0.05}
        shadow-camera-left={-45}
        shadow-camera-right={45}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
        shadow-camera-near={1}
        shadow-camera-far={160}
      />

      <mesh ref={ground} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
        <meshStandardMaterial map={gridTexture} roughness={0.92} metalness={0} />
      </mesh>

      <Blocks />

      <group ref={body}>
        <Suspense fallback={null}>
          <Character anim={anim} loaded={loaded} />
        </Suspense>
      </group>

      <EffectComposer>
        <N8AO aoRadius={1.5} intensity={1.6} halfRes />
        <Vignette darkness={0.35} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </>
  );
}

useGLTF.preload(characterModel.url);
