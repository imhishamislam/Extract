import React, { useCallback, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  backdrop?: 'checkerboard' | 'white' | 'dark';
  zoom?: 1 | 2 | 4;
  aspectClassName?: string;
}

export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = 'Original Garment',
  afterLabel = 'Extracted DTF Print',
  backdrop = 'checkerboard',
  zoom = 1,
  aspectClassName = 'aspect-square',
}: BeforeAfterSliderProps) {
  const [position, setPosition] = useState(52);
  const [dragging, setDragging] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, origX: 0, origY: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(2, Math.min(98, pct)));
  }, []);

  const backdropClass =
    backdrop === 'white'
      ? 'bg-white'
      : backdrop === 'dark'
        ? 'bg-[#0F172A]'
        : 'checkerboard-bg';

  const imgTransform =
    zoom > 1
      ? {
          transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
          transformOrigin: 'center center',
        }
      : undefined;

  return (
    <div
      ref={containerRef}
      className={`relative w-full ${aspectClassName} overflow-hidden rounded-xl border border-slate-200 select-none ${backdropClass} ${
        zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-ew-resize'
      }`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).dataset.handle === 'slider') {
          setDragging(true);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
          return;
        }
        if (zoom > 1) {
          setPanning(true);
          panStartRef.current = { x: e.clientX, y: e.clientY, origX: pan.x, origY: pan.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } else {
          setDragging(true);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }
      }}
      onPointerMove={(e) => {
        if (dragging) {
          updateFromClientX(e.clientX);
        } else if (panning) {
          const dx = e.clientX - panStartRef.current.x;
          const dy = e.clientY - panStartRef.current.y;
          setPan({ x: panStartRef.current.origX + dx, y: panStartRef.current.origY + dy });
        }
      }}
      onPointerUp={() => {
        setDragging(false);
        setPanning(false);
      }}
      onDoubleClick={() => setPan({ x: 0, y: 0 })}
    >
      {/* After layer (full canvas beneath) */}
      <div className="absolute inset-0 flex items-center justify-center p-4">
        <img
          src={afterSrc}
          alt={afterLabel}
          referrerPolicy="no-referrer"
          draggable={false}
          style={imgTransform}
          className="w-full h-full object-contain transition-transform duration-150"
        />
      </div>

      {/* Before layer (clipped on left) */}
      <div
        className="absolute inset-0 bg-slate-100"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        <img
          src={beforeSrc}
          alt={beforeLabel}
          referrerPolicy="no-referrer"
          draggable={false}
          style={imgTransform}
          className="w-full h-full object-cover transition-transform duration-150"
        />
      </div>

      {/* Clean contrast labels */}
      <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-md bg-slate-900/80 text-white text-xs font-medium backdrop-blur-xs">
        {beforeLabel}
      </div>
      <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-md bg-[#1D4ED8]/90 text-white text-xs font-medium backdrop-blur-xs">
        {afterLabel}
      </div>

      {/* Vertical divider line & draggable handle */}
      <div
        className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.2)]"
        style={{ left: `${position}%` }}
      >
        <button
          type="button"
          data-handle="slider"
          aria-label="Drag to compare before and after extraction"
          aria-valuemin={2}
          aria-valuemax={98}
          aria-valuenow={Math.round(position)}
          role="slider"
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setPosition((p) => Math.max(2, p - 4));
            if (e.key === 'ArrowRight') setPosition((p) => Math.min(98, p + 4));
          }}
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-white text-slate-900 border border-slate-300 shadow-md flex items-center justify-center hover:border-[#1D4ED8] hover:text-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-[#1D4ED8] cursor-ew-resize"
        >
          <MoveHorizontal className="w-4 h-4 pointer-events-none" />
        </button>
      </div>
    </div>
  );
}
