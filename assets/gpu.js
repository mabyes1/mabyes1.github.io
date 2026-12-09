// GPU era (7/7). eras.js loads this file the first time the page enters the era and then calls
// window.kenGpu.start({ x, y }) / stop(). Everything here is a no-op outside <html data-era="gpu">.
//
//   - WebGPU particle field: a compute shader moves ~131k particles that burst from the click point,
//     assemble into the page title, scatter into a curl-noise flow field when it scrolls away, dodge the
//     pointer and ride shockwaves from clicks. Falls back to the WebGL nebula alone without WebGPU.
//   - WebGL nebula background (domain-warped fbm), dimmed when the particles are running.
//   - DOM: 3D tilt + depth, pointer spotlight borders, magnetic buttons, cursor ring, count-up numbers,
//     decrypting headings, and a ⌘K / Ctrl+K command palette.
(() => {
  if (window.kenGpu) return;
  const root = document.documentElement;
  const zh = (root.lang || '').startsWith('zh');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const active = () => root.dataset.era === 'gpu';
  const cssVar = (name) => getComputedStyle(root).getPropertyValue(name).trim();
  const hex = (v) => { const s = v.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255); };
  const light = () => root.dataset.theme === 'light';
  const stat = (text) => window.kenEra?.stat(text);

  const pointer = { x: -9999, y: -9999, lx: -9999, ly: -9999, vx: 0, vy: 0 };
  addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
  const shock = { x: -9999, y: -9999, t: -99 };
  let clock = 0;
  addEventListener('pointerdown', (e) => { if (active()) Object.assign(shock, { x: e.clientX, y: e.clientY, t: clock }); }, { passive: true });

  // ======================= WebGL nebula (background layer) =======================
  const nebula = (() => {
    let gl = null;
    let raf = 0;
    let dim = 1;
    let frozen = false;
    let lastDraw = 0;
    function init() {
      const canvas = document.createElement('canvas');
      canvas.className = 'era-gl';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.prepend(canvas);
      const ctx = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
      if (!ctx) return null;
      const fs = `precision mediump float;
uniform vec2 r;uniform float t;uniform vec2 m;uniform vec3 c0,c1,c2,c3;uniform float k;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*r)/r.y;vec2 mm=(m-.5*r)/r.y;float d=length(p-mm);
  vec2 q=vec2(fbm(p*1.4+t*.045),fbm(p*1.4+vec2(5.2,1.3)-t*.038));
  vec2 w=vec2(fbm(p*1.9+3.6*q+vec2(1.7,9.2)+t*.03+.35*exp(-d*2.6)),fbm(p*1.9+3.6*q+vec2(8.3,2.8)-t*.025));
  float f=fbm(p*1.6+3.8*w);
  vec3 col=mix(c0,c2,smoothstep(.25,.85,f));
  col=mix(col,c1,smoothstep(.45,1.05,length(q))*.75);
  col=mix(col,c3,smoothstep(.55,1.,w.x)*.55);
  col+=.10*exp(-d*3.5)*c3;
  col=mix(c0,col,k*(.38+.34*smoothstep(1.5,.15,length(p))));
  gl_FragColor=vec4(col,1.);
}`;
      const sh = (type, code) => { const s = ctx.createShader(type); ctx.shaderSource(s, code); ctx.compileShader(s); return s; };
      const prog = ctx.createProgram();
      ctx.attachShader(prog, sh(ctx.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
      ctx.attachShader(prog, sh(ctx.FRAGMENT_SHADER, fs));
      ctx.linkProgram(prog);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) return null;
      ctx.useProgram(prog);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, ctx.createBuffer());
      ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
      const loc = ctx.getAttribLocation(prog, 'p');
      ctx.enableVertexAttribArray(loc);
      ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
      const U = Object.fromEntries(['r', 't', 'm', 'k', 'c0', 'c1', 'c2', 'c3'].map((x) => [x, ctx.getUniformLocation(prog, x)]));
      return { canvas, ctx, U };
    }
    const colors = () => ['c0', 'c1', 'c2', 'c3'].forEach((x) => { const v = cssVar(`--${x}`); if (v) gl.ctx.uniform3fv(gl.U[x], hex(v)); });
    let mouse = [innerWidth / 2, innerHeight / 2];
    const t0 = performance.now();
    // At most ~30 fps at a third of the resolution: it is a slow, blurry backdrop. Frozen = one still frame.
    function frame(now) {
      if (!frozen && !reduce && now - lastDraw < 30) { raf = requestAnimationFrame(frame); return; }
      lastDraw = now;
      const { canvas, ctx, U } = gl;
      const scale = 0.35;
      const w = Math.max(1, Math.round(innerWidth * scale));
      const h = Math.max(1, Math.round(innerHeight * scale));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; ctx.viewport(0, 0, w, h); }
      ctx.uniform2f(U.r, w, h);
      const tx = pointer.x < -999 ? innerWidth / 2 : pointer.x;
      const ty = pointer.y < -999 ? innerHeight / 2 : pointer.y;
      mouse = [mouse[0] + (tx - mouse[0]) * 0.06, mouse[1] + (ty - mouse[1]) * 0.06];
      ctx.uniform1f(U.t, reduce ? 12 : (now - t0) / 1000);
      ctx.uniform2f(U.m, mouse[0] * scale, (innerHeight - mouse[1]) * scale);
      ctx.uniform1f(U.k, dim);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
      raf = reduce || frozen ? 0 : requestAnimationFrame(frame);
    }
    const redraw = () => { if (gl && !gl.failed && !raf && !document.hidden && active()) raf = requestAnimationFrame(frame); };
    addEventListener('resize', redraw);
    return {
      start() {
        if (!gl) gl = init() || { failed: true };
        if (gl.failed || raf || document.hidden) return !gl.failed;
        colors();
        raf = requestAnimationFrame(frame);
        return true;
      },
      stop() { cancelAnimationFrame(raf); raf = 0; },
      colors() { if (gl && !gl.failed) { colors(); redraw(); } },
      dim(v) { dim = v; redraw(); },
      freeze(on) { if (frozen === on) return; frozen = on; redraw(); },
    };
  })();

  // ======================= WebGPU particles =======================
  const UNIFORMS = `struct U { res: vec2f, mouse: vec2f, mvel: vec2f, origin: vec2f, click: vec2f, t: f32, dt: f32, clickT: f32, form: f32, count: f32, light: f32 };
struct P { pos: vec2f, vel: vec2f };`;
  const SIM = `${UNIFORMS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> ps: array<P>;
@group(0) @binding(2) var<storage, read> tg: array<vec2f>;
fn hs(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hs(i), hs(i + vec2f(1.0, 0.0)), w.x), mix(hs(i + vec2f(0.0, 1.0)), hs(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(p: vec2f) -> f32 {
  var v = 0.0; var a = 0.5; var q = p;
  for (var k = 0; k < 3; k++) { v += a * vn(q); q = q * 2.03 + vec2f(1.7, 9.2); a *= 0.5; }
  return v;
}
fn curl(p: vec2f) -> vec2f {
  let e = 0.02;
  let dx = fbm(p + vec2f(e, 0.0)) - fbm(p - vec2f(e, 0.0));
  let dy = fbm(p + vec2f(0.0, e)) - fbm(p - vec2f(0.0, e));
  return vec2f(dy, -dx) / (2.0 * e);
}
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= u32(u.count)) { return; }
  var p = ps[i];
  let goal = tg[i];
  var form = 0.0;
  if (goal.x > -100000.0) { form = u.form; }
  var acc = curl(p.pos * 0.0016 + vec2f(u.t * 0.025, -u.t * 0.018)) * 170.0 * (1.0 - form);
  if (form > 0.0) {
    acc += (goal + u.origin - p.pos) * 34.0 * form;
  }
  let m = p.pos - u.mouse;
  let md = max(length(m), 1.0);
  if (md < 160.0) {
    let k = 1.0 - md / 160.0;
    acc += m / md * k * k * 16000.0 + vec2f(-m.y, m.x) / md * k * 3200.0 + u.mvel * k * 7.0;
  }
  let age = u.t - u.clickT;
  if (age >= 0.0 && age < 1.6) {
    let c = p.pos - u.click;
    let cd = max(length(c), 1.0);
    let band = 1.0 - smoothstep(0.0, 120.0, abs(cd - age * 1250.0));
    acc += c / cd * band * 20000.0 * (1.0 - age / 1.6);
  }
  p.vel = (p.vel + acc * u.dt) * exp(-u.dt * (2.2 + 8.8 * form));
  p.pos += p.vel * u.dt;
  if (form < 0.5) {
    let lo = vec2f(-40.0);
    let hi = u.res + vec2f(40.0);
    let span = hi - lo;
    if (p.pos.x < lo.x) { p.pos.x += span.x; }
    if (p.pos.x > hi.x) { p.pos.x -= span.x; }
    if (p.pos.y < lo.y) { p.pos.y += span.y; }
    if (p.pos.y > hi.y) { p.pos.y -= span.y; }
  }
  ps[i] = p;
}`;
  const DRAW = `${UNIFORMS}
struct Pal { c1: vec3f, c2: vec3f, c3: vec3f, alpha: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> ps: array<P>;
@group(0) @binding(2) var<uniform> pal: Pal;
struct VO { @builtin(position) pos: vec4f, @location(0) col: vec3f, @location(1) uv: vec2f };
@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var quad = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let p = ps[ii];
  let c = quad[vi];
  let s = clamp(length(p.vel) / 700.0, 0.0, 1.0);
  let xy = p.pos + c * (1.1 + s * 1.7);
  var o: VO;
  o.pos = vec4f(xy.x / u.res.x * 2.0 - 1.0, 1.0 - xy.y / u.res.y * 2.0, 0.0, 1.0);
  o.col = mix(mix(pal.c3, pal.c2, smoothstep(0.0, 0.45, s)), pal.c1, smoothstep(0.45, 1.0, s));
  o.uv = c;
  return o;
}
@fragment
fn fs(i: VO) -> @location(0) vec4f {
  let a = (1.0 - smoothstep(0.3, 1.0, length(i.uv))) * pal.alpha * mix(0.6, 1.0, u.form);
  return vec4f(i.col * a, a);
}`;

  // The particles spell "Hello, World" on the home page (eras.js puts it in the hero) and the page title
  // on the project archive, in coordinates relative to that text box.
  function titleTarget() {
    const h = document.querySelector('.era-hello .hello-gpu, .page-hero h1');
    const node = h && [...h.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!node) return null;
    const range = document.createRange();
    range.selectNodeContents(node);
    return { h, node, rect: () => { const rs = range.getClientRects(); return rs.length === 1 ? rs[0] : null; } };
  }
  function sampleTitle(title) {
    const rect = title.rect();
    if (!rect || rect.width < 10) return [];
    const cs = getComputedStyle(title.h);
    const S = 2;
    const pad = 12;
    const W = Math.ceil(rect.width * S) + pad * 2;
    const H = Math.ceil(rect.height * S) + pad * 2;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = `${cs.fontStyle} ${cs.fontWeight} ${parseFloat(cs.fontSize) * S}px ${cs.fontFamily}`;
    const ls = parseFloat(cs.letterSpacing);
    if ('letterSpacing' in g && ls) g.letterSpacing = `${ls * S}px`;
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(title.node.nodeValue.trim(), pad, H / 2);
    const d = g.getImageData(0, 0, W, H).data;
    const pts = [];
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) if (d[(y * W + x) * 4 + 3] > 150) pts.push((x - pad) / S, (y - pad) / S);
    }
    return pts;
  }

  const particles = (() => {
    let s = null;
    let failed = false;
    let raf = 0;
    let readyPromise = null;
    // ~0.1 particle per CSS pixel of viewport: 128k on a 1440×900 screen, 32k on a phone.
    const N = 2 ** Math.round(Math.log2(Math.min(131072, Math.max(16384, innerWidth * innerHeight * 0.1))));
    let count = N;
    let title = null;
    let hasText = false;
    let form = 0;
    let last = 0;
    let lowRes = false;
    const u = new Float32Array(16);

    async function init() {
      if (reduce || !navigator.gpu) throw new Error(reduce ? 'reduced motion' : 'navigator.gpu missing');
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('no adapter');
      const device = await adapter.requestDevice();
      device.pushErrorScope('validation');
      const canvas = document.createElement('canvas');
      canvas.className = 'era-gpu';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.prepend(canvas);
      const ctx = canvas.getContext('webgpu');
      const format = navigator.gpu.getPreferredCanvasFormat();
      ctx.configure({ device, format, alphaMode: 'premultiplied' });
      const buf = (size, usage) => device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
      const pBuf = buf(N * 16, GPUBufferUsage.STORAGE);
      const tBuf = buf(N * 8, GPUBufferUsage.STORAGE);
      const uBuf = buf(64, GPUBufferUsage.UNIFORM);
      const palBuf = buf(48, GPUBufferUsage.UNIFORM);
      const sim = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SIM }), entryPoint: 'main' } });
      const drawModule = device.createShaderModule({ code: DRAW });
      const blendOf = (dst) => ({ color: { srcFactor: 'one', dstFactor: dst, operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } });
      const pipe = (dst) => device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: drawModule, entryPoint: 'vs' },
        fragment: { module: drawModule, entryPoint: 'fs', targets: [{ format, blend: blendOf(dst) }] },
        primitive: { topology: 'triangle-list' },
      });
      const glow = pipe('one');
      const ink = pipe('one-minus-src-alpha');
      const group = (p, third) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [uBuf, third === 'p' ? pBuf : pBuf, third === 'pal' ? palBuf : tBuf].map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const simGroup = group(sim, 't');
      const glowGroup = group(glow, 'pal');
      const inkGroup = group(ink, 'pal');
      const err = await device.popErrorScope();
      if (err) throw new Error(err.message);
      device.lost.then((info) => { console.warn('[gpu era] device lost:', info.message); failed = true; stopLoop(); canvas.remove(); s = null; });
      s = { device, canvas, ctx, pBuf, tBuf, uBuf, palBuf, sim, glow, ink, simGroup, glowGroup, inkGroup };
      palette();
      return s;
    }

    function palette() {
      if (!s) return;
      const l = light();
      // fast → mid → slow (the slow ones are the ones holding the title)
      const c = l ? ['#f0a040', '#d8461a', '#1d1a16'] : ['#fff1c9', '#ff9a3d', '#ff4a1c'];
      const a = l ? 0.55 : 0.36;
      const v = new Float32Array(12);
      c.forEach((x, i) => v.set(hex(x), i * 4));
      v[11] = a;
      s.device.queue.writeBuffer(s.palBuf, 0, v);
    }

    function targets() {
      title = titleTarget();
      const pts = title ? sampleTitle(title) : [];
      hasText = pts.length > 0;
      const t = new Float32Array(N * 2);
      const textShare = hasText ? Math.floor(N * 0.78) : 0;
      const n = pts.length / 2;
      for (let i = 0; i < N; i += 1) {
        if (i < textShare) {
          const k = Math.floor(Math.random() * n) * 2;
          t[i * 2] = pts[k] + (Math.random() - 0.5) * 0.6;
          t[i * 2 + 1] = pts[k + 1] + (Math.random() - 0.5) * 0.6;
        } else {
          t[i * 2] = -1e6;
          t[i * 2 + 1] = -1e6;
        }
      }
      s.device.queue.writeBuffer(s.tBuf, 0, t);
      title?.h.classList.toggle('gpu-text', hasText);
    }

    function burst(x, y) {
      const p = new Float32Array(N * 4);
      const from = x != null;
      for (let i = 0; i < N; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const v = from ? 250 + Math.random() ** 0.6 * 2300 : 0;
        p[i * 4] = from ? x : Math.random() * innerWidth;
        p[i * 4 + 1] = from ? y : Math.random() * innerHeight;
        p[i * 4 + 2] = Math.cos(a) * v;
        p[i * 4 + 3] = Math.sin(a) * v;
      }
      s.device.queue.writeBuffer(s.pBuf, 0, p);
      form = 0;
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, Math.max(0.001, (now - (last || now - 16)) / 1000));
      last = now;
      clock += dt;
      const { device, canvas, ctx } = s;
      const dpr = lowRes ? 1 : Math.min(devicePixelRatio || 1, 2);
      const w = innerWidth;
      const h = innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      if (pointer.lx > -999 && pointer.x > -999) {
        pointer.vx += ((pointer.x - pointer.lx) / dt - pointer.vx) * 0.3;
        pointer.vy += ((pointer.y - pointer.ly) / dt - pointer.vy) * 0.3;
      }
      pointer.lx = pointer.x;
      pointer.ly = pointer.y;
      const rect = hasText ? title.rect() : null;
      const want = rect && rect.bottom > 40 && rect.top < h - 40 ? 1 : 0;
      if (!want && form > 0) {
        if (form > 0.3 && rect) Object.assign(shock, { x: rect.left + rect.width / 2, y: Math.max(0, rect.top + rect.height / 2), t: clock });
        form = 0;
      } else {
        form += (want - form) * (1 - Math.exp(-dt * 3.2));
      }
      u.set([w, h, pointer.x, pointer.y, pointer.vx, pointer.vy, rect ? rect.left : 0, rect ? rect.top : 0, shock.x, shock.y, clock, dt, shock.t, form, count, light() ? 1 : 0]);
      device.queue.writeBuffer(s.uBuf, 0, u);
      const enc = device.createCommandEncoder();
      const cp = enc.beginComputePass();
      cp.setPipeline(s.sim);
      cp.setBindGroup(0, s.simGroup);
      cp.dispatchWorkgroups(Math.ceil(count / 256));
      cp.end();
      const rp = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
      const l = light();
      rp.setPipeline(l ? s.ink : s.glow);
      rp.setBindGroup(0, l ? s.inkGroup : s.glowGroup);
      rp.draw(6, count);
      rp.end();
      device.queue.submit([enc.finish()]);
    }
    function stopLoop() { cancelAnimationFrame(raf); raf = 0; }

    return {
      // Resolves true when WebGPU is running, false when the page should fall back to WebGL.
      async start(at) {
        if (failed) return false;
        try {
          if (!s) readyPromise ||= init();
          await readyPromise;
        } catch (e) {
          console.warn('[gpu era] WebGPU off, using the WebGL background:', e.message || e);
          failed = true;
          return false;
        }
        if (!active() || !s) return false;
        await document.fonts.ready;
        targets();
        burst(at?.x, at?.y);
        if (at) Object.assign(shock, { x: at.x, y: at.y, t: clock });
        if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
        return true;
      },
      on: () => !!(s && raf),
      count: () => count,
      cap(n, low) { count = Math.min(N, n); lowRes = low; },
      kill() {
        failed = true;
        stopLoop();
        title?.h.classList.remove('gpu-text');
        if (s) { s.canvas.remove(); s.device.destroy(); s = null; }
      },
      stop() { stopLoop(); title?.h.classList.remove('gpu-text'); },
      pause() { stopLoop(); },
      resume() { if (s && !raf && active()) { last = 0; raf = requestAnimationFrame(frame); } },
      retarget() { if (s && active()) targets(); },
      palette,
    };
  })();

  // ======================= DOM effects =======================
  let domReady = false;
  let following = false;
  let startFollow = () => {};
  function setupDom() {
    if (domReady) return;
    domReady = true;
    document.querySelectorAll('.project-card, .workflow-card, .identity-card').forEach((card) => {
      card.classList.add('tilt');
      if (!fine || reduce) return;
      card.addEventListener('pointermove', (e) => {
        if (!active()) return;
        const b = card.getBoundingClientRect();
        const x = (e.clientX - b.left) / b.width;
        const y = (e.clientY - b.top) / b.height;
        card.classList.add('tilting');
        card.style.setProperty('--ry', `${(x - 0.5) * 10}deg`);
        card.style.setProperty('--rx', `${(0.5 - y) * 10}deg`);
        card.style.setProperty('--mx', `${x * 100}%`);
        card.style.setProperty('--my', `${y * 100}%`);
      });
      card.addEventListener('pointerleave', () => {
        card.classList.remove('tilting');
        ['--rx', '--ry'].forEach((k) => card.style.removeProperty(k));
      });
    });
    stackCards();
    if (!fine || reduce) return;
    // Spotlight: every card in a grid lights the part of its border nearest the pointer.
    document.querySelectorAll('.featured-grid, .project-grid, .workflow-grid').forEach((grid) => {
      grid.addEventListener('pointermove', (e) => {
        if (!active()) return;
        grid.querySelectorAll('.project-card, .workflow-card').forEach((c) => {
          const b = c.getBoundingClientRect();
          c.style.setProperty('--sx', `${e.clientX - b.left}px`);
          c.style.setProperty('--sy', `${e.clientY - b.top}px`);
        });
      });
    });
    document.querySelectorAll('.button').forEach((b) => {
      b.addEventListener('pointermove', (e) => {
        if (!active()) return;
        const r = b.getBoundingClientRect();
        b.style.setProperty('--tx', `${((e.clientX - r.left) / r.width - 0.5) * 12}px`);
        b.style.setProperty('--ty', `${((e.clientY - r.top) / r.height - 0.5) * 10}px`);
      });
      b.addEventListener('pointerleave', () => { b.style.removeProperty('--tx'); b.style.removeProperty('--ty'); });
    });
    const glow = document.createElement('div');
    glow.className = 'era-cursor';
    const ring = document.createElement('div');
    ring.className = 'era-ring';
    [glow, ring].forEach((x) => { x.setAttribute('aria-hidden', 'true'); document.body.append(x); });
    let rx = 0;
    let ry = 0;
    const follow = () => {
      if (!active()) { following = false; return; }
      requestAnimationFrame(follow);
      if (pointer.x < -999) return;
      rx += (pointer.x - rx) * 0.22;
      ry += (pointer.y - ry) * 0.22;
      ring.style.translate = `${rx}px ${ry}px`;
      glow.style.translate = `${pointer.x}px ${pointer.y}px`;
    };
    startFollow = () => { if (!following) { following = true; requestAnimationFrame(follow); } };
    addEventListener('pointerover', (e) => ring.classList.toggle('hot', !!e.target.closest?.('a, button, input, [role="option"]')), { passive: true });
  }

  // Featured cards are sticky in this era (CSS); as the next card slides over one, --stack goes 0 → 1.
  function stackCards() {
    const cards = [...document.querySelectorAll('.featured-grid .project-card')];
    if (cards.length < 2) return;
    let queued = false;
    const update = () => {
      queued = false;
      cards.forEach((card, i) => {
        const next = cards[i + 1];
        const cs = next && getComputedStyle(next);
        if (!active() || !next || cs.position !== 'sticky') { card.style.removeProperty('--stack'); return; }
        const gap = next.getBoundingClientRect().top - parseFloat(cs.top);
        const k = Math.min(1, Math.max(0, 1 - gap / card.offsetHeight));
        card.style.setProperty('--stack', k.toFixed(3));
      });
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    update();
  }

  let counted = false;
  function countUp() {
    if (counted || reduce) return;
    counted = true;
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      const node = [...en.target.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
      const m = node?.nodeValue.match(/^(\D*)(\d+)(.*)$/s);
      if (!m) return;
      const end = Number(m[2]);
      const t0 = performance.now();
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / 1100);
        node.nodeValue = `${m[1]}${Math.round(end * (1 - (1 - k) ** 3))}${m[3]}`;
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), { threshold: 0.6 });
    document.querySelectorAll('.metric-row dd').forEach((dd) => io.observe(dd));
  }

  // Headings "decrypt" from random glyphs the first time they scroll into view.
  const glyphs = '01<>/{}[]#%&*+=ABCDEFGHKXYZ∆◇░▒▓';
  function scramble(node, ms = 800) {
    const final = node.nodeValue;
    const t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const fixed = Math.floor(k * final.length);
      node.nodeValue = [...final].map((ch, i) => (i < fixed || /\s/.test(ch) ? ch : glyphs[Math.floor(Math.random() * glyphs.length)])).join('');
      if (k < 1) requestAnimationFrame(tick); else node.nodeValue = final;
    };
    requestAnimationFrame(tick);
  }
  let decrypted = false;
  function decrypt() {
    if (decrypted || reduce) return;
    decrypted = true;
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting || !active()) return;
      io.unobserve(en.target);
      const node = [...en.target.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
      if (node) scramble(node);
    }), { threshold: 0.8 });
    document.querySelectorAll('main h2, .project-hero h1').forEach((h) => io.observe(h));
  }

  // ======================= ⌘K command palette =======================
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  let dialog = null;
  function buildItems() {
    const items = [];
    const add = (group, label, run, keys = '') => label && items.push({ group, label: label.trim(), run, keys: `${label} ${keys}`.toLowerCase() });
    const go = (href) => () => { location.href = href; };
    const G = zh ? { page: '頁面', sec: '段落', proj: '作品', act: '動作', era: '世代' } : { page: 'Page', sec: 'Section', proj: 'Project', act: 'Action', era: 'Era' };
    const home = zh ? '/' : '/en';
    add(G.page, zh ? '履歷首頁' : 'Resume home', go(home), 'home resume');
    add(G.page, zh ? '全部作品' : 'All projects', go(zh ? '/projects' : '/en/projects'), 'projects archive');
    const langLink = document.querySelector('.header-actions .text-control');
    if (langLink) add(G.page, zh ? 'English version' : '中文版', go(langLink.href), 'language english chinese');
    document.querySelectorAll('main h2, .facts-grid h3').forEach((h) => add(G.sec, h.textContent, () => h.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })));
    const seen = new Set();
    document.querySelectorAll('.project-card h3 a').forEach((a) => {
      if (seen.has(a.href)) return;
      seen.add(a.href);
      const card = a.closest('.project-card');
      add(G.proj, a.textContent, go(a.href), card?.textContent || '');
    });
    const G2 = zh ? { job: '經歷', skill: '技能' } : { job: 'Experience', skill: 'Skills' };
    const jump = (el) => () => el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    document.querySelectorAll('.experience-card').forEach((card) => {
      const company = card.querySelector('h3')?.textContent || '';
      const role = card.querySelector('.experience-side p')?.textContent || '';
      add(G2.job, `${company} · ${role}`, jump(card), card.textContent);
    });
    document.querySelectorAll('.skill-group').forEach((g) => add(G2.skill, g.querySelector('h3')?.textContent || '', jump(g), g.textContent));
    const pdf = document.querySelector('.main-nav a[href$=".pdf"]');
    if (pdf) add(G.act, zh ? '下載 PDF 履歷' : 'Download PDF resume', () => open(pdf.href, '_blank'), 'pdf cv download');
    const mail = document.querySelector('a[href^="mailto:"]');
    if (mail) add(G.act, zh ? '寫 Email 給我' : 'Email me', () => { location.href = mail.href; }, 'email contact mail');
    document.querySelectorAll('a[href*="github.com/mabyes1"], a[href*="linkedin.com"]').forEach((a) => {
      if (!seen.has(a.href)) { seen.add(a.href); add(G.act, a.textContent.trim() || a.href, () => open(a.href, '_blank'), 'link'); }
    });
    add(G.act, zh ? '切換深色／淺色' : 'Toggle dark / light', () => document.querySelector('[data-theme-toggle]')?.click(), 'theme dark light');
    (window.kenEra?.list || []).forEach((e, i) => add(G.era, `${e.label} · ${e.year}`, () => window.kenEra.jump(i), `era ${e.id}`));
    return items;
  }
  const fuzzy = (q, s) => {
    if (!q) return 1;
    let i = 0;
    let score = 0;
    let prev = -2;
    for (const ch of q) {
      const j = s.indexOf(ch, i);
      if (j < 0) return 0;
      score += j === prev + 1 ? 3 : 1;
      prev = j;
      i = j + 1;
    }
    return score + (s.startsWith(q) ? 6 : 0) + (s.includes(q) ? 4 : 0);
  };
  function openPalette() {
    if (!active()) return;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'era-palette';
      dialog.innerHTML = `<input type="text" autocomplete="off" spellcheck="false" aria-label="${zh ? '搜尋' : 'Search'}" placeholder="${zh ? '搜尋作品、段落、技術或指令…' : 'Search projects, sections, tech, commands…'}"><ul role="listbox"></ul><p class="era-palette-foot"><span>↑↓ ${zh ? '選擇' : 'move'}</span><span>Enter ${zh ? '執行' : 'run'}</span><span>Esc ${zh ? '關閉' : 'close'}</span></p>`;
      document.body.append(dialog);
      dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    }
    const items = buildItems();
    const input = dialog.querySelector('input');
    const list = dialog.querySelector('ul');
    let shown = [];
    let sel = 0;
    const render = () => {
      const q = input.value.trim().toLowerCase();
      shown = items.map((it) => ({ it, s: fuzzy(q, it.keys) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 40).map((x) => x.it);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      list.innerHTML = '';
      shown.forEach((it, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === sel));
        const label = document.createElement('span');
        label.textContent = it.label;
        const group = document.createElement('small');
        group.textContent = it.group;
        li.append(label, group);
        li.addEventListener('pointermove', () => { if (sel !== i) { sel = i; mark(); } });
        li.addEventListener('click', () => run(i));
        list.append(li);
      });
      if (!shown.length) {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = zh ? `找不到「${input.value.trim()}」` : `Nothing matches “${input.value.trim()}”`;
        list.append(li);
      }
    };
    const mark = () => [...list.children].forEach((li, i) => { li.setAttribute('aria-selected', String(i === sel)); if (i === sel) li.scrollIntoView({ block: 'nearest' }); });
    const run = (i) => { const it = shown[i]; if (!it) return; dialog.close(); it.run(); };
    input.oninput = () => { sel = 0; render(); };
    input.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); mark(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + shown.length) % Math.max(1, shown.length); mark(); }
      if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    };
    input.value = '';
    sel = 0;
    render();
    dialog.showModal();
    input.focus();
  }
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && active()) { e.preventDefault(); openPalette(); }
  });
  function paletteButton() {
    if (document.querySelector('.era-kbd')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'text-control era-kbd';
    b.textContent = isMac ? '⌘K' : 'Ctrl K';
    b.title = zh ? '指令面板' : 'Command palette';
    b.addEventListener('click', openPalette);
    document.querySelector('.header-actions')?.prepend(b);
  }

  // ======================= lifecycle =======================
  let running = false;
  new MutationObserver(() => { nebula.colors(); particles.palette(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  document.addEventListener('visibilitychange', () => {
    if (!running) return;
    if (document.hidden) { nebula.stop(); particles.pause(); } else { nebula.start(); particles.resume(); monitor(); }
  });
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => particles.retarget(), 200); });

  // Slow machines step down and the step is remembered on the device, so later pages start light:
  // 0 full · 1 still nebula, no card blur or grain · 2 32k particles at 1x · 3 16k · 4 no particles (outlined title).
  const LEVEL_KEY = 'ken-gpu-level';
  let level = 0;
  try { level = Math.min(4, Math.max(0, Number(localStorage.getItem(LEVEL_KEY)) || 0)); } catch {}
  function applyLevel() {
    root.classList.toggle('gpu-lite', level >= 1);
    nebula.freeze(level >= 1);
    particles.cap(level >= 3 ? 16384 : level >= 2 ? 32768 : Infinity, level >= 2);
    if (level >= 4 && particles.on()) { particles.kill(); root.classList.remove('gpu-particles'); nebula.dim(1); }
  }
  let monitorRaf = 0;
  function monitor() {
    cancelAnimationFrame(monitorRaf);
    let frames = 0;
    let t0 = performance.now();
    let settle = t0 + 2500;
    let slow = 0;
    const tick = (now) => {
      monitorRaf = requestAnimationFrame(tick);
      frames += 1;
      if (now - t0 < 1000) return;
      const fps = Math.round((frames * 1000) / (now - t0));
      frames = 0;
      t0 = now;
      const what = particles.on() ? `WebGPU · ${Math.round(particles.count() / 1024)}k` : 'WebGL';
      stat(`${what} · ${fps}fps${level ? ` · lite ${level}` : ''}`);
      if (now < settle || document.hidden) return;
      slow = fps < 45 ? slow + 1 : 0;
      if (slow < 2 || level >= 4) return;
      level += 1;
      try { localStorage.setItem(LEVEL_KEY, String(level)); } catch {}
      applyLevel();
      slow = 0;
      settle = now + 2000;
    };
    monitorRaf = requestAnimationFrame(tick);
  }

  window.kenGpu = {
    async start(at) {
      running = true;
      paletteButton();
      setupDom();
      startFollow();
      countUp();
      decrypt();
      nebula.start();
      applyLevel();
      monitor();
      const ok = level < 4 && await particles.start(at);
      if (!running) { particles.stop(); return; }
      applyLevel();
      root.classList.toggle('gpu-particles', ok && particles.on());
      nebula.dim(ok ? 0.7 : 1);
    },
    stop() {
      running = false;
      cancelAnimationFrame(monitorRaf);
      nebula.stop();
      particles.stop();
      root.classList.remove('gpu-particles');
      if (dialog?.open) dialog.close();
    },
  };
})();
