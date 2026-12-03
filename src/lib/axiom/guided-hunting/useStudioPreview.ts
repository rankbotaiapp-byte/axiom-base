'use client';

import { useEffect, useState } from 'react';
import { deepMerge, setByPath } from './merge';
import type { GuidedHuntingConfig } from './types';

const MODULE_ID = 'guided-hunting';

function allowedOrigins(): string[] {
  const configured = (process.env.NEXT_PUBLIC_AXIOM_STUDIO_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return configured.length ? configured : [window.location.origin];
}

export function useStudioPreview(initial: GuidedHuntingConfig) {
  const [config, setConfig] = useState(initial);
  const [isPreview, setIsPreview] = useState(false);

  useEffect(() => setConfig(initial), [initial]);

  useEffect(() => {
    const framed = window.parent !== window;
    const flagged = new URLSearchParams(window.location.search).has('axiomPreview');
    if (!framed && !flagged) return;

    const origins = allowedOrigins();
    setIsPreview(true);

    const onMessage = (event: MessageEvent) => {
      if (!origins.includes(event.origin)) return;
      const data = event.data as { type?: string; config?: unknown; path?: unknown; value?: unknown } | null;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'axiom:studio:config' && data.config && typeof data.config === 'object') {
        setConfig({ ...deepMerge(initial, data.config), tenantId: initial.tenantId });
      } else if (data.type === 'axiom:studio:patch' && typeof data.path === 'string' && data.path !== 'tenantId') {
        const { path, value } = data;
        setConfig((current) => setByPath(current, path, value));
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-axiom-field]');
      if (!target || !framed) return;
      event.preventDefault();
      event.stopPropagation();
      for (const origin of origins) {
        window.parent.postMessage({ type: 'axiom:preview:focus-field', path: target.dataset.axiomField }, origin);
      }
    };

    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    if (framed) {
      for (const origin of origins) {
        window.parent.postMessage({ type: 'axiom:preview:ready', module: MODULE_ID, tenantId: initial.tenantId }, origin);
      }
    }
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
    };
  }, [initial]);

  return { config, isPreview };
}

export const field = (path: string) => ({ 'data-axiom-field': path });