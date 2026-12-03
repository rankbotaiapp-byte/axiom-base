'use client';

import { useEffect, useRef } from 'react';

const LEAF_COLORS = ['#ffe500', '#e08a2a', '#d85a22', '#c23b22', '#8f2f16'];
const WISP_TONES = [
  'rgba(150,186,190,.22)',
  'rgba(90,140,150,.18)',
  'rgba(255,196,70,.16)',
  'rgba(255,160,50,.12)',
  'rgba(210,220,224,.14)',
];

type Leaf = {
  x: number;
  y: number;
  size: number;
  vy: number;
  sway: number;
  phase: number;
  spin: number;
  rot: number;
  depth: number;
  color: string;
  kind: number;
};

type Wisp = {
  x: number;
  y: number;
  rx: number;
  ry: number;
  speed: number;
  depth: number;
  color: string;
  alpha: number;
};

function buildLeaves(): Leaf[] {
  return Array.from({ length: 32 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    size: 18 + (i % 6) * 4,
    vy: 0.018 + (i % 7) * 0.006,
    sway: 0.012 + (i % 4) * 0.008,
    phase: i * 0.7,
    spin: (i % 2 ? 1 : -1) * (0.35 + (i % 5) * 0.12),
    rot: Math.random() * 6.28,
    depth: 0.12 + (i % 5) * 0.08,
    color: LEAF_COLORS[i % 5],
    kind: i % 3,
  }));
}

function buildWisps(): Wisp[] {
  return Array.from({ length: 7 }, (_, i) => ({
    x: (i * 0.17) % 1,
    y: (i * 0.19) % 1,
    rx: 0.28 + (i % 3) * 0.1,
    ry: 0.12 + (i % 4) * 0.04,
    speed: 0.008 + (i % 3) * 0.004,
    depth: 0.06 + (i % 4) * 0.05,
    color: WISP_TONES[i % 5],
    alpha: 0.55 + (i % 3) * 0.15,
  }));
}

function leafPath(ctx: CanvasRenderingContext2D, kind: number) {
  ctx.beginPath();
  if (kind === 0) {
    for (let i = 0; i < 5; i++) {
      const tip = (i / 5) * 6.2832 - 1.57;
      const mid = tip + 0.628;
      ctx.lineTo(Math.cos(tip), Math.sin(tip));
      ctx.lineTo(Math.cos(mid) * 0.38, Math.sin(mid) * 0.38);
    }
    ctx.closePath();
  } else if (kind === 1) {
    ctx.ellipse(0, -0.05, 0.42, 0.86, 0, 0, 6.2832);
  } else {
    ctx.moveTo(0, -1);
    ctx.quadraticCurveTo(0.85, -0.2, 0.15, 0.95);
    ctx.quadraticCurveTo(0, 0.55, -0.15, 0.95);
    ctx.quadraticCurveTo(-0.85, -0.2, 0, -1);
    ctx.closePath();
  }
  ctx.fill();
}

export default function AutumnAtmosphereBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const leavesRef = useRef<Leaf[] | null>(null);
  const wispsRef = useRef<Wisp[] | null>(null);
  const scrollRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      scrollRef.current = window.scrollY;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!leavesRef.current) leavesRef.current = buildLeaves();
    if (!wispsRef.current) wispsRef.current = buildWisps();

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor((window.innerHeight + scrollRef.current) * dpr * 2.2);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${Math.max(window.innerHeight, document.documentElement.scrollHeight)}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const paint = (now: number) => {
      resize();
      const w = window.innerWidth;
      const h = Math.max(window.innerHeight, document.documentElement.scrollHeight);
      const scroll = scrollRef.current;
      const descent = Math.min(1, scroll / 2200);
      const t = reduce ? 0 : now / 1000;
      const leaves = leavesRef.current ?? [];
      const wisps = wispsRef.current ?? [];

      ctx.clearRect(0, 0, w, h);

      const veil = ctx.createLinearGradient(0, 0, 0, h);
      veil.addColorStop(0, 'rgba(70,110,120,.05)');
      veil.addColorStop(0.45, `rgba(40,55,60,${0.04 + descent * 0.05})`);
      veil.addColorStop(1, `rgba(180,110,40,${0.05 + descent * 0.07})`);
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);

      for (const wisp of wisps) {
        const drift = reduce ? 0 : Math.sin(t * wisp.speed * 6 + wisp.x * 8) * 0.04;
        const x = ((wisp.x + drift + 1) % 1) * w;
        const y =
          ((((wisp.y - (scroll * wisp.depth) / Math.max(h, 1)) % 1) + 1) % 1) * (h + h * 0.35) - h * 0.12;
        const g = ctx.createRadialGradient(x, y, 0, x, y, w * wisp.rx);
        g.addColorStop(0, wisp.color);
        g.addColorStop(1, 'rgba(5,5,7,0)');
        ctx.globalAlpha = wisp.alpha * (0.75 + descent * 0.45);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, w * wisp.rx, h * wisp.ry, 0, 0, 6.28);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const leaf of leaves) {
        if (!reduce) {
          leaf.y += leaf.vy * 0.016;
          leaf.rot += leaf.spin * 0.016;
          if (leaf.y > 1.2) {
            leaf.y = -0.15;
            leaf.x = Math.random();
          }
        }
        const x = ((leaf.x + Math.sin(t * 0.7 + leaf.phase) * leaf.sway) % 1) * w;
        const yNorm = leaf.y - (scroll * leaf.depth) / 2400;
        const y = (((yNorm % 1.3) + 1.3) % 1.3) * h - h * 0.08;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(leaf.rot);
        ctx.scale(leaf.size, leaf.size * (0.72 + Math.sin(leaf.rot) * 0.08));
        ctx.globalAlpha = 0.55 + leaf.depth * 0.4;
        ctx.fillStyle = leaf.color;
        leafPath(ctx, leaf.kind);
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      if (!reduce) frame = requestAnimationFrame(paint);
    };

    if (reduce) paint(0);
    else frame = requestAnimationFrame(paint);

    const onResize = () => resize();
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-20 opacity-90"
      style={{ background: '#050507' }}
    />
  );
}