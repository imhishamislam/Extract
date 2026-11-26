import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export interface ActiveShortcutHandlers {
  saveLabel?: string;
  onSave?: () => void;
  undoLabel?: string;
  canUndo?: boolean;
  onUndo?: () => void;
  redoLabel?: string;
  canRedo?: boolean;
  onRedo?: () => void;
  extraHints?: Array<{ keys: string; description: string }>;
}

interface ShortcutContextValue {
  handlers: ActiveShortcutHandlers;
  registerHandlers: (next: ActiveShortcutHandlers) => void;
  legendOpen: boolean;
  setLegendOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const ShortcutContext = createContext<ShortcutContextValue | null>(null);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable
  );
}

export function ShortcutProvider({ children }: { children: React.ReactNode }) {
  const [handlers, setHandlers] = useState<ActiveShortcutHandlers>({});
  const [legendOpen, setLegendOpen] = useState(false);
  const handlersRef = useRef<ActiveShortcutHandlers>(handlers);
  handlersRef.current = handlers;

  const registerHandlers = useCallback((next: ActiveShortcutHandlers) => {
    setHandlers(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const editable = isEditableElement(e.target);

      // Ctrl/Cmd + S -> Trigger active tool download
      if (mod && key === 's') {
        e.preventDefault();
        handlersRef.current.onSave?.();
        return;
      }

      // Escape -> Close shortcut legend
      if (key === 'escape') {
        setLegendOpen(false);
        return;
      }

      if (editable) return;

      // Ctrl/Cmd + Z -> Undo canvas changes
      if (mod && !e.shiftKey && key === 'z') {
        if (handlersRef.current.onUndo) {
          e.preventDefault();
          handlersRef.current.onUndo();
        }
        return;
      }

      // Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y -> Redo canvas changes
      if ((mod && e.shiftKey && key === 'z') || (mod && key === 'y')) {
        if (handlersRef.current.onRedo) {
          e.preventDefault();
          handlersRef.current.onRedo();
        }
        return;
      }

      // ? -> Toggle keyboard shortcuts legend
      if (e.key === '?') {
        e.preventDefault();
        setLegendOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <ShortcutContext.Provider value={{ handlers, registerHandlers, legendOpen, setLegendOpen }}>
      {children}
    </ShortcutContext.Provider>
  );
}

export function useShortcuts(): ShortcutContextValue {
  const ctx = useContext(ShortcutContext);
  if (!ctx) throw new Error('useShortcuts must be used within ShortcutProvider');
  return ctx;
}
