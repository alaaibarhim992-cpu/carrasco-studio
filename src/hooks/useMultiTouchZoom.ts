import React, { useCallback, useMemo, useRef } from 'react';
import { computeTwoFingerTransform } from '../core/pianoRollLogic';

export interface MultiTouchFullTransform {
  scaleX: number;
  scaleY: number;
  panDeltaX: number;
  panDeltaY: number;
}

export type MultiTouchZoomCallback = (
  factor: number,
  centerX: number,
  centerY: number,
  full?: MultiTouchFullTransform
) => void;

export interface MultiTouchZoomHandlers {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: (e: React.TouchEvent) => void;
  onTouchCancel: (e: React.TouchEvent) => void;
  isMultiTouchActive: () => boolean;
}

function readGestureFrame(touches: React.TouchList) {
  const t0 = touches[0];
  const t1 = touches[1];
  const dx = Math.abs(t1.clientX - t0.clientX);
  const dy = Math.abs(t1.clientY - t0.clientY);
  const midX = (t0.clientX + t1.clientX) * 0.5;
  const midY = (t0.clientY + t1.clientY) * 0.5;
  return { dx, dy, midX, midY };
}

export function useMultiTouchZoom(onZoom: MultiTouchZoomCallback): MultiTouchZoomHandlers {
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;

  const activeRef = useRef(false);
  const prevFrameRef = useRef<{ dx: number; dy: number; midX: number; midY: number } | null>(null);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length >= 2) {
      activeRef.current = true;
      prevFrameRef.current = readGestureFrame(e.touches);
    }
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length < 2) return;
    activeRef.current = true;
    const next = readGestureFrame(e.touches);
    const prev = prevFrameRef.current;
    prevFrameRef.current = next;
    if (!prev) return;

    const tf = computeTwoFingerTransform(prev, next);
    const factor = (tf.scaleX + tf.scaleY) * 0.5;
    onZoomRef.current(factor, next.midX, next.midY, tf);
  }, []);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      prevFrameRef.current = null;
      if (e.touches.length === 0) {
        activeRef.current = false;
      }
    } else {
      prevFrameRef.current = readGestureFrame(e.touches);
    }
  }, []);

  const onTouchCancel = useCallback(() => {
    prevFrameRef.current = null;
    activeRef.current = false;
  }, []);

  const isMultiTouchActive = useCallback(() => activeRef.current, []);

  return useMemo(() => {
    const handlers = {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    } as unknown as MultiTouchZoomHandlers;

    // Make isMultiTouchActive non-enumerable so spreading `{...pinchHandlers}` directly
    // onto DOM elements (like in PlaylistView) does not leak a custom prop onto <div>.
    Object.defineProperty(handlers, 'isMultiTouchActive', {
      value: isMultiTouchActive,
      enumerable: false,
      configurable: true,
    });

    return handlers;
  }, [onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, isMultiTouchActive]);
}
