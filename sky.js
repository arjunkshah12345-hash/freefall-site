// Volumetric clouds, ray marched through a tiling 3D noise texture that is generated here at load.
// Units are kilometres. The page decides where the camera is; this file only draws it.
const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const SKY = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D N; uniform sampler2D prev;
uniform vec2 res; uniform float time, alt, pitch, gold, fog, blend, frame, travel;
out vec4 o;

const float LO = 1.35, HI = 2.75;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }

float density(vec3 p, bool fine){
  float h = (p.y - LO) / (HI - LO);
  if (h <= 0. || h >= 1.) return 0.;
  vec3 q = p + vec3(time * .012, 0., time * .004);
  float big = texture(N, q * vec3(.12, .17, .12)).r;
  float cover = texture(N, vec3(q.x * .034, .37, q.z * .034)).r;
  // Flat bottoms, and tops that climb as high as the weather under them allows.
  float c = smoothstep(.34, .62, cover + .10 * smoothstep(3., 3.9, alt)), top = .22 + .78 * c;
  float shape = smoothstep(0., .07, h) * (1. - smoothstep(top * .35, top, h));
  float d = big * (.35 + .65 * shape) * step(.0001, shape) - mix(.46, .0, c) + .10 * smoothstep(3., 3.9, alt) - (1. - shape) * .12;
  if (d <= 0.) return 0.;
  if (fine) {
    vec2 e = texture(N, q * .42).rg;
    d -= (1. - e.g) * .25 * (1. - .4 * h) + (1. - texture(N, q * 1.35).g) * .12;
  }
  return clamp(d * 3.2, 0., 1.);
}

vec3 skyColor(vec3 rd, vec3 sun){
  float y = max(rd.y, 0.);
  float high = clamp(alt / 4., 0., 1.);
  vec3 dayTop = mix(vec3(.10, .36, .80), vec3(.015, .13, .44), high);
  vec3 dayLow = mix(vec3(.62, .80, .95), vec3(.52, .76, .97), high);
  vec3 topC = mix(dayTop, vec3(.10, .11, .33), gold);
  vec3 lowC = mix(dayLow, vec3(.93, .43, .25), gold);
  vec3 c = mix(lowC, topC, pow(smoothstep(0., .62, y), .62));
  c = mix(c, vec3(.62, .24, .36), gold * .6 * exp(-pow((y - .17) * 7., 2.)));
  float s = max(dot(rd, sun), 0.);
  vec3 sc = mix(vec3(1., .96, .86), vec3(1., .66, .34), gold);
  c += sc * (pow(s, 900.) * 3. + pow(s, 60.) * .18 + pow(s, 7.) * .13);
  return c;
}

vec3 ground(vec3 ro, vec3 rd, float t, vec3 haze){
  vec2 g = ro.xz + rd.xz * t;
  float a = .42; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 u = R * g * 1.5;
  u.x += (vnoise(u * .35) - .5) * 1.4; u.y += (vnoise(u.yx * .3 + 7.) - .5) * 1.4;
  float row = floor(u.y); u.x += hash(vec2(row, 3.)) * 5.; u.x *= .55 + hash(vec2(row, 9.)) * .6;
  vec2 id = floor(u), f = fract(u);
  float k = hash(id), px = t * 2.6 / res.y;
  vec3 c = mix(vec3(.27, .41, .22), vec3(.45, .55, .29), k);
  c = mix(c, vec3(.70, .65, .41), .85 * step(.84, hash(id + 5.)));
  c = mix(c, vec3(.20, .33, .21), step(.80, hash(id + 11.)));
  // Crop rows fade out before they can shimmer.
  float rows = sin((hash(id + 2.) > .5 ? f.x : f.y) * 190.);
  c *= 1. + .07 * rows * exp(-px * 60.);
  c *= .84 + .32 * vnoise(g * 26.) * exp(-px * 8.) + .12 * vnoise(g * 2.);
  vec2 e = min(f, 1. - f); float hedge = smoothstep(.035 + px, .012, min(e.x, e.y));
  c = mix(c, vec3(.12, .23, .12), hedge * .8 * exp(-px * 6.));
  c = mix(c, c * vec3(1.25, .82, .62) + vec3(.07, .02, .0), gold);
  // Cloud shadows
  float sh = texture(N, vec3((g.x + time * .012) * .034, .37, g.y * .034)).r;
  c *= 1. - .28 * smoothstep(.5, .68, sh);
  return mix(c, haze, 1. - exp(-t * .10));
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2. - res) / min(res.y, res.x * 1.35);
  float cp = cos(pitch), sp = sin(pitch);
  vec3 rd = normalize(vec3(uv.x, uv.y, 1.55));
  rd = vec3(rd.x, rd.y * cp + rd.z * sp, rd.z * cp - rd.y * sp);
  vec3 ro = vec3(3.2 + travel * .25, alt, travel);
  vec3 sun = normalize(mix(vec3(.52, .62, .60), vec3(.64, .135, .75), gold));
  vec3 sunC = mix(vec3(1., .965, .90) * 1.12, vec3(1., .60, .34) * 1.25, gold);
  vec3 haze = skyColor(normalize(vec3(rd.x, .015, rd.z)), sun);

  vec3 col; float tEnd = 60.;
  if (rd.y < -.0005) {
    float t = -ro.y / rd.y;
    col = ground(ro, rd, t, haze); tEnd = min(tEnd, t);
  } else {
    col = skyColor(rd, sun);
    float az = atan(rd.x, rd.z), low = smoothstep(1.6, .2, alt);
    float r1 = (.030 + .040 * vnoise(vec2(az * 5., 1.)) + .012 * vnoise(vec2(az * 19., 4.))) * low;
    float r2 = (.010 + .030 * vnoise(vec2(az * 7., 8.)) + .006 * vnoise(vec2(az * 40., 6.))) * low;
    float w = 1.6 / res.y;
    col = mix(col, mix(haze, mix(vec3(.30, .48, .66), vec3(.42, .25, .36), gold), .55), smoothstep(w, -w, rd.y - r1) * low);
    col = mix(col, mix(haze, mix(vec3(.20, .38, .40), vec3(.28, .18, .26), gold), .78), smoothstep(w, -w, rd.y - r2) * low);
  }

  float a = (LO - ro.y) / rd.y, b = (HI - ro.y) / rd.y;
  float t0 = max(min(a, b), 0.), t1 = min(max(a, b), tEnd);
  float T = 1.; vec3 L = vec3(0.); float depth = 0., wsum = 0.;
  if (t1 > t0 && t0 < 45.) {
    t1 = min(t1, t0 + 32.);
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(frame, 32.), vec2(.06711056, .00583715))));
    float mu = dot(rd, sun);
    float phase = mix(.92, 1.7, pow(max(mu, 0.), 5.)) + .16 * max(-mu, 0.);
    float t = t0 + n * (.045 + t0 * .021) * 1.7;
    for (int i = 0; i < 76; i++) {
      if (t > t1 || T < .015) break;
      float dt = .045 + t * .021;
      vec3 p = ro + rd * t;
      float d = density(p, false);
      if (d <= 0.) { t += dt * 1.7; continue; }
      d = density(p, t < 14.);
      if (d > 0.) {
        float s = 0.;
        s += density(p + sun * .07, true) * .07;
        s += density(p + sun * .19, false) * .13;
        s += density(p + sun * .42, false) * .26;
        s += density(p + sun * .85, false) * .42;
        float h = (p.y - LO) / (HI - LO);
        float lit = exp(-s * 4.2) * .72 + exp(-s * .9) * .28;
        float powder = 1. - .28 * exp(-d * 7.);
        vec3 amb = mix(mix(vec3(.52, .65, .84), vec3(.84, .92, 1.), h), mix(vec3(.36, .27, .42), vec3(.66, .48, .62), h), gold);
        vec3 c = sunC * lit * phase * powder * .80 + amb * .50;
        float A = 1. - exp(-d * dt * 11.);
        L += T * A * c; depth += T * A * t; wsum += T * A; T *= 1. - A;
      }
      t += dt;
    }
    if (wsum > 0.) L = mix(L, haze * wsum, 1. - exp(-depth / wsum * .052));
  }
  col = col * T + L;
  col = mix(col, mix(vec3(.955, .972, .992), vec3(1., .905, .845), gold), fog);
  col = mix(col, texelFetch(prev, ivec2(gl_FragCoord.xy), 0).rgb, blend);
  o = vec4(clamp(col, 0., 1.), 1.);
}`;

const COPY = `#version 300 es
precision highp float; uniform sampler2D prev; uniform vec2 res; out vec4 o;
void main(){ vec2 uv = gl_FragCoord.xy / res; vec3 c = texture(prev, uv).rgb;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  o = vec4(c, 1.); }`;

// Letters as cloud: a distance field of the words, inflated into 3D, roughened by the same noise and lit by the same sun.
// Lengths are in em, so a puff is the same size relative to a letter on every screen.
const LETTERS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D N; uniform sampler2D mask;
uniform vec2 res, size, wind; uniform float time, gold, gone, gust, seed;
out vec4 o;
float body(vec3 p, bool fine){
  vec2 uv = p.xy / size;
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 0.;
  float d = (texture(mask, uv).r - .5) * .6;
  vec3 q = p + vec3(time * .012, -time * .004, seed);
  float n = texture(N, q * .50).g;
  float m = fine ? texture(N, q * 1.7 + .3).g : .5;
  vec2 v = p.xy - wind;
  float loss = gone + gust * exp(-dot(v, v) * 5.);
  d += (n - .44) * (.21 + loss * .5) + (m - .5) * (.065 + loss * .12) - loss * .42;
  if (d <= 0.) return 0.;
  return (.20 * sqrt(min(d / .10, 1.35)) - abs(p.z)) * smoothstep(0., .06, d);
}
void main(){
  vec2 uv = gl_FragCoord.xy / res;
  if (texture(mask, uv).r < .22 && gone < .02) { o = vec4(0.); return; }
  vec3 sun = normalize(mix(vec3(.45, .78, .52), vec3(.62, .30, .30), gold));
  vec3 sunC = mix(vec3(1., .985, .95), vec3(1., .84, .66), gold);
  vec3 low = mix(vec3(.50, .64, .86), vec3(.62, .38, .50), gold), high = mix(vec3(.90, .95, 1.), vec3(.98, .72, .66), gold);
  vec3 rd = normalize(vec3((uv - .5) * vec2(.35, .2), -1.));
  vec3 p = vec3(uv * size, .25) - rd * 0.;
  float T = 1., n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec3 L = vec3(0.); const float dz = .5 / 26.;
  p += rd * dz * n;
  for (int i = 0; i < 26; i++) {
    float f = body(p, true);
    if (f > 0.) {
      float den = min(f * 7., 1.);
      float s = max(body(p + sun * .045, true), 0.) * .05 + max(body(p + sun * .12, false), 0.) * .09 + max(body(p + sun * .24, false), 0.) * .13;
      float lit = exp(-s * 95.) * .72 + exp(-s * 20.) * .28;
      float up = clamp(.5 + p.z * 1.6 + (texture(mask, (p.xy + vec2(0., .07)) / size).r < texture(mask, (p.xy - vec2(0., .07)) / size).r ? .22 : -.12), 0., 1.);
      vec3 c = sunC * lit * mix(.62, .78, gold) + mix(low, high, up) * .50;
      float A = 1. - exp(-den * dz * 55.);
      L += T * A * c; T *= 1. - A;
      if (T < .02) break;
    }
    p += rd * dz;
  }
  o = vec4(min(L, vec3(1.)), 1. - T) * (1. - smoothstep(.45, .85, gone));
}`;
const PASTE = `#version 300 es
precision highp float; uniform sampler2D prev; uniform vec2 res, at; out vec4 o;
void main(){ o = texture(prev, (gl_FragCoord.xy - at) / res); }`;

/** Distance to the edge of the words in `el`, inside positive, as one byte per texel. */
function wordField(el) {
  const css = getComputedStyle(el), em = parseFloat(css.fontSize), box = el.getBoundingClientRect(), pad = em * 0.34;
  const W = box.width + pad * 2, H = box.height + pad * 2, k = Math.min(1100 / W, 88 / em);
  const w = Math.ceil(W * k), h = Math.ceil(H * k), c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.scale(k, k); ctx.font = `900 expanded ${em}px Archivo, sans-serif`;
  const up = ctx.measureText("H").fontBoundingBoxAscent;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
  for (let t; (t = walk.nextNode()); ) for (let i = 0; i < t.length; i++) {
    r.setStart(t, i); r.setEnd(t, i + 1);
    const b = r.getBoundingClientRect();
    if (b.width && t.data[i].trim()) ctx.fillText(t.data[i], b.left - box.left + pad, b.top - box.top + pad + up);
  }
  const px = ctx.getImageData(0, 0, w, h).data, FAR = 1e9;
  const edt = (inside) => {
    const g = new Float64Array(w * h).map((_, i) => (px[i * 4 + 3] > 127) === inside ? FAR : 0), n = Math.max(w, h);
    const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const line = (start, step, len) => {
      for (let i = 0; i < len; i++) f[i] = g[start + i * step];
      let j = 0; v[0] = 0; z[0] = -FAR * 4; z[1] = FAR * 4;
      for (let q = 1; q < len; q++) {
        let s;
        while ((s = (f[q] + q * q - f[v[j]] - v[j] * v[j]) / (2 * q - 2 * v[j])) <= z[j]) j--;
        v[++j] = q; z[j] = s; z[j + 1] = FAR * 4;
      }
      j = 0;
      for (let q = 0; q < len; q++) { while (z[j + 1] < q) j++; g[start + q * step] = (q - v[j]) ** 2 + f[v[j]]; }
    };
    for (let x = 0; x < w; x++) line(x, w, h);
    for (let y = 0; y < h; y++) line(y * w, 1, w);
    return g;
  };
  const a = edt(true), b = edt(false), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = (Math.sqrt(a[i]) - Math.sqrt(b[i])) / (k * em);
    out[(h - 1 - y) * w + x] = Math.max(0, Math.min(255, (0.5 + d / 0.6) * 255));
  }
  return { data: out, w, h, em, pad, W, H };
}

function noiseVolume(n) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = new Uint8Array(n * n * n * 2);
  const worley = (cells) => {
    const pts = new Float32Array(cells ** 3 * 3).map(rnd), v = new Float32Array(n ** 3);
    let i = 0;
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells, fy = (y / n) * cells, fz = (z / n) * cells;
      const cx = fx | 0, cy = fy | 0, cz = fz | 0;
      let best = 9;
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) {
        const gx = cx + l, gy = cy + j, gz = cz + k;
        const q = (((gz + cells) % cells) * cells * cells + ((gy + cells) % cells) * cells + ((gx + cells) % cells)) * 3;
        const dx = gx + pts[q] - fx, dy = gy + pts[q + 1] - fy, dz = gz + pts[q + 2] - fz;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      v[i++] = 1 - Math.min(1, Math.sqrt(best));
    }
    return v;
  };
  const value = (cells) => {
    const g = new Float32Array(cells ** 3).map(rnd), v = new Float32Array(n ** 3), s = (t) => t * t * (3 - 2 * t);
    const at = (x, y, z) => g[(z % cells) * cells * cells + (y % cells) * cells + (x % cells)];
    let i = 0;
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells, fy = (y / n) * cells, fz = (z / n) * cells, X = fx | 0, Y = fy | 0, Z = fz | 0;
      const a = s(fx - X), b = s(fy - Y), c = s(fz - Z), m = (p, q, t) => p + (q - p) * t;
      v[i++] = m(m(m(at(X, Y, Z), at(X + 1, Y, Z), a), m(at(X, Y + 1, Z), at(X + 1, Y + 1, Z), a), b),
        m(m(at(X, Y, Z + 1), at(X + 1, Y, Z + 1), a), m(at(X, Y + 1, Z + 1), at(X + 1, Y + 1, Z + 1), a), b), c);
    }
    return v;
  };
  const w = [4, 8, 14].map(worley), p = [4, 8, 16].map(value);
  for (let i = 0; i < n ** 3; i++) {
    const puff = w[0][i] * 0.62 + w[1][i] * 0.26 + w[2][i] * 0.12;
    const soft = p[0][i] * 0.55 + p[1][i] * 0.3 + p[2][i] * 0.15;
    out[i * 2] = 255 * Math.max(0, Math.min(1, (puff * 0.6 + soft * 0.4 - 0.22) * 1.65));
    out[i * 2 + 1] = 255 * Math.max(0, Math.min(1, w[1][i] * 0.6 + w[2][i] * 0.4));
  }
  return out;
}

export function createSky(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const program = (frag) => {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr, sh);
    }
    gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    const cache = {};
    return { pr, u: (name) => (cache[name] ??= gl.getUniformLocation(pr, name)) };
  };
  const sky = program(SKY), copy = program(COPY), cloud = program(LETTERS), paste = program(PASTE);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const N = 64;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, N, N, N, 0, gl.RG, gl.UNSIGNED_BYTE, noiseVolume(N));
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT);

  gl.activeTexture(gl.TEXTURE0);
  const targets = [0, 1].map(() => ({ tex: gl.createTexture(), fb: gl.createFramebuffer() }));
  let w = 0, h = 0, frame = 0, fresh = true;
  const size = (width, height) => {
    width = Math.max(2, Math.round(width)); height = Math.max(2, Math.round(height));
    if (width === w && height === h) return;
    w = width; h = height; fresh = true;
    for (const t of targets) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    }
  };
  return {
    size,
    /** `still` (0..1) is how much of the last frame to keep, which smooths grain when the camera is slow. */
    draw({ time, alt, pitch, gold, fog, travel, still }) {
      const from = targets[frame % 2], to = targets[(frame + 1) % 2];
      gl.useProgram(sky.pr);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, w, h);
      gl.uniform1i(sky.u("N"), 1); gl.uniform1i(sky.u("prev"), 0); gl.uniform2f(sky.u("res"), w, h);
      for (const [k, v] of Object.entries({ time, alt, pitch, gold, fog, travel, frame, blend: fresh ? 0 : still })) gl.uniform1f(sky.u(k), v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(copy.pr);
      gl.bindTexture(gl.TEXTURE_2D, to.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1i(copy.u("prev"), 0); gl.uniform2f(copy.u("res"), canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame++; fresh = false;
    },
    /** Turns an element's words into a cloud you can draw where that element sits. */
    letters(el, seed) {
      const mask = gl.createTexture(), tex = gl.createTexture(), fb = gl.createFramebuffer();
      let f = null, tw = 0, th = 0;
      const soft = () => { for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); };
      return {
        shape() {
          f = wordField(el);
          gl.bindTexture(gl.TEXTURE_2D, mask);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, f.w, f.h, 0, gl.RED, gl.UNSIGNED_BYTE, f.data); soft();
        },
        draw({ rect, sharp, time, gold, gone, gust, wind }) {
          if (!f || gone > 0.97) return;
          const d = canvas.width / innerWidth, w = Math.round(f.W * d * sharp), h = Math.round(f.H * d * sharp);
          if (w !== tw || h !== th) {
            tw = w; th = h;
            gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); soft();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          }
          const left = rect.left - f.pad, top = rect.top - f.pad;
          gl.useProgram(cloud.pr); gl.bindTexture(gl.TEXTURE_2D, mask); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h);
          gl.uniform1i(cloud.u("N"), 1); gl.uniform1i(cloud.u("mask"), 0); gl.uniform2f(cloud.u("res"), w, h); gl.uniform2f(cloud.u("size"), f.W / f.em, f.H / f.em);
          gl.uniform2f(cloud.u("wind"), (wind.x - left) / f.em, (top + f.H - wind.y) / f.em);
          for (const [k, v] of Object.entries({ time, gold, gone, gust, seed })) gl.uniform1f(cloud.u(k), v);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const x = Math.round(left * d), y = Math.round(canvas.height - (top + f.H) * d), W = Math.round(f.W * d), H = Math.round(f.H * d);
          gl.useProgram(paste.pr); gl.bindTexture(gl.TEXTURE_2D, tex); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(x, y, W, H);
          gl.uniform1i(paste.u("prev"), 0); gl.uniform2f(paste.u("res"), W, H); gl.uniform2f(paste.u("at"), x, y);
          gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND);
        },
      };
    },
    finish: () => gl.finish(),
  };
}
