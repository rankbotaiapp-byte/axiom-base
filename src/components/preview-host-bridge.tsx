/**
 * Mount once near the document root so the Grok preview chrome can drive navigation.
 * Noops when the app is not embedded.
 */

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PREVIEW_APP_ROUTE_PATHS } from "@/lib/preview-app-routes";
import { installPreviewHostBridge } from "@/lib/preview-host-bridge";

export function PreviewHostBridge() {
  const router = useRouter();

  useEffect(() => {
    return installPreviewHostBridge({
      navigate: (path) => {
        router.push(path);
      },
      getRoutePaths: () => [...PREVIEW_APP_ROUTE_PATHS],
    });
  }, [router]);

  return null;
}