import React from 'react';
import { AlertTriangle, CheckCircle2, FileImage, Info } from 'lucide-react';
import { ImageFileInfo } from '../lib/imageMetadata';

interface FileInfoPanelProps {
  info: ImageFileInfo | null;
  emptyText?: string;
  contextLabel?: string;
}

export function FileInfoPanel({
  info,
  emptyText = 'Import an image to inspect original dimensions, file size, color profile, and 300 DPI print readiness.',
  contextLabel = '300 DPI Prepress Specs',
}: FileInfoPanelProps) {
  return (
    <aside
      aria-label="Imported image file information"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <FileImage className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-sm font-bold text-[#0F172A]">File Info</h2>
        </div>
        <span className="text-[11px] font-medium text-slate-500">{contextLabel}</span>
      </div>

      {!info ? (
        <div className="py-4 text-xs text-slate-500 leading-relaxed flex items-start gap-2.5">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p>{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* File Name & Format */}
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 shrink-0">Source File</span>
            <span className="font-semibold text-slate-900 truncate max-w-[200px]" title={info.fileName}>
              {info.fileName}
            </span>
          </div>

          {/* Core Numeric Prepress Grid */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-slate-100">
            <div>
              <dt className="text-[11px] text-slate-500">Original Dimensions</dt>
              <dd className="font-mono tabular-nums text-xs font-bold text-slate-900 mt-0.5">
                {info.width} × {info.height} px
              </dd>
            </div>

            <div>
              <dt className="text-[11px] text-slate-500">File Size &amp; Format</dt>
              <dd className="font-mono tabular-nums text-xs font-bold text-slate-900 mt-0.5">
                {info.formattedSize} · {info.formatLabel}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] text-slate-500">Max Size @ 300 DPI (in)</dt>
              <dd className="font-mono tabular-nums text-xs font-bold text-[#1D4ED8] mt-0.5">
                {info.printWidthIn.toFixed(2)}&quot; × {info.printHeightIn.toFixed(2)}&quot;
              </dd>
            </div>

            <div>
              <dt className="text-[11px] text-slate-500">Max Size @ 300 DPI (cm)</dt>
              <dd className="font-mono tabular-nums text-xs font-bold text-slate-900 mt-0.5">
                {info.printWidthCm.toFixed(1)} × {info.printHeightCm.toFixed(1)} cm
              </dd>
            </div>
          </dl>

          {/* Color Profile & Alpha */}
          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Color Profile</span>
              <span className="font-mono text-[11px] font-semibold text-slate-900 text-right">
                {info.colorProfile}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Alpha Channel</span>
              <span className="text-[11px] font-semibold text-slate-800">
                {info.hasAlphaChannel ? 'Present (RGBA Transparency)' : 'Opaque (RGB — Needs Knock-out)'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed pt-1">{info.colorGuidance}</p>
          </div>

          {/* 300 DPI Readiness Callout */}
          <div
            className={`pt-3 border-t border-slate-100 flex items-start gap-2 text-xs font-medium ${
              info.readiness === 'optimal'
                ? 'text-emerald-700'
                : info.readiness === 'moderate'
                  ? 'text-amber-700'
                  : 'text-[#DC2626]'
            }`}
          >
            {info.readiness === 'optimal' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{info.readinessLabel}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
