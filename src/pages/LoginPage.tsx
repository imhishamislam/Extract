import React, { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { formatFirebaseAuthError, useAuth } from '../context/AuthContext';
import { AppRoute } from '../hooks/useHashRouter';
import { useArtwork } from '../context/ArtworkContext';

interface LoginPageProps {
  nextRoute: AppRoute | null;
  onNavigate: (route: AppRoute) => void;
}

export function LoginPage({ nextRoute, onNavigate }: LoginPageProps) {
  const { signInWithEmail, signUpWithEmail, signInWithGoogle } = useAuth();
  const { notify } = useArtwork();

  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const destination: AppRoute = nextRoute || 'extractor';
  const destinationLabel =
    nextRoute === 'extractor'
      ? 'DTF Print Extractor'
      : nextRoute === 'tools'
        ? 'Print Tools & Gang Sheet Lab'
        : nextRoute === 'studio'
          ? 'AI Image & Style Studio'
          : 'Member Workspaces';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid work or personal email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (tab === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (tab === 'signup') {
        await signUpWithEmail(name, email, password);
        notify('Member account created and signed in.', 'success');
      } else {
        await signInWithEmail(email, password);
        notify('Signed in to InkExtract.', 'success');
      }
      onNavigate(destination);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setSubmitting(true);
    try {
      await signInWithGoogle();
      notify('Signed in with Google.', 'success');
      onNavigate(destination);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#FAFBFD] py-12 px-4 sm:px-6 lg:px-8 flex items-center">
      <div className="max-w-5xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Member Overview Panel */}
        <div className="lg:col-span-5 bg-[#0F172A] text-white rounded-xl p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-300 mb-4">
              <Lock className="w-3.5 h-3.5" />
              <span>Member Access Required</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-4">
              Unlock the full DTF production suite.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed mb-8">
              Sign in or create a verified member account to access the DTF Print Extractor,
              synced AI artwork generation, and the 5-tool client-side prepress bench.
            </p>

            <ul className="space-y-4 text-sm text-slate-200">
              <li className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="font-semibold text-white">DTF Print Extractor</strong> —
                  Automatic garment isolation, Lanczos-3 300 DPI Super-Resolution, and transparent
                  PNG export.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="font-semibold text-white">AI Image &amp; Style Studio</strong> —
                  Text-to-Image, Image-to-Image, 12 DTF style presets, and cloud history gallery.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="font-semibold text-white">Client-Side Print Lab &amp; Gang Sheets</strong> —
                  WebGPU background removal, 2x/4x upscaling, and automated 300 DPI roll packing.
                </span>
              </li>
            </ul>
          </div>

          <div className="pt-8 mt-8 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span>Want to inspect the platform overview?</span>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="text-blue-300 hover:text-white font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              Back to Home
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right Strict Auth Form Card */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7 sm:p-9">
          {nextRoute && (
            <div className="mb-6 px-4 py-3 rounded-lg bg-blue-50 border border-blue-200 text-sm text-[#1E3A8A]">
              Sign in or register to continue to <strong className="font-semibold">{destinationLabel}</strong>.
            </div>
          )}

          {/* Segmented Tab Switcher */}
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg mb-7">
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setError('');
              }}
              className={`py-2 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                tab === 'signin'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Member Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setError('');
              }}
              className={`py-2 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
                tab === 'signup'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@printstudio.com"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-sm font-medium text-slate-800 mb-1.5">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tab === 'signup' ? 'Minimum 6 characters' : 'Enter your password'}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </div>

            {tab === 'signup' && (
              <div>
                <label
                  htmlFor="auth-confirm"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="auth-confirm"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-[#991B1B] leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {submitting
                ? tab === 'signup'
                  ? 'Creating Member Account...'
                  : 'Signing In...'
                : tab === 'signup'
                  ? 'Create Member Account'
                  : 'Sign In to InkExtract'}
            </button>
          </form>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-500">or continue with cloud identity</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogleSignIn}
            className="w-full py-2.5 px-4 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.48-1.12 2.74-2.39 3.58v2.98h3.87c2.26-2.08 3.56-5.15 3.56-8.59z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-2.98c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.08C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.29 14.31c-.24-.72-.38-1.49-.38-2.31s.14-1.59.38-2.31V6.61H1.29C.47 8.24 0 10.07 0 12s.47 3.76 1.29 5.39l4-3.08z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.61l4 3.08c.94-2.84 3.59-4.94 6.71-4.94z"
              />
            </svg>
            Continue with Google
          </button>
        </div>
      </div>
    </div>
  );
}
