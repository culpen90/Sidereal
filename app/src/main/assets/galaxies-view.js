// Point-spread functions reconstruct the stellar light field directly from tracer positions.
const vertex = `
attribute vec3 world;
attribute vec3 color;
attribute vec2 emission;
uniform vec3 center;
uniform vec4 basis;
uniform vec2 toClip;
uniform float sizeScale;
varying vec3 rgb;
varying float flux;
void main() {
    vec3 p=world-center;
    float x=p.x*basis.x+p.y*basis.y;
    float y=(-p.x*basis.y+p.y*basis.x)*basis.z+p.z*basis.w;
    gl_Position=vec4(x*toClip.x,y*toClip.y,0.,1.);
    gl_PointSize=clamp(emission.x*sizeScale,2.5,64.);
    rgb=color;
    flux=emission.y;
}`;
const fragment = `
precision mediump float;
varying vec3 rgb;
varying float flux;
uniform float exposure;
void main() {
    vec2 d=gl_PointCoord*2.-1.;
    float r=dot(d,d);
    if(r>1.) discard;
    float psf=.34*exp(-r*38.)+.105*exp(-r*4.5);
    gl_FragColor=vec4(rgb*flux*psf*exposure,1.);
}`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function gpu(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const shaders = [];
  const program = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
    shaders.push(shader);
  }
  gl.linkProgram(program);
  for (const shader of shaders) gl.deleteShader(shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const positions = gl.createBuffer(),
    bulbs = gl.createBuffer();
  const attribute = (buffer, name, n, stride, offset) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, n, gl.FLOAT, false, stride, offset);
  };
  attribute(positions, 'world', 3, 0, 0);
  attribute(bulbs, 'color', 3, 20, 0);
  attribute(bulbs, 'emission', 2, 20, 12);
  const uniforms = {};
  for (const key of ['center', 'basis', 'toClip', 'sizeScale', 'exposure'])
    uniforms[key] = gl.getUniformLocation(program, key);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
  return { gl, positions, bulbs, uniforms, program };
}

export class EncounterView {
  constructor(canvas, overlay) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.renderer = gpu(canvas);
    this.fallback = null;
    if (!this.renderer) this.useSoftware();
    canvas.addEventListener(
      'webglcontextlost',
      (this.loss = (event) => {
        event.preventDefault();
        this.useSoftware();
      }),
    );
    this.reset();
    this.pointers = new Map();
    this.listeners = [];
    const listen = (type, fn, options) => {
      overlay.addEventListener(type, fn, options);
      this.listeners.push([type, fn, options]);
    };
    listen('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      overlay.setPointerCapture(e.pointerId);
    });
    listen('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      if (this.pointers.size === 1) {
        this.yaw -= (e.clientX - prev[0]) * 0.008;
        this.elevation = clamp(this.elevation + (e.clientY - prev[1]) * 0.007, -1.52, 1.52);
      } else {
        const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
        if (before > 3) this.zoomBy(Math.hypot(e.clientX - other[0], e.clientY - other[1]) / before);
      }
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      this.dirty = true;
      this.onChange?.();
    });
    for (const e of ['pointerup', 'pointercancel', 'lostpointercapture'])
      listen(e, (event) => this.pointers.delete(event.pointerId));
    listen(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(-clamp(e.deltaY, -160, 160) * 0.0025));
      },
      { passive: false },
    );
  }
  useSoftware() {
    this.renderer = null;
    // A separate canvas also handles a GPU context lost during a running encounter.
    if (!this.fallback) {
      this.softCanvas = document.createElement('canvas');
      this.softCanvas.className = 'gal-field';
      this.canvas.after(this.softCanvas);
      this.fallback = this.softCanvas.getContext('2d', { alpha: false });
      this.canvas.hidden = true;
    }
    this.dirty = true;
    this.onChange?.();
  }
  reset() {
    this.yaw = -0.23;
    this.elevation = 0.6;
    this.zoom = 1;
    this.dirty = true;
  }
  zoomBy(factor) {
    if (factor > 0) {
      this.zoom = clamp(this.zoom * factor, 0.35, 7);
      this.dirty = true;
      this.onChange?.();
    }
  }
  destroy() {
    for (const args of this.listeners) this.overlay.removeEventListener(...args);
    this.canvas.removeEventListener('webglcontextlost', this.loss);
    if (this.renderer) {
      const { gl, positions, bulbs, program } = this.renderer;
      gl.deleteBuffer(positions);
      gl.deleteBuffer(bulbs);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.softCanvas?.remove();
  }
  draw(model, paths, showPaths = false) {
    const w = this.overlay.clientWidth,
      h = this.overlay.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.7),
      ww = Math.round(w * dpr),
      hh = Math.round(h * dpr);
    const field = this.softCanvas || this.canvas;
    if (
      this.overlay.width !== ww ||
      this.overlay.height !== hh ||
      field.width !== ww ||
      field.height !== hh
    ) {
      field.width = this.overlay.width = ww;
      field.height = this.overlay.height = hh;
      this.dirty = true;
    }
    if (model === this.model && model.time === this.time && this.showPaths === showPaths && !this.dirty)
      return;
    const modelChanged = model !== this.model;
    this.model = model;
    this.time = model.time;
    this.showPaths = showPaths;
    this.dirty = false;
    const [a, b] = model.cores;
    const center = a.pos.map((n, i) => (n + b.pos[i]) * 0.5);
    const range = Math.max(71, model.metrics().distance + 31);
    const scale = Math.min(w / (range * 0.99), h / Math.max(26, range * 0.43)) * this.zoom;
    const basis = [
      Math.cos(this.yaw),
      Math.sin(this.yaw),
      Math.sin(this.elevation),
      Math.cos(this.elevation),
    ];
    const project = (x, y, z) => {
      x -= center[0];
      y -= center[1];
      z -= center[2];
      return [
        w * 0.5 + (x * basis[0] + y * basis[1]) * scale,
        h * 0.5 - ((-x * basis[1] + y * basis[0]) * basis[2] + z * basis[3]) * scale,
      ];
    };
    if (this.renderer) {
      const { gl, positions, bulbs, uniforms: u } = this.renderer;
      if (modelChanged) {
        gl.bindBuffer(gl.ARRAY_BUFFER, bulbs);
        gl.bufferData(gl.ARRAY_BUFFER, model.photometry, gl.STATIC_DRAW);
        this.floatPositions = new Float32Array(model.position.length);
      }
      this.floatPositions.set(model.position);
      gl.bindBuffer(gl.ARRAY_BUFFER, positions);
      gl.bufferData(gl.ARRAY_BUFFER, this.floatPositions, gl.DYNAMIC_DRAW);
      gl.viewport(0, 0, ww, hh);
      gl.clearColor(0.018, 0.027, 0.039, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3fv(u.center, center);
      gl.uniform4fv(u.basis, basis);
      gl.uniform2f(u.toClip, (scale * 2) / w, (scale * 2) / h);
      const size = Math.max(1.7 * dpr, scale * 0.64 * dpr);
      // Resolve compact stars and the softer emission of their surrounding clusters separately.
      gl.uniform1f(u.sizeScale, size * 2.16);
      gl.uniform1f(u.exposure, 0.16);
      gl.drawArrays(gl.POINTS, 0, model.count);
      gl.uniform1f(u.sizeScale, size);
      gl.uniform1f(u.exposure, 1);
      gl.drawArrays(gl.POINTS, 0, model.count);
    } else this.drawSoftware(model, project, w, h, scale, dpr);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // Sparse, fixed foreground stars are separate from the 3D stellar tracers.
    for (let i = 1; i < 86; i++) {
      const x = ((((Math.sin(i * 137.47) * 4256.3) % 1) + 1) % 1) * w,
        y = ((((Math.sin(i * 4.97) * 8711.6) % 1) + 1) % 1) * h;
      ctx.fillStyle = i % 8 ? 'rgba(174,197,211,.30)' : 'rgba(216,223,219,.58)';
      ctx.fillRect(x, y, i % 8 ? 0.7 : 1, i % 8 ? 0.7 : 1);
    }
    if (showPaths)
      for (let j = 0; j < 2; j++) {
        ctx.beginPath();
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = j === 0 ? 'rgba(124,195,218,.77)' : 'rgba(226,174,113,.8)';
        paths[j].forEach((point, i) => {
          const [x, y] = project(...point);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
    const kpc = scale > 16 ? 2 : scale > 6 ? 5 : 10;
    const left = 17,
      bottom = h - 19;
    ctx.strokeStyle = '#9faeaf';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, bottom - 4);
    ctx.lineTo(left, bottom);
    ctx.lineTo(left + kpc * scale, bottom);
    ctx.lineTo(left + kpc * scale, bottom - 4);
    ctx.stroke();
    ctx.font = '10px monospace';
    ctx.fillStyle = '#aab8bc';
    ctx.fillText(kpc + ' kpc', left, bottom - 8);
  }
  drawSoftware(model, project, w, h, scale, dpr) {
    const ctx = this.fallback;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'screen';
    const sprites =
      this.sprites ||
      (this.sprites = [
        ['#fce9c4', '#dd9d68'],
        ['#e4ecff', '#729ac7'],
        ['#eed6e0', '#c580a4'],
      ].map((colors) => {
        const c = document.createElement('canvas');
        c.width = c.height = 18;
        const cx = c.getContext('2d');
        const g = cx.createRadialGradient(9, 9, 0, 9, 9, 9);
        g.addColorStop(0, colors[0] + 'b0');
        g.addColorStop(0.22, colors[0] + '42');
        g.addColorStop(0.6, colors[1] + '16');
        g.addColorStop(1, colors[1] + '00');
        cx.fillStyle = g;
        cx.fillRect(0, 0, 18, 18);
        return c;
      }));
    for (let i = 0; i < model.count; i++) {
      const p = i * 3,
        b = i * 5,
        pos = model.position,
        light = model.photometry;
      const [x, y] = project(pos[p], pos[p + 1], pos[p + 2]);
      const size = Math.max(1.7, scale * 0.64) * light[b + 3];
      if (x + size < 0 || x - size > w || y + size < 0 || y - size > h) continue;
      const sprite = light[b + 2] === 1 ? sprites[1] : light[b] > 0.98 ? sprites[0] : sprites[2];
      ctx.globalAlpha = light[b + 4];
      ctx.drawImage(sprite, x - size * 0.5, y - size * 0.5, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
