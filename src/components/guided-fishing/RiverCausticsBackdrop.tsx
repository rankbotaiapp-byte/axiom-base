'use client';

import { useEffect, useRef } from 'react';

const VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform vec2 R;
uniform float T;
uniform float S;
uniform vec3 A;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float voronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(hash(n + g), hash(n + g + 19.7));
      vec2 r = g + o - f;
      md = min(md, dot(r, r));
    }
  }
  return sqrt(md);
}
void main() {
  vec2 uv = gl_FragCoord.xy / R;
  vec2 p = uv * vec2(R.x / R.y, 1.0) * 4.2 + vec2(S * 0.08, S * 0.22);
  float caust = voronoi(p + vec2(T * 0.11, T * 0.07));
  float caust2 = voronoi(p * 1.7 - vec2(T * 0.09, T * 0.13));
  float light = pow(1.0 - clamp(caust, 0.0, 1.0), 3.0) * 0.55 + pow(1.0 - clamp(caust2, 0.0, 1.0), 4.0) * 0.35;
  vec3 bed = mix(vec3(0.02, 0.03, 0.05), A, 0.12);
  vec3 water = bed + vec3(0.0, 0.75, 0.78) * light * 0.35 + vec3(1.0, 0.9, 0.2) * light * 0.08;
  float depth = smoothstep(0.0, 1.0, uv.y + S * 0.15);
  water *= mix(1.0, 0.55, depth);
  float vign = smoothstep(1.2, 0.25, length(uv - 0.5));
  gl_FragColor = vec4(water * vign, 1.0);
}
`;

type Ripple = { x: number; y: number; born: number; hue: 'cyan' | 'gold' };

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export default function RiverCausticsBackdrop({ tint = [0.12, 0.35, 0.38] as const }: { tint?: readonly [number, number, number] }) {
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const rippleCanvasRef = useRef<HTMLCanvasElement>(null);
  const ripplesRef = useRef<Ripple[]>([]);
  const scrollRef = useRef(0);
  const tintRef = useRef(tint);

  useEffect(() => {
    tintRef.current = tint;
  }, [tint]);

  useEffect(() => {
    const onScroll = () => {
      scrollRef.current = window.scrollY;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uR = gl.getUniformLocation(program, 'R');
    const uT = gl.getUniformLocation(program, 'T');
    const uS = gl.getUniformLocation(program, 'S');
    const uA = gl.getUniformLocation(program, 'A');

    let frame = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.floor(window.innerWidth * dpr);
      const h = Math.floor(window.innerHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const t0 = performance.now();
    const draw = () => {
      if (reduce) return;
      resize();
      const t = (performance.now() - t0) * 0.001;
      const s = scrollRef.current * 0.001;
      const [r, g, b] = tintRef.current;
      gl.clearColor(0.02, 0.03, 0.05, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uR, canvas.width, canvas.height);
      gl.uniform1f(uT, t);
      gl.uniform1f(uS, s);
      gl.uniform3f(uA, r, g, b);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      frame = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buffer);
    };
  }, []);

  useEffect(() => {
    const canvas = rippleCanvasRef.current;
    if (!canvas) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let frame = 0;
    const paint = () => {
      const now = performance.now();
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ripplesRef.current = ripplesRef.current.filter((r) => now - r.born < 2400);
      for (const r of ripplesRef.current) {
        const age = (now - r.born) / 2400;
        const radius = 18 + age * 160;
        const alpha = (1 - age) * (r.hue === 'cyan' ? 0.45 : 0.32);
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = r.hue === 'cyan' ? `rgba(0,242,254,${alpha})` : `rgba(255,229,0,${alpha * 0.85})`;
        ctx.lineWidth = 1.5 + (1 - age) * 1.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = r.hue === 'cyan' ? `rgba(0,242,254,${alpha * 0.4})` : `rgba(255,229,0,${alpha * 0.25})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      frame = requestAnimationFrame(paint);
    };
    paint();

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      ripplesRef.current.push({
        x: event.clientX,
        y: event.clientY,
        born: performance.now(),
        hue: ripplesRef.current.length % 3 === 0 ? 'gold' : 'cyan',
      });
      if (ripplesRef.current.length > 14) ripplesRef.current.shift();
    };
    window.addEventListener('pointerdown', onDown);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onDown);
    };
  }, []);

  return (
  <>
      <canvas
        ref={glCanvasRef}
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-20 h-[220vh] w-full opacity-90"
        style={{ background: '#050507' }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[220vh] bg-gradient-to-b from-[#050507] via-transparent to-[#050507]"
      />
      <canvas ref={rippleCanvasRef} aria-hidden className="pointer-events-none fixed inset-0 -z-10" />
    </>
  );
}