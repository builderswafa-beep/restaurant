/**
 * The 3D tour behind the landing page. Every stop is a rendered photograph with
 * a matching depth map; the shader moves near things more than far things, so
 * scrolling and moving the pointer travel through the room. Drawn with plain
 * WebGL: two textured layers, nothing else, so it stays smooth on old laptops.
 */
type Shot = {
  /** File name in /images/landing, with `-depth` and phone versions beside it. */
  name: string;
  /** Depth map to use, when it is shared with another photo. */
  depth?: string;
  /** The whole building: has its own upright version for phones. */
  upright?: boolean;
  /** Point to keep in view when the photo has to be cropped, 0 to 1. */
  focus: [number, number];
  /** 0 to 1: how far to darken, for text on top. */
  dim?: number;
};

const DAY: Shot = { name: "hero-day", depth: "hero", upright: true, focus: [0.5, 0.5] };
const NIGHT: Shot = { ...DAY, name: "hero-night" };
/** One per [data-stop] section on the page, in order. */
const SHOTS: Shot[] = [
  DAY,
  { name: "table", focus: [0.74, 0.55] },
  { name: "kitchen", focus: [0.3, 0.45] },
  { name: "floor", focus: [0.7, 0.55] },
  { name: "delivery", focus: [0.24, 0.55] },
  { name: "counter", focus: [0.8, 0.5] },
  { name: "door", focus: [0.27, 0.5] },
  { name: "stock", focus: [0.72, 0.5] },
  { name: "office", focus: [0.24, 0.6] },
  { ...NIGHT, dim: 0.55 },
  NIGHT,
];
/** On tall screens the photo fills this much of the height, from the top, and fades out. */
const TALL_BAND = 0.66;

const VERTEX = `attribute vec2 p; varying vec2 v; void main(){ v = p * .5 + .5; v.y = 1. - v.y; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `
precision highp float;
varying vec2 v;
uniform sampler2D aPhoto, aDepth, bPhoto, bDepth;
uniform vec4 aFit, bFit;   // offset.xy, scale.xy from screen to photo
uniform vec2 aDim, bDim;   // darkening, tall fade
uniform vec2 pan;          // camera shift
uniform vec2 size;         // screen, in CSS pixels
uniform float t, aZoom, bZoom;
const vec3 INK = vec3(.071, .078, .09);

// Where the photo point at depth d lands: nearer surfaces move further.
vec2 at(float d, vec2 uv, vec2 centre, float zoom, float unit) {
  return centre + (uv - centre) / (1. + zoom * (.35 + d)) - pan * unit * (d - .45);
}
// Looks from the nearest layer back and stops at the first surface it meets, so
// a near object covers what is behind it and never shows twice.
vec2 trace(sampler2D depth, vec2 uv, vec2 centre, float zoom, float unit) {
  float d = 1.;
  float gap = 1. - texture2D(depth, at(1., uv, centre, zoom, unit)).r;
  for (int i = 0; i < 9; i++) {
    if (gap <= 0.) break;
    float next = d - .1112;
    float g = next - texture2D(depth, at(next, uv, centre, zoom, unit)).r;
    if (g <= 0.) {
      d = mix(d, next, gap / (gap - g));
      break;
    }
    d = next;
    gap = g;
  }
  return at(d, uv, centre, zoom, unit);
}
// White dotted paper, seen wherever a photo is cut out. Same as .landing-still.
vec3 paper() {
  float r = length(mod(v * size, 24.) - 12.);
  return mix(vec3(.796, .788, .765), vec3(1.), smoothstep(1., 1.75, r));
}
vec3 shade(sampler2D photo, vec2 s, vec2 dim) {
  vec4 p = texture2D(photo, s);
  vec3 c = p.rgb + paper() * (1. - p.a);
  c = mix(c, INK, dim.x);
  return mix(c, INK, dim.y * smoothstep(${(TALL_BAND - 0.26).toFixed(2)}, ${TALL_BAND.toFixed(2)}, v.y));
}
void main() {
  vec2 ua = aFit.xy + v * aFit.zw;
  vec2 ub = bFit.xy + v * bFit.zw;
  vec3 c;
  if (t < .001) {
    c = shade(aPhoto, trace(aDepth, ua, aFit.xy + aFit.zw * .5, aZoom, aFit.w), aDim);
  } else if (t > .999) {
    c = shade(bPhoto, trace(bDepth, ub, bFit.xy + bFit.zw * .5, bZoom, bFit.w), bDim);
  } else {
    vec2 sa = trace(aDepth, ua, aFit.xy + aFit.zw * .5, aZoom, aFit.w);
    vec2 sb = trace(bDepth, ub, bFit.xy + bFit.zw * .5, bZoom, bFit.w);
    // The next room shows through the far end first, then around what is near.
    float d = texture2D(aDepth, sa).r;
    float m = smoothstep(d * .5, d * .5 + .5, t);
    c = mix(shade(aPhoto, sa, aDim), shade(bPhoto, sb, bDim), m);
  }
  gl_FragColor = vec4(c, 1.);
}`;

export type Stage = {
  /** Where the page is on the tour: 2.5 is halfway between stops 2 and 3. */
  go: (stop: number) => void;
  setAlwaysNight: (on: boolean) => void;
  dispose: () => void;
};
type Options = {
  still: boolean;
  alwaysNight: boolean;
  /** Tells the page whether the scene behind its text is dark. */
  onDark: (dark: boolean) => void;
  onReady: () => void;
};
type Layer = { photo: WebGLTexture; depth: WebGLTexture; ratio: number };

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export function createStage(canvas: HTMLCanvasElement, opts: Options): Stage {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL is not available");

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("The scene shader did not compile");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    aFit: at("aFit"), bFit: at("bFit"), aDim: at("aDim"), bDim: at("bDim"),
    pan: at("pan"), size: at("size"), t: at("t"), aZoom: at("aZoom"), bZoom: at("bZoom"),
  };
  ["aPhoto", "aDepth", "bPhoto", "bDepth"].forEach((name, i) => gl.uniform1i(at(name), i));

  const small = Math.min(window.screen.width, window.screen.height) < 700;
  const layers = new Map<string, Layer | "loading">();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let alwaysNight = opts.alwaysNight;
  let target = 0;
  let stop = 0;
  let raf = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let gone = false;
  let ready = false;
  let dark: boolean | undefined;
  /** Drops in steps on slow graphics chips, so scrolling stays smooth. */
  let sharpness = 1;
  let slow = 0;

  const tall = () => width / height < 0.9;
  const shotAt = (i: number) => (i === 0 && alwaysNight ? NIGHT : SHOTS[i]);
  const fileOf = (s: Shot, depth: boolean) => {
    const up = s.upright && tall() ? "-tall" : "";
    return depth ? `${s.depth ?? s.name}${up}-depth` : `${s.name}${up}${small && !up ? "-small" : ""}`;
  };

  async function picture(file: string) {
    const img = new Image();
    img.src = `/images/landing/${file}.webp`;
    await img.decode();
    return img;
  }
  function texture(img: HTMLImageElement) {
    const tex = gl!.createTexture();
    gl!.activeTexture(gl!.TEXTURE4);
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, img);
    for (const [k, v] of [[gl!.TEXTURE_MIN_FILTER, gl!.LINEAR], [gl!.TEXTURE_MAG_FILTER, gl!.LINEAR], [gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE], [gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE]])
      gl!.texParameteri(gl!.TEXTURE_2D, k, v);
    return tex;
  }
  /** Returns the layer, or starts loading it. */
  function layer(i: number): Layer | undefined {
    const shot = shotAt(i);
    const key = fileOf(shot, false);
    const have = layers.get(key);
    if (have) return have === "loading" ? undefined : have;
    layers.set(key, "loading");
    void Promise.all([picture(key), picture(fileOf(shot, true))]).then(
      ([photo, depth]) => {
        if (gone) return;
        layers.set(key, { photo: texture(photo), depth: texture(depth), ratio: photo.naturalWidth / photo.naturalHeight });
        wake();
      },
      () => undefined, // A photo that fails to load leaves the previous one up.
    );
    return undefined;
  }

  /** Screen-to-photo mapping that covers the screen around the photo's focus. */
  function fit(shot: Shot, l: Layer): [number, number, number, number] {
    const band = tall() && !shot.upright ? TALL_BAND : 1;
    const room = 0.93; // Spare edge for the camera to move into.
    const screen = width / (height * band);
    if (shot.upright) {
      // The building always shows whole. Its backdrop is plain, so the photo may
      // end inside the screen. Keep these numbers in step with .landing-still.
      if (!tall()) {
        const high = Math.max(room, (room * l.ratio) / screen);
        const across = (high * screen) / l.ratio;
        return [0.965 - across, 0.5 - high / 2, across, high];
      }
      const wide = (1.12 * screen) / l.ratio;
      return [wide <= room ? 0.5 - wide / 2 : 0.97 - wide, -0.197, wide, 1.12];
    }
    const w = room * Math.min(1, screen / l.ratio);
    const h = room * Math.min(1, l.ratio / screen);
    return [clamp(shot.focus[0] - w / 2, 0.035, 0.965 - w), clamp(shot.focus[1] - h / 2, 0.035, 0.965 - h), w, h / band];
  }

  function draw() {
    const i = Math.min(SHOTS.length - 2, Math.floor(stop));
    const f = stop - i;
    const t = ease(clamp((f - 0.24) / 0.52));
    let a = layer(i);
    let b = t > 0 || ready ? layer(i + 1) : undefined;
    if (ready && i > 0) layer(i - 1);
    let ia = i;
    let ib = i + 1;
    if (!a && !b) return;
    if (!a) [a, ia] = [b, ib];
    if (!b) [b, ib] = [a, ia];
    const A = shotAt(ia);
    const B = shotAt(ib);
    [a!.photo, a!.depth, b!.photo, b!.depth].forEach((tex, n) => {
      gl!.activeTexture(gl!.TEXTURE0 + n);
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
    });
    gl!.uniform4f(u.aFit, ...fit(A, a!));
    gl!.uniform4f(u.bFit, ...fit(B, b!));
    const fade = (s: Shot) => (tall() && !s.upright ? 1 : 0);
    gl!.uniform2f(u.aDim, A.dim ?? 0, fade(A));
    gl!.uniform2f(u.bDim, B.dim ?? 0, fade(B));
    // The camera drifts sideways across each stop and dollies in to leave it.
    const drift = opts.still ? 0 : f < 0.5 ? f : f - 1;
    gl!.uniform2f(u.pan, pointer.sx * 0.028 + drift * 0.05, pointer.sy * 0.018);
    gl!.uniform1f(u.aZoom, opts.still || ia !== i ? 0 : f * 0.2);
    gl!.uniform1f(u.bZoom, opts.still || ib !== i + 1 ? 0 : (f - 1) * 0.12);
    gl!.uniform1f(u.t, t);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    const nowDark = alwaysNight || stop > 0.5;
    if (nowDark !== dark) opts.onDark((dark = nowDark));
    if (!ready) {
      ready = true;
      opts.onReady();
      wake();
    }
  }

  function frame(now: number) {
    raf = 0;
    const k = 1 - Math.exp(-Math.min(0.05, (now - last) / 1000) * 7);
    const ms = now - last;
    if (ready && ms < 250) slow = clamp(slow + (ms > 24 ? 1 : -0.5), 0, 12);
    if (slow === 12 && sharpness > 0.6) {
      sharpness -= 0.2;
      slow = 0;
      resize();
    }
    last = now;
    if (opts.still) stop = Math.round(target);
    else {
      stop += (target - stop) * k;
      pointer.sx += (pointer.x - pointer.sx) * k * 0.7;
      pointer.sy += (pointer.y - pointer.sy) * k * 0.7;
    }
    draw();
    // Nothing moving, nothing drawn: the page rests when the reader does.
    if (!opts.still && Math.abs(target - stop) + Math.abs(pointer.x - pointer.sx) + Math.abs(pointer.y - pointer.sy) > 0.002) wake();
  }
  function wake() {
    if (!raf && !gone && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const resize = () => {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio, 1.5, 2200 / Math.max(width, height)) * sharpness;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, width, height);
    wake();
  };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    wake();
  };

  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  document.addEventListener("visibilitychange", wake);
  if (!opts.still) window.addEventListener("pointermove", onPointer, { passive: true });
  resize();

  return {
    go(next) {
      target = clamp(next, 0, SHOTS.length - 1);
      if (!ready) stop = target;
      wake();
    },
    setAlwaysNight(on) {
      alwaysNight = on;
      wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      watcher.disconnect();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pointermove", onPointer);
      for (const l of layers.values()) {
        if (l === "loading") continue;
        gl.deleteTexture(l.photo);
        gl.deleteTexture(l.depth);
      }
      gl.deleteProgram(program);
    },
  };
}
