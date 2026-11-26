import React, { useEffect, useRef, useState } from 'react';
import { Layers, Scissors, Sparkles, Upload } from 'lucide-react';
import { AppRoute } from '../hooks/useHashRouter';
import { useAuth } from '../context/AuthContext';
import { useArtwork } from '../context/ArtworkContext';
import { fileToDataUrl, measureDataUrl } from '../lib/canvasEngine';

interface GlobalDropZoneProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute, options?: { next?: AppRoute }) => void;
}

function isFileDragEvent(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export function GlobalDropZone({ currentRoute, onNavigate }: GlobalDropZoneProps) {
  const { user } = useAuth();
  const { sendToExtractor, sendToStudio, sendToTools, notify } = useArtwork();
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);

  // Determine active drop target based on current workspace & auth state
  const targetTool: 'studio' | 'tools' | 'extractor' =
    currentRoute === 'studio' && user
      ? 'studio'
      : currentRoute === 'tools' && user
        ? 'tools'
        : 'extractor';

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      if (!isFileDragEvent(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    };

    const handleDragOver = (e: DragEvent) => {
      if (!isFileDragEvent(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!isFileDragEvent(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragging(false);
      }
    };

    const handleDrop = async (e: DragEvent) => {
      if (!isFileDragEvent(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);

      const files = Array.from(e.dataTransfer?.files ?? []);
      const imageFile = files.find((f) => f.type.startsWith('image/'));
      if (!imageFile) {
        if (files.length > 0) {
          notify('Please drop a PNG, JPG, or WebP image file.', 'error');
        }
        return;
      }

      try {
        const dataUrl = await fileToDataUrl(imageFile);
        const dims = await measureDataUrl(dataUrl);
        const payload = {
          dataUrl,
          label: imageFile.name,
          width: dims.width,
          height: dims.height,
          fileSize: imageFile.size,
        };

        if (targetTool === 'studio') {
          sendToStudio(payload);
        } else if (targetTool === 'tools') {
          sendToTools(payload);
        } else {
          sendToExtractor(payload);
          if (!user) {
            notify('Photo queued for DTF Print Extractor. Sign in to continue.', 'info');
            onNavigate('login', { next: 'extractor' });
          } else if (currentRoute !== 'extractor') {
            onNavigate('extractor');
          }
        }
      } catch {
        notify('Unable to read the dropped image file.', 'error');
      }
    };

    const handleBlurOrEnd = () => {
      dragDepthRef.current = 0;
      setIsDragging(false);
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('dragend', handleBlurOrEnd);
    window.addEventListener('blur', handleBlurOrEnd);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('dragend', handleBlurOrEnd);
      window.removeEventListener('blur', handleBlurOrEnd);
    };
  }, [currentRoute, targetTool, user, onNavigate, sendToExtractor, sendToStudio, sendToTools, notify]);

  if (!isDragging) return null;

  const destinationMeta =
    targetTool === 'studio'
      ? {
          title: 'Drop image into AI Image Studio',
          subtitle: 'Uploads as your Image-to-Image Base64 reference artwork.',
          icon: Sparkles,
        }
      : targetTool === 'tools'
        ? {
            title: 'Drop image into Print Tools Lab',
            subtitle: 'Loads directly into the active prepress & gang sheet bench.',
            icon: Layers,
          }
        : {
            title: user
              ? 'Drop garment photo into DTF Print Extractor'
              : 'Sign in to extract dropped garment photo',
            subtitle: !user
              ? 'Queues your photo and opens Member Sign In to continue in the DTF Print Extractor.'
              : currentRoute === 'extractor'
                ? 'Replaces the active garment photo ready for DTF extraction.'
                : 'Opens the DTF Print Extractor with your photo loaded automatically.',
            icon: Scissors,
          };

  const DestIcon = destinationMeta.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none"
    >
      <div className="max-w-md w-full bg-white border-2 border-dashed border-[#1D4ED8] rounded-2xl p-8 text-center shadow-2xl">
        <div className="w-14 h-14 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center mx-auto mb-4">
          <DestIcon className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-[#0F172A] mb-1.5">{destinationMeta.title}</h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-5">{destinationMeta.subtitle}</p>
        <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
          <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
          <span>Release anywhere to upload PNG, JPG, or WebP</span>
        </div>
      </div>
    </div>
  );
}
