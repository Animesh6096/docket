import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const WIDTH = 2.4; // of the paper
const PAGE = 1.797; // the length of one page
const SLOT = { y: 1.85, z: 0.43 };
const PRINTED = 6.637; // paper out of the slot at the end; the holes clear the slot at this length
const SECONDS = 2.4;
const STEPS = 60; // along one page

// Three copies leave together. Each curls towards the reader over its last stretch.
const COPIES = [
  { colour: "#ffffff", back: "#ffffff", lag: 0.9, reach: 3.3, curl: 4.3, pages: ["blank", "dig", "nw", "mushak"] },
  { colour: "#ffd21f", back: "#ffe46b", lag: 0.45, reach: 2.3, curl: 2.2, pages: ["en", "memo", "dig", "mushak"] },
  { colour: "#f77f9f", back: "#fbb3c5", lag: 0, reach: 2.1, curl: 1.7, pages: ["dig", "en", "memo", "mushak"] },
];

type Skins = (name: string) => THREE.Texture;

function machine(screen: THREE.Texture) {
  const group = new THREE.Group();
  const paint = (color: string, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness });
  const box = (size: [number, number, number], radius: number, skin: THREE.Material, at: [number, number, number]) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(...size, 5, radius), skin);
    mesh.position.set(...at);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  const dark = paint("#0d1730");
  box([3.3, 1.55, 1.5], 0.2, paint("#e9eefb", 0.38), [0, 0.72, -0.8]);
  box([2.9, 0.36, 0.3], 0.1, paint("#c9d3ea"), [0, 0.16, -0.05]);
  box([2.6, 0.12, 0.34], 0.05, dark, [0, 0.13, -0.03]); // slot
  box([1.72, 0.76, 0.12], 0.07, dark, [-0.58, 0.9, -0.06]);
  const keys = [..."bbbbbbpby"].map((key) => paint({ b: "#5f74ad", p: "#f77f9f", y: "#ffd21f" }[key]!));
  keys.forEach((skin, n) => box([0.26, 0.19, 0.12], 0.05, skin, [0.62 + (n % 3) * 0.33, 1.17 - Math.floor(n / 3) * 0.27, -0.02]));
  const display = new THREE.Mesh(new THREE.PlaneGeometry(1.58, 0.648), new THREE.MeshBasicMaterial({ map: screen }));
  display.position.set(-0.58, 0.9, 0.004);
  group.add(display);
  group.position.set(0, SLOT.y - 0.1, SLOT.z - 0.13);
  return group;
}

/** One copy: pages end to end, bent anew for every length of paper that is out. */
function copy({ colour, back, lag, reach, curl, pages }: (typeof COPIES)[number], order: number, skins: Skins) {
  const group = new THREE.Group();
  const sheets = pages.map((name) => {
    const sheet = new THREE.PlaneGeometry(1, 1, 1, STEPS);
    for (const [map, color, side] of [[skins(name), colour, THREE.FrontSide], [skins("blank"), back, THREE.BackSide]] as const) {
      const mesh = new THREE.Mesh(sheet, new THREE.MeshStandardMaterial({ map, color, side, roughness: 0.8, alphaTest: 0.5, alphaToCoverage: true, shadowSide: THREE.DoubleSide }));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    return sheet;
  });
  const spot = new THREE.Vector3();
  const bend = (left: number) => curl * Math.max(0, 1 - left / reach) ** 1.15;

  const feed = (printed: number) => {
    const out = printed - lag;
    group.visible = out > 0.02;
    if (!group.visible) return;
    // Walk down from the slot in small steps and note where the paper is and which way it faces.
    const N = 300;
    const path: THREE.Vector3[] = []; // y, z and the angle
    let [y, z] = [SLOT.y, SLOT.z - order * 0.022];
    for (let i = 0; i <= N; i++) {
      const s = (i / N) * out;
      const angle = 0.75 * Math.exp(-s / 1.1) + 0.02 - order * 0.07 * Math.min(1, s / 3) + bend(out - s) - bend(out);
      path.push(new THREE.Vector3(y, z, angle));
      y -= (Math.cos(angle) * out) / N;
      z += (Math.sin(angle) * out) / N;
    }
    sheets.forEach((sheet, n) => {
      const [position, normal, uv] = [sheet.getAttribute("position"), sheet.getAttribute("normal"), sheet.getAttribute("uv")];
      for (let i = 0; i < position.count; i++) {
        const side = i % 2;
        const up = Math.min(out, (n + 1 - Math.floor(i / 2) / STEPS) * PAGE); // from the free end
        const at = ((out - up) / out) * N;
        const k = Math.min(N - 1, Math.floor(at));
        spot.lerpVectors(path[k]!, path[k + 1]!, at - k);
        position.setXYZ(i, (side - 0.5) * WIDTH, spot.x, spot.y);
        normal.setXYZ(i, 0, Math.sin(spot.z), Math.cos(spot.z));
        uv.setXY(i, side, Math.min(1, up / PAGE - n));
      }
      position.needsUpdate = normal.needsUpdate = uv.needsUpdate = true;
    });
  };
  return { group, feed };
}

/** Prints the invoices once on the canvas, then draws nothing more. Returns what cleans up. */
export async function print(canvas: HTMLCanvasElement, { still, onEnd }: { still: boolean; onEnd: () => void }) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const gl = renderer.getContext();
  const chip = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  if (/swiftshader|llvmpipe|basic render/i.test(chip)) {
    renderer.dispose();
    throw new Error("No graphics chip"); // even one trial drawing would freeze the page for seconds
  }
  const loader = new THREE.TextureLoader();
  const names = ["blank", "nw", "mushak", "memo", "en", "dig", "screen"];
  const loaded = new Map(await Promise.all(names.map(async (name) => [name, await loader.loadAsync(`/till/${name}.webp`)] as const)));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  for (const texture of loaded.values()) Object.assign(texture, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
  const skins: Skins = (name) => loaded.get(name)!;

  const scene = new THREE.Scene();
  const till = new THREE.Group();
  const copies = COPIES.map((each, order) => copy(each, order, skins));
  till.add(machine(skins("screen")), ...copies.map(({ group }) => group));
  till.rotation.set(0.1, -0.42, -0.27);
  till.position.set(0.27, -0.22, 0);
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;
  const lamp = new THREE.DirectionalLight("#fff1dc", 1.55);
  lamp.position.set(-4, 7, 9);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  Object.assign(lamp.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
  lamp.shadow.radius = 6;
  lamp.shadow.normalBias = 0.08;
  scene.add(till, lamp, new THREE.HemisphereLight("#e8edff", "#6f80c4", 1.05));
  const camera = new THREE.PerspectiveCamera(30, 0.9, 1, 40);
  camera.position.z = 14.1;

  let printed = PRINTED;
  const draw = () => {
    copies.forEach(({ feed }) => feed(printed));
    renderer.render(scene, camera);
  };
  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw();
  };
  // Two unseen drawings: the first prepares everything, the second tells whether this computer is fast enough.
  const time = () => {
    const start = performance.now();
    resize();
    gl.readPixels(0, 0, 1, 1, WebGL2RenderingContext.RGBA, WebGL2RenderingContext.UNSIGNED_BYTE, new Uint8Array(4)); // waits for the drawing
    return performance.now() - start;
  };
  time();
  if (time() > 80) {
    renderer.dispose();
    throw new Error("Too slow for 3D");
  }
  if (!still) printed = 0;
  const fit = new ResizeObserver(resize);
  fit.observe(canvas);

  let frame = 0;
  let last = 0;
  let done = 0;
  const step = (now: number) => {
    // A slow frame holds the paper back instead of making it jump.
    if (last) done = Math.min(1, done + Math.min(0.05, (now - last) / 1000) / SECONDS);
    last = now;
    printed = PRINTED * (1 - (1 - done) ** 1.9);
    draw();
    if (done < 1) frame = requestAnimationFrame(step);
    else onEnd();
  };
  if (still) onEnd();
  else frame = requestAnimationFrame(step);

  return () => {
    cancelAnimationFrame(frame);
    fit.disconnect();
    room.dispose();
    renderer.dispose();
  };
}
