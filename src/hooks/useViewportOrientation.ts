import { useEffect, useState } from 'react';
import { classifyViewportLayout, ViewportMetrics } from '../core/viewportLayout';

function readViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width ?? window.innerWidth);
  const height = Math.round(vv?.height ?? window.innerHeight);
  return { width, height };
}

export function useViewportOrientation(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => {
    const { width, height } = readViewportSize();
    return classifyViewportLayout(width, height);
  });

  useEffect(() => {
    const update = () => {
      const { width, height } = readViewportSize();
      const next = classifyViewportLayout(width, height);
      setMetrics((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.orientation === next.orientation &&
        prev.layoutMode === next.layoutMode
          ? prev
          : next
      );
    };

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    if (window.screen?.orientation?.addEventListener) {
      window.screen.orientation.addEventListener('change', update);
    }

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      if (window.screen?.orientation?.removeEventListener) {
        window.screen.orientation.removeEventListener('change', update);
      }
    };
  }, []);

  return metrics;
}
