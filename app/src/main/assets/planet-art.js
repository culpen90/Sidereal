// Analytic ellipsoid and ring intersections keep the horizon smooth at every zoom.
const surfaceNames = new Set([
  'saturn',
  'jupiter',
  'earth',
  'venus',
  'mars',
  'neptune',
  'uranus',
  'mercury',
  'moon',
  'io',
  'europa',
  'ganymede',
  'callisto',
]);
const genericSurface = {
  star: 'star',
  gas: 'jupiter',
  ice: 'uranus',
  moon: 'moon',
  comet: 'stone',
  asteroid: 'stone',
};
const maps = new Map();
const fallbackMap = { data: new Uint8ClampedArray([175, 167, 154, 255]), width: 1, height: 1 };
const portraits = new Map();
const currentPortrait = new WeakMap();
const light = [-0.761, 0.425, 0.491];
export let artVersion = 0;

function loadMap(name) {
  if (maps.has(name)) {
    const map = maps.get(name);
    map.lastUsed = performance.now();
    return map;
  }
  if (maps.size >= 5) {
    const older = [...maps.entries()]
      .filter(([key]) => key !== 'rings')
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    if (older) {
      const [key, entry] = older;
      if (entry.texture && shared) shared.gl.deleteTexture(entry.texture);
      maps.delete(key);
    }
  }
  const map = {
    image: new Image(),
    ready: false,
    pixels: null,
    texture: null,
    lastUsed: performance.now(),
  };
  maps.set(name, map);
  map.image.onload = () => {
    map.ready = true;
    artVersion++;
  };
  map.image.src = new URL(
    './surfaces/' + name + (name === 'rings' ? '.png' : '.jpg'),
    import.meta.url,
  ).href;
  return map;
}

// Start the initial view loading before the first animation frame.
loadMap('saturn');
loadMap('rings');

function hexRgb(hex) {
  const value = parseInt(String(hex).replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((x) => x / 255);
}

export function styleFor(body) {
  const id = body.id;
  const preset = surfaceNames.has(id);
  const surface = preset ? id : genericSurface[body.type] || 'stone';
  const tinted = !preset && id !== 'sun' && Boolean(body.color);
  const tint = tinted ? hexRgb(body.color) : [1, 1, 1];
  const tintLevel = Math.max(...tint, 0.02);
  const scales = tint.map((value) => 0.24 + (0.76 * value) / tintLevel);
  const rings = surface === 'saturn';
  let flatten = 1;
  if (rings) flatten = 0.902;
  else if (surface === 'jupiter') flatten = 0.935;
  else if (body.type === 'ice') flatten = 0.972;
  return {
    surface,
    rings,
    flatten,
    star: surface === 'star',
    roll: rings ? 0.26 : surface === 'uranus' ? 1.24 : surface === 'earth' ? -0.28 : 0.1,
    tilt: rings ? 0.305 : 0.18,
    tint: scales,
    atmosphere:
      surface === 'earth'
        ? [0.17, 0.45, 0.82]
        : body.type === 'gas' || body.type === 'ice' || surface === 'venus'
          ? [0.15, 0.14, 0.115]
          : [0, 0, 0],
  };
}

const vertex = `
attribute vec2 pos;
void main() { gl_Position = vec4(pos, 0., 1.); }
`;
const fragment = `
precision highp float;
uniform vec2 size;
uniform float radius;
uniform vec2 pitch;
uniform vec2 roll;
uniform vec3 tint;
uniform vec3 air;
uniform float spin;
uniform float polarRatio;
uniform int ringed;
uniform int star;
uniform sampler2D surface;
uniform sampler2D rings;
const vec3 sun = vec3(-.761,.425,.491);
vec3 local(vec3 p) {
    float y = -roll.y * p.x + roll.x * p.y;
    return vec3(roll.x*p.x + roll.y*p.y, pitch.x*y + pitch.y*p.z, -pitch.y*y + pitch.x*p.z);
}
vec3 roundSpace(vec3 p) { return p * vec3(1., 1./polarRatio, 1.); }
vec2 roots(vec3 o, vec3 d) {
    vec3 q = roundSpace(o);
    vec3 v = roundSpace(d);
    float a = dot(v,v);
    float b = dot(q,v);
    float h = b*b - a*(dot(q,q)-1.);
    return vec2(-b/a, h/a/a);
}
vec4 ringSample(float r) {
    float u = (r-1.23)/(2.30-1.23);
    if (u < 0. || u > 1.) return vec4(0.);
    return texture2D(rings,vec2(u,.5));
}
void main() {
    vec2 uv = (gl_FragCoord.xy - size*.5) / radius;
    vec3 o = local(vec3(uv,5.));
    vec3 d = local(vec3(0.,0.,-1.));
    vec3 l = local(sun);
    vec2 hit = roots(o,d);
    float edge = 1. / radius;
    float atmosphereStrength = dot(air, vec3(1.));
    vec4 globe = vec4(0.);
    float globeT = 999.;
    if (hit.y > -3. * edge) {
        globeT = hit.x - sqrt(max(hit.y,0.));
        vec3 p = o + globeT*d;
        vec3 n = normalize(p * vec3(1.,1./(polarRatio*polarRatio),1.));
        vec3 sph = normalize(roundSpace(p));
        float lon = atan(sph.x,sph.z) + spin;
        vec2 sphereUv = vec2(fract(.5 + lon/6.2831853), .5 - asin(clamp(sph.y,-1.,1.))/3.14159265);
        vec3 albedo = texture2D(surface,sphereUv).rgb*tint;
        float cosine = dot(n,l);
        float lightness = .081 + .959 * pow(max(cosine,0.),.70) + .025 * pow(max(dot(n,-d),0.),.65);
        if (star == 1) {
            lightness = .72 + .34 * pow(max(dot(n,-d),0.),.52);
        } else if (ringed == 1 && abs(l.y) > .001) {
            float crossing = -p.y/l.y;
            if (crossing > .002) {
                float ringShadow = ringSample(length((p + l*crossing).xz)).a;
                lightness *= 1. - .84*ringShadow;
            }
        }
        float limb = pow(1.-max(dot(n,-d),0.),4.);
        vec3 color = albedo*lightness + air*limb*(.06 + .48*max(cosine+.1,0.));
        float coverage = smoothstep(-edge,edge,hit.y);
        globe = vec4(color, coverage);
        if (coverage == 0.) globeT = 999.;
    }
    vec4 ring = vec4(0.);
    float ringT = 999.;
    if (ringed == 1 && abs(d.y) > .0003) {
        ringT = -o.y / d.y;
        vec3 p = o + ringT*d;
        ring = ringSample(length(p.xz));
        if (ring.a > 0.) {
            vec2 shadow = roots(p,l);
            float penumbra = smoothstep(-.010,.020,shadow.y) * step(.0,shadow.x);
            float lighting = (.79 + .15 * abs(l.y)) * (1. - .84*penumbra);
            ring.rgb *= lighting;
        }
    }
    vec4 front = globeT <= ringT ? globe : ring;
    vec4 back = globeT <= ringT ? ring : globe;
    float alpha = front.a + (1.-front.a)*back.a;
    vec3 rgb = front.rgb*front.a + (1.-front.a)*back.rgb*back.a;
    if (alpha < .999 && atmosphereStrength > 0.) {
        float glow = exp(-max(-hit.y,0.)*120.)*.11*(1.-alpha);
        rgb += air * glow;
        alpha += glow;
    }
    gl_FragColor = vec4(rgb,alpha);
}
`;

let shared;
function gpu() {
  if (shared !== undefined) return shared;
  shared = null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', {
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    alpha: true,
  });
  if (!gl) return null;
  try {
    const makeShader = (type, code) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, makeShader(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, makeShader(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const uniforms = {};
    for (const name of [
      'size',
      'radius',
      'pitch',
      'roll',
      'tint',
      'air',
      'spin',
      'polarRatio',
      'ringed',
      'star',
      'surface',
      'rings',
    ]) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'pos');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(uniforms.surface, 0);
    gl.uniform1i(uniforms.rings, 1);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      shared = null;
      artVersion++;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      shared = undefined;
      for (const map of maps.values()) map.texture = null;
      artVersion++;
    });
    shared = { canvas, gl, u: uniforms };
  } catch (error) {
    console.warn('Using the software planet renderer.', error.message);
  }
  return shared;
}

function bindMap(gl, map, unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  if (!map.texture) {
    map.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map.image);
    const canMip =
      (map.image.width & (map.image.width - 1)) === 0 &&
      (map.image.height & (map.image.height - 1)) === 0;
    if (canMip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      canMip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  } else gl.bindTexture(gl.TEXTURE_2D, map.texture);
}

function drawGpu(renderer, target, maps, style, view) {
  const { canvas, gl, u } = renderer;
  if (canvas.width !== target.width || canvas.height !== target.height) {
    canvas.width = target.width;
    canvas.height = target.height;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  bindMap(gl, maps.surface, 0);
  bindMap(gl, maps.rings, 1);
  gl.uniform2f(u.size, canvas.width, canvas.height);
  gl.uniform1f(u.radius, view.radius);
  gl.uniform2f(u.pitch, Math.cos(view.tilt), Math.sin(view.tilt));
  gl.uniform2f(u.roll, Math.cos(view.roll), Math.sin(view.roll));
  gl.uniform1f(u.spin, view.spin);
  gl.uniform1f(u.polarRatio, style.flatten);
  gl.uniform1i(u.ringed, Number(style.rings));
  gl.uniform1i(u.star, Number(style.star));
  gl.uniform3fv(u.air, style.atmosphere);
  gl.uniform3fv(u.tint, style.tint);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const ctx = target.getContext('2d');
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(canvas, 0, 0);
}

function mapPixels(map) {
  if (!map.ready) return fallbackMap;
  if (map.pixels) return map.pixels;
  const canvas = document.createElement('canvas');
  canvas.width = map.image.naturalWidth;
  canvas.height = map.image.naturalHeight;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(map.image, 0, 0);
    map.pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch (_) {
    map.pixels = fallbackMap;
  }
  return map.pixels;
}

// The software renderer shares the camera, textures, ellipsoid and light model with the GPU.
function drawSoftware(target, assets, style, view) {
  const ctx = target.getContext('2d');
  const image = ctx.createImageData(target.width, target.height);
  const surface = mapPixels(assets.surface),
    rings = mapPixels(assets.rings);
  const ct = Math.cos(view.tilt),
    st = Math.sin(view.tilt);
  const cr = Math.cos(view.roll),
    sr = Math.sin(view.roll);
  const lx = cr * light[0] + sr * light[1];
  const ly0 = -sr * light[0] + cr * light[1];
  const ly = ct * ly0 + st * light[2],
    lz = -st * ly0 + ct * light[2];
  const f2 = 1 / style.flatten ** 2,
    a = st * st * f2 + ct * ct;
  const shadowA = lx * lx + ly * ly * f2 + lz * lz;
  const ringIndex = (r) =>
    Math.min(rings.width - 1, Math.max(0, Math.floor(((r - 1.23) / 1.07) * rings.width))) * 4;
  for (let row = 0; row < image.height; row++) {
    const py = (image.height * 0.5 - row - 0.5) / view.radius;
    for (let col = 0; col < image.width; col++) {
      const px = (col + 0.5 - image.width * 0.5) / view.radius;
      const x = px * cr + py * sr,
        y0 = -px * sr + py * cr;
      const b = y0 * ct * st * (f2 - 1);
      const c = x * x + y0 * y0 * (ct * ct * f2 + st * st) - 1;
      const disc = b * b - a * c;
      let frontZ = -Infinity;
      const offset = (row * image.width + col) * 4;
      if (disc >= 0) {
        frontZ = (-b + Math.sqrt(disc)) / a;
        const y = ct * y0 + st * frontZ,
          z = -st * y0 + ct * frontZ;
        const ny = y * f2;
        const norm = Math.sqrt(x * x + ny * ny + z * z);
        const cosine = (x * lx + ny * ly + z * lz) / norm;
        const facing = Math.max(0, (ny * st + z * ct) / norm);
        let shade = style.star
          ? 0.72 + 0.34 * Math.sqrt(facing)
          : 0.081 + 0.959 * Math.pow(Math.max(0, cosine), 0.7) + 0.025 * Math.sqrt(facing);
        if (style.rings && Math.abs(ly) > 0.001 && -y / ly > 0.002) {
          const radius = Math.hypot(x - (y * lx) / ly, z - (y * lz) / ly);
          if (radius > 1.23 && radius < 2.3)
            shade *= 1 - (0.84 * rings.data[ringIndex(radius) + 3]) / 255;
        }
        const u = (0.5 + (Math.atan2(x, z) + view.spin) / (Math.PI * 2)) % 1;
        const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, y / style.flatten))) / Math.PI;
        const texel =
          (Math.min(surface.height - 1, Math.floor(v * surface.height)) * surface.width +
            Math.floor(((u + 1) % 1) * surface.width)) *
          4;
        const limb = Math.pow(1 - facing, 4) * (0.06 + 0.48 * Math.max(0, cosine + 0.1)) * 255;
        for (let i = 0; i < 3; i++)
          image.data[offset + i] =
            surface.data[texel + i] * style.tint[i] * shade + style.atmosphere[i] * limb;
        image.data[offset + 3] = 255;
      }
      if (!style.rings || Math.abs(st) < 0.0003) continue;
      const planeZ = (-ct * y0) / st;
      if (planeZ < frontZ) continue;
      const z = -st * y0 + ct * planeZ;
      const r = Math.hypot(x, z);
      if (r <= 1.23 || r >= 2.3) continue;
      const idx = ringIndex(r);
      const ringAlpha = rings.data[idx + 3] / 255;
      const shadowB = x * lx + z * lz;
      const shadow = shadowB < 0 && shadowB * shadowB > shadowA * (x * x + z * z - 1);
      const shade = (0.79 + 0.15 * Math.abs(ly)) * (shadow ? 0.16 : 1);
      const backAlpha = (image.data[offset + 3] / 255) * (1 - ringAlpha);
      const total = ringAlpha + backAlpha;
      if (total <= 0) continue;
      for (let i = 0; i < 3; i++)
        image.data[offset + i] =
          (rings.data[idx + i] * shade * ringAlpha + image.data[offset + i] * backAlpha) / total;
      image.data[offset + 3] = total * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function rasterize(target, style, view) {
  const assets = { surface: loadMap(style.surface), rings: loadMap('rings') };
  const renderer = gpu();
  if (renderer && assets.surface.ready && assets.rings.ready) {
    drawGpu(renderer, target, assets, style, view);
  } else {
    drawSoftware(target, assets, style, view);
  }
}
export function hasGpu() {
  return !!gpu();
}

function portrait(surface) {
  if (!portraits.has(surface)) {
    const image = new Image();
    image.src = new URL('./surfaces/portraits/' + surface + '.png', import.meta.url).href;
    portraits.set(surface, image);
  }
  return portraits.get(surface);
}

export function paintThumbnail(canvas, body, { pixelSize, onPaint } = {}) {
  const style = styleFor(body);
  const image = portrait(style.surface);
  const rect = canvas.getBoundingClientRect();
  const size = Math.min(
    160,
    Math.max(40, pixelSize ?? Math.round((rect.width || 42) * Math.min(2, devicePixelRatio || 1))),
  );
  canvas.width = canvas.height = size;
  const identity = body.id + body.color + style.surface;
  currentPortrait.set(canvas, identity);
  const draw = () => {
    if (currentPortrait.get(canvas) !== identity) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, 0, 0, size, size);
    if (style.tint.some((channel) => channel < 0.99)) {
      const imageData = ctx.getImageData(0, 0, size, size);
      for (let pixel = 0; pixel < imageData.data.length; pixel += 4) {
        imageData.data[pixel] *= style.tint[0];
        imageData.data[pixel + 1] *= style.tint[1];
        imageData.data[pixel + 2] *= style.tint[2];
      }
      ctx.putImageData(imageData, 0, 0);
    }
    onPaint?.();
  };
  if (image.complete && image.naturalWidth) draw();
  else image.addEventListener('load', draw, { once: true });
}
