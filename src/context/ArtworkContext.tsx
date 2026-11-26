import React, { createContext, useCallback, useContext, useState } from 'react';

export interface TransferredArtwork {
  dataUrl: string;
  label: string;
  width?: number;
  height?: number;
  fileSize?: number;
  receivedAt: number;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface ArtworkContextValue {
  extractorInput: TransferredArtwork | null;
  studioInput: TransferredArtwork | null;
  toolsInput: TransferredArtwork | null;
  sendToExtractor: (artwork: Omit<TransferredArtwork, 'receivedAt'>) => void;
  sendToStudio: (artwork: Omit<TransferredArtwork, 'receivedAt'>) => void;
  sendToTools: (artwork: Omit<TransferredArtwork, 'receivedAt'>) => void;
  clearExtractorTransfer: () => void;
  clearStudioTransfer: () => void;
  clearToolsTransfer: () => void;
  toasts: ToastItem[];
  notify: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
}

const ArtworkContext = createContext<ArtworkContextValue | null>(null);

export function ArtworkProvider({ children }: { children: React.ReactNode }) {
  const [extractorInput, setExtractorInput] = useState<TransferredArtwork | null>(null);
  const [studioInput, setStudioInput] = useState<TransferredArtwork | null>(null);
  const [toolsInput, setToolsInput] = useState<TransferredArtwork | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const sendToExtractor = useCallback((artwork: Omit<TransferredArtwork, 'receivedAt'>) => {
    setExtractorInput({ ...artwork, receivedAt: Date.now() });
  }, []);

  const sendToStudio = useCallback((artwork: Omit<TransferredArtwork, 'receivedAt'>) => {
    setStudioInput({ ...artwork, receivedAt: Date.now() });
  }, []);

  const sendToTools = useCallback((artwork: Omit<TransferredArtwork, 'receivedAt'>) => {
    setToolsInput({ ...artwork, receivedAt: Date.now() });
  }, []);

  const clearExtractorTransfer = useCallback(() => setExtractorInput(null), []);
  const clearStudioTransfer = useCallback(() => setStudioInput(null), []);
  const clearToolsTransfer = useCallback(() => setToolsInput(null), []);

  return (
    <ArtworkContext.Provider
      value={{
        extractorInput,
        studioInput,
        toolsInput,
        sendToExtractor,
        sendToStudio,
        sendToTools,
        clearExtractorTransfer,
        clearStudioTransfer,
        clearToolsTransfer,
        toasts,
        notify,
        dismissToast,
      }}
    >
      {children}
    </ArtworkContext.Provider>
  );
}

export function useArtwork(): ArtworkContextValue {
  const ctx = useContext(ArtworkContext);
  if (!ctx) throw new Error('useArtwork must be used inside ArtworkProvider');
  return ctx;
}
