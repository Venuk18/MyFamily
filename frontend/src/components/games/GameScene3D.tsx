import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import "./game-scenes.css";

type SceneProps = {
  kind: "hands" | "wheel" | "quiz";
  leftMove?: number | null;
  rightMove?: number | null;
  wheelIndex?: number | null;
  wheelSpunAt?: string | null;
};

const SEGMENTS = ["Story", "Hot take", "Thanks", "Dare", "Predict", "Wildcard"];
const COLORS = [0x346db5, 0xb76a40, 0x287f83, 0x7656ac, 0x31589e, 0xa94e69];
const TAU = Math.PI * 2;

function SceneFallback({ kind, wheelIndex, leftMove, rightMove }: SceneProps) {
  if (kind === "wheel") return <svg viewBox="0 0 240 240" className="game-fallback-wheel">
    <circle cx="120" cy="120" r="106" fill="#c69350" />
    {SEGMENTS.map((label, i) => {
      const a = -Math.PI / 2 + i * TAU / 6;
      const b = a + TAU / 6;
      const mid = (a + b) / 2;
      const point = (angle: number) => [120 + 98 * Math.cos(angle), 120 + 98 * Math.sin(angle)];
      const [x1, y1] = point(a), [x2, y2] = point(b);
      return <g key={label}>
        <path d={`M120 120 L${x1} ${y1} A98 98 0 0 1 ${x2} ${y2}Z`} fill={`#${COLORS[i].toString(16).padStart(6, "0")}`}
          stroke={wheelIndex === i ? "#ffe5ad" : "#273d58"} strokeWidth={wheelIndex === i ? 3 : 1} />
        <text x={120 + 62 * Math.cos(mid)} y={124 + 62 * Math.sin(mid)} textAnchor="middle" fill="white" fontSize="11">{label}</text>
      </g>;
    })}
    <circle cx="120" cy="120" r="12" fill="#e5bc7d" />
    <path d="M109 5 H131 L120 28Z" fill="#ffe2a3" stroke="#604124" />
  </svg>;
  if (kind === "hands") {
    const gestures = ["✊", "✋", "✌️"];
    return <div className="game-fallback-hands">
      <span>{leftMove == null ? "✋" : gestures[leftMove]}</span><strong>VS</strong><span>{rightMove == null ? "?" : gestures[rightMove]}</span>
    </div>;
  }
  return <div className="game-fallback-hands"><span>◆</span></div>;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material) {
  const item = new THREE.Mesh(geometry, material);
  item.castShadow = true;
  item.receiveShadow = true;
  return item;
}

function makeHand(move: number, skinColor: number) {
  const hand = new THREE.Group();
  const skin = new THREE.MeshPhysicalMaterial({ color: skinColor, roughness: .55, clearcoat: .12 });
  const nail = new THREE.MeshStandardMaterial({ color: 0xe9b5a0, roughness: .36 });
  const palm = mesh(new THREE.SphereGeometry(1, 32, 24), skin);
  palm.scale.set(.43, .56, .19);
  hand.add(palm);
  const wrist = mesh(new THREE.CylinderGeometry(.26, .30, .48, 24), skin);
  wrist.position.y = -.51;
  wrist.scale.z = .65;
  hand.add(wrist);
  const lengths = [.49, .57, .53, .41];
  const curled = move === 0 ? [true, true, true, true] : move === 2 ? [false, false, true, true] : [false, false, false, false];
  function finger(parent: THREE.Group, length: number, radius: number, bend: boolean) {
    let joint = parent;
    [0.46, 0.32, 0.22].forEach((fraction, i) => {
      const part = length * fraction;
      const hinge = new THREE.Group();
      hinge.rotation.x = bend ? [1.12, 1.0, .65][i] : [.04, .07, .04][i];
      joint.add(hinge);
      const shaft = mesh(new THREE.CapsuleGeometry(radius * (1 - i * .10), Math.max(.015, part - radius * .8), 6, 14), skin);
      shaft.position.y = part / 2;
      hinge.add(shaft);
      if (i === 2) {
        const tip = mesh(new THREE.SphereGeometry(1, 14, 10), nail);
        tip.scale.set(radius * .64, part * .53, .014);
        tip.position.set(0, part * .67, -radius * .74);
        hinge.add(tip);
      }
      const next = new THREE.Group();
      next.position.y = part;
      hinge.add(next);
      joint = next;
    });
  }
  lengths.forEach((length, i) => {
    const base = new THREE.Group();
    base.position.set(-.28 + i * .185, .30 - Math.max(0, i - 1) * .045, 0);
    base.rotation.z = .10 - i * .065;
    hand.add(base);
    finger(base, length, .091 - i * .006, curled[i]);
  });
  const thumb = new THREE.Group();
  thumb.position.set(-.33, -.13, .015);
  thumb.rotation.z = move === 1 ? .72 : -.68;
  thumb.rotation.x = move === 0 ? .9 : .18;
  hand.add(thumb);
  finger(thumb, .41, .105, move === 0);
  return hand;
}

function makeWheel() {
  const wheel = new THREE.Group();
  const rimMat = new THREE.MeshPhysicalMaterial({ color: 0xc68c49, metalness: .72, roughness: .25, clearcoat: .7 });
  const rim = mesh(new THREE.CylinderGeometry(1.53, 1.53, .23, 96), rimMat);
  rim.rotation.x = Math.PI / 2;
  wheel.add(rim);
  const radius = 1.41;
  const step = TAU / 6;
  SEGMENTS.forEach((label, i) => {
    const start = Math.PI / 2 - (i + 1) * step;
    const end = start + step;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(radius * Math.cos(start), radius * Math.sin(start));
    shape.absarc(0, 0, radius, start, end, false);
    shape.lineTo(0, 0);
    const slice = mesh(new THREE.ExtrudeGeometry(shape, {
      depth: .06, bevelEnabled: true, bevelThickness: .015, bevelSize: .012, bevelSegments: 2, curveSegments: 32,
    }), new THREE.MeshPhysicalMaterial({ color: COLORS[i], roughness: .36, metalness: .22, clearcoat: .45 }));
    slice.position.z = .12;
    wheel.add(slice);
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#fff";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 128, 40);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(.92, .29), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
      const mid = (start + end) / 2;
      tag.position.set(.94 * Math.cos(mid), .94 * Math.sin(mid), .215);
      wheel.add(tag);
    }
  });
  const hub = mesh(new THREE.SphereGeometry(.24, 32, 20), rimMat);
  hub.scale.z = .48;
  hub.position.z = .24;
  wheel.add(hub);
  return wheel;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    materials.forEach((mat) => {
      if ("map" in mat && mat.map instanceof THREE.Texture) mat.map.dispose();
      mat.dispose();
    });
  });
}

/** The renderer is optional. Controls and results remain available as HTML. */
export function GameScene3D(props: SceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el || typeof WebGLRenderingContext === "undefined") {
      setUnavailable(true);
      return;
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(37, 1, .1, 50);
    camera.position.set(0, 1.2, 7.5);
    camera.lookAt(0, 0, 0);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, .04);
    scene.environment = environment.texture;
    scene.environmentIntensity = .7;
    room.dispose();
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight(0xc5dcff, 0x46332c, 1.8));
    const key = new THREE.DirectionalLight(0xffe3bf, 3);
    key.position.set(3, 5, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    key.shadow.bias = -.0005;
    scene.add(key);
    const rim = new THREE.PointLight(0x659dff, 30, 12);
    rim.position.set(-3, 2, -2);
    scene.add(rim);
    const floor = mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x182c47, roughness: .5, metalness: .22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.55;
    scene.add(floor);
    const objects = new THREE.Group();
    scene.add(objects);
    let wheel: THREE.Group | null = null;
    let pointer: THREE.Mesh | null = null;
    let impact: THREE.Mesh | null = null;
    let handStart = 0;
    let handRest: { x: number; z: number }[] = [];
    let hands: THREE.Group[] = [];
    let lastMoves = "";
    let lastIndex: number | null = null;
    let spinStart = 0;
    let from = 0;
    let to = 0;
    let pointerX = 0;
    let pointerY = 0;
    let frame = 0;
    let dirty = true;
    let visible = true;
    if (props.kind === "wheel") {
      wheel = makeWheel();
      objects.add(wheel);
      pointer = mesh(new THREE.ConeGeometry(.15, .40, 3), new THREE.MeshStandardMaterial({ color: 0xffce81, metalness: .6, roughness: .24 }));
      pointer.rotation.z = Math.PI;
      pointer.position.set(0, 1.47, .36);
      objects.add(pointer);
    } else if (props.kind === "quiz") {
      const token = mesh(new THREE.IcosahedronGeometry(.95, 1), new THREE.MeshPhysicalMaterial({
        color: 0x427fc5, metalness: .32, roughness: .24, clearcoat: .8, flatShading: true,
      }));
      token.position.y = -.05;
      token.rotation.set(.25, .4, .1);
      objects.add(token);
      const ring = mesh(new THREE.TorusGeometry(1.22, .055, 12, 96), new THREE.MeshStandardMaterial({
        color: 0xd7a45e, metalness: .72, roughness: .24,
      }));
      ring.rotation.set(Math.PI / 2.8, .25, .1);
      objects.add(ring);
    }
    function resize() {
      if (!el) return;
      const width = Math.max(1, el.clientWidth);
      const height = Math.max(1, el.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.position.z = Math.max(7.5, 5.5 / camera.aspect);
      camera.updateProjectionMatrix();
      dirty = true;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      dirty = true;
    });
    visibility.observe(el);
    resize();
    function move(event: PointerEvent) {
      if (!el || event.pointerType !== "mouse" || reducedRef.current) return;
      const rect = el.getBoundingClientRect();
      pointerX = ((event.clientX - rect.left) / rect.width - .5) * .35;
      pointerY = ((event.clientY - rect.top) / rect.height - .5) * .2;
      dirty = true;
    }
    function leave() { pointerX = 0; pointerY = 0; dirty = true; }
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    function draw(now: number) {
      if (!visible) { frame = requestAnimationFrame(draw); return; }
      const state = latest.current;
      if (state.kind === "hands") {
        const moves = `${state.leftMove ?? 0}:${state.rightMove ?? "hidden"}`;
        if (moves !== lastMoves) {
          hands.forEach((hand) => { objects.remove(hand); disposeObject(hand); });
          hands = [];
          handRest = [];
          const left = makeHand(state.leftMove ?? 0, 0xb87955);
          left.position.set(-.95, -.05, 0);
          left.rotation.z = -.24;
          objects.add(left);
          hands.push(left);
          handRest.push({ x: left.position.x, z: left.rotation.z });
          if (state.rightMove != null) {
            const right = makeHand(state.rightMove, 0xd5a17b);
            right.position.set(.95, -.05, 0);
            right.scale.x = -1;
            right.rotation.z = .24;
            objects.add(right);
            hands.push(right);
            handRest.push({ x: right.position.x, z: right.rotation.z });
            if (!impact) {
              impact = mesh(new THREE.TorusGeometry(.42, .018, 8, 48), new THREE.MeshBasicMaterial({
                color: 0xffd596, transparent: true, opacity: 0,
              }));
              objects.add(impact);
            }
          }
          lastMoves = moves;
          handStart = now;
          dirty = true;
        }
        const t = reducedRef.current ? 1 : Math.min(1, (now - handStart) / 650);
        const spring = Math.sin(t * Math.PI * 2) * (1 - t);
        if (t < 1) dirty = true;
        hands.forEach((hand, i) => {
          hand.position.x = handRest[i].x + (i ? -1 : 1) * spring * .35;
          hand.rotation.z = handRest[i].z + spring * (i ? -.25 : .25);
        });
        if (impact) {
          impact.visible = state.rightMove != null && t < 1 && !reducedRef.current;
          impact.scale.setScalar(.5 + t * 2);
          (impact.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t) * .8;
        }
      } else if (wheel && state.wheelIndex != null && state.wheelIndex !== lastIndex) {
        lastIndex = state.wheelIndex;
        const serverStart = state.wheelSpunAt ? Date.parse(state.wheelSpunAt) : NaN;
        spinStart = now - (Number.isFinite(serverStart) ? Math.max(0, Date.now() - serverStart) : 0);
        from = wheel.rotation.z;
        to = Math.ceil(from / TAU) * TAU + 4 * TAU + (state.wheelIndex + .5) * TAU / 6;
        dirty = true;
      }
      if (wheel && lastIndex !== null) {
        const t = reducedRef.current ? 1 : Math.min(1, (now - spinStart) / 2600);
        const ease = t * t * t * (t * (t * 6 - 15) + 10);
        wheel.rotation.z = from + (to - from) * ease;
        if (pointer) pointer.rotation.z = Math.PI + (1 - t) * Math.sin(t * 65) * .23;
        if (t < 1) dirty = true;
      }
      if (Math.abs(pointerX - camera.position.x) > .001 || Math.abs(1.2 - pointerY - camera.position.y) > .001) dirty = true;
      camera.position.x += (pointerX - camera.position.x) * .06;
      camera.position.y += ((1.2 - pointerY) - camera.position.y) * .06;
      camera.lookAt(0, 0, 0);
      if (dirty) { renderer.render(scene, camera); dirty = false; }
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibility.disconnect();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      disposeObject(scene);
      environment.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [props.kind]);

  return <div className="game-scene" aria-hidden="true">
    <div className="game-scene-canvas" ref={host} />
    {unavailable && <div className="game-scene-fallback">
      <SceneFallback {...props} />
    </div>}
    <div className="game-scene-caption">{props.kind === "wheel" ? "Mystery wheel" : props.kind === "quiz" ? "Challenge stage" : "Clash arena"}</div>
  </div>;
}
