import React from 'react';
import { ArrowRight, Layers, Lock, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { BeforeAfterSlider } from '../components/BeforeAfterSlider';
import { ASSETS } from '../lib/constants';
import { AppRoute } from '../hooks/useHashRouter';
import { useAuth } from '../context/AuthContext';

interface HomePageProps {
  onNavigate: (route: AppRoute, options?: { next?: AppRoute }) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { user } = useAuth();

  return (
    <div className="bg-[#FAFBFD]">
      {/* Hero Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 mb-4">
              <span>DTF Prepress Suite</span>
              <span aria-hidden="true">·</span>
              <span>300 DPI Production Ready</span>
              <span aria-hidden="true">·</span>
              <span>Browser &amp; AI Powered</span>
            </div>

            <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-extrabold tracking-tight text-[#0F172A] leading-[1.08] mb-5">
              Turn any garment photo into press-ready DTF artwork.
            </h1>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl mb-8">
              Strip fabric weave, folds, shadows, and neck labels in seconds. Generate original
              apparel graphics across 12 studio print styles, then upscale, knock out ink colors,
              and pack 300 DPI gang sheets directly in your browser.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-8">
              <button
                type="button"
                onClick={() =>
                  user ? onNavigate('extractor') : onNavigate('login', { next: 'extractor' })
                }
                className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user ? 'Open DTF Print Extractor' : 'Sign in to Extract Prints'}
                <ArrowRight className="w-4 h-4" />
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => onNavigate('studio')}
                  className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open AI Studio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Member Sign In / Sign Up
                </button>
              )}
            </div>

            <div className="pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
              <span>Member Prepress Suite — Free account access</span>
              <span aria-hidden="true">·</span>
              <span>Lanczos-3 300 DPI Super-Resolution</span>
              <span aria-hidden="true">·</span>
              <span>Drag the preview slider to inspect</span>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col">
            <BeforeAfterSlider
              beforeSrc={ASSETS.sampleGarment}
              afterSrc={ASSETS.sampleExtracted}
              beforeLabel="Garment Photo"
              afterLabel="Isolated DTF Print"
              backdrop="checkerboard"
              aspectClassName="aspect-square lg:aspect-auto lg:h-full lg:min-h-[460px]"
            />
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500 px-1">
              <span>Interactive prepress proof — drag handle left or right</span>
              <span className="font-mono tabular-nums text-slate-700">1024 × 1024 px</span>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Production Metrics Bar */}
        <div className="mt-14 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#0F172A]">
              300 DPI
            </p>
            <p className="text-sm text-slate-600 mt-1">
              Calibrated print-size verification in inches &amp; centimeters
            </p>
          </div>
          <div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1D4ED8]">
              22&quot; × 60&quot;
            </p>
            <p className="text-sm text-slate-600 mt-1">
              Automated transparent gang sheet packing up to 5-foot rolls
            </p>
          </div>
          <div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#DC2626]">
              12 Styles
            </p>
            <p className="text-sm text-slate-600 mt-1">
              One-click DTF member presets from Puff Print to Vintage 90s
            </p>
          </div>
          <div>
            <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#0F172A]">
              4× Upscale
            </p>
            <p className="text-sm text-slate-600 mt-1">
              Multi-pass client-side canvas scaling with ink edge sharpening
            </p>
          </div>
        </div>
      </section>

      {/* Asymmetric Bento Pipeline Section */}
      <section className="bg-white border-y border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-sm font-semibold text-[#1D4ED8] mb-2">Production Pipeline</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Three focused workspaces built for apparel transfer bureaus.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Marquee Card: Member DTF Print Extractor (col-span-7) */}
            <div className="lg:col-span-7 bg-[#FAFBFD] border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-[16/9] w-full overflow-hidden bg-slate-100 border-b border-slate-200">
                <img
                  src={ASSETS.heroStudio}
                  alt="DTF proofing table with printed transparent transfer films"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <h3 className="text-xl font-bold text-[#0F172A]">
                      01. DTF Print Extractor
                    </h3>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap">
                      <Lock className="w-3.5 h-3.5" />
                      Members
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed mb-5">
                    Upload photos of t-shirts, hoodies, shirts, or pants for automatic print
                    isolation or optional region targeting. Run Lanczos-3 Super-Resolution with
                    custom edge sharpening for 300 DPI HD output, inspect at 400% zoom, and export
                    Transparent or Pure White PNGs.
                  </p>
                </div>
                <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs text-slate-500">
                    300 DPI Super-Resolution · Live alpha tolerance
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      user ? onNavigate('extractor') : onNavigate('login', { next: 'extractor' })
                    }
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer whitespace-nowrap"
                  >
                    {user ? 'Launch Extractor' : 'Sign in to open Extractor'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right Stacked Cards (col-span-5) */}
            <div className="lg:col-span-5 flex flex-col gap-6">
              {/* Card 02: AI Studio */}
              <div className="bg-[#FAFBFD] border border-slate-200 rounded-xl overflow-hidden flex-1 flex flex-col">
                <div className="aspect-[16/9] w-full overflow-hidden bg-white border-b border-slate-200">
                  <img
                    src={ASSETS.studioShowcase}
                    alt="Four commercial DTF print graphic styles on proofing board"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <h3 className="text-lg font-bold text-[#0F172A]">
                        02. AI Image &amp; Style Studio
                      </h3>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap">
                        <Lock className="w-3.5 h-3.5" />
                        Members
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed mb-4">
                      Generate Text-to-Image and Image-to-Image apparel artwork across 5 aspect
                      ratios and 12 curated DTF presets with synced cloud history.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      user ? onNavigate('studio') : onNavigate('login', { next: 'studio' })
                    }
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer whitespace-nowrap self-start"
                  >
                    {user ? 'Open AI Studio' : 'Sign in to open Studio'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Card 03: Print Tools & Gang Sheet Lab */}
              <div className="bg-[#FAFBFD] border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <h3 className="text-lg font-bold text-[#0F172A]">
                      03. Print Tools &amp; Gang Sheet Lab
                    </h3>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap">
                      <Lock className="w-3.5 h-3.5" />
                      Members
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed mb-4">
                    Five pure browser utilities: WebGPU/WASM background removal, 2x/4x unsharp-mask
                    upscaling, white/black shirt knock-out, live T-Shirt/Hoodie mockup proofing, and
                    300 DPI gang sheet assembly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    user ? onNavigate('tools') : onNavigate('login', { next: 'tools' })
                  }
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer whitespace-nowrap self-start"
                >
                  {user ? 'Open Print Lab' : 'Sign in to open Print Lab'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-2.5">
            <Scissors className="w-5 h-5 text-[#1D4ED8]" />
            <h3 className="text-base font-bold text-[#0F172A]">Clean Alpha Knock-out</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Knock out white film backgrounds or black ink channels for dark cotton garments with
              live tolerance control.
            </p>
          </div>
          <div className="space-y-2.5">
            <Sparkles className="w-5 h-5 text-[#DC2626]" />
            <h3 className="text-base font-bold text-[#0F172A]">12 Commercial Presets</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Switch between DTF Vector Sticker, Embroidery Patch, 3D Puff Print, Engraved Woodcut,
              and 8 more styles in one click.
            </p>
          </div>
          <div className="space-y-2.5">
            <Wand2 className="w-5 h-5 text-[#1D4ED8]" />
            <h3 className="text-base font-bold text-[#0F172A]">WebGPU + Canvas Fallback</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Runs @imgly neural background removal locally with an automatic HTML5 Canvas engine
              so production never stalls.
            </p>
          </div>
          <div className="space-y-2.5">
            <Layers className="w-5 h-5 text-[#DC2626]" />
            <h3 className="text-base font-bold text-[#0F172A]">One-Click Gang Sheets</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Verify 300 DPI dimensions in inches and cm, pack multiple copies across 13&quot;×19&quot;,
              22&quot;×24&quot;, or 22&quot;×60&quot; rolls, and export PNG.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
