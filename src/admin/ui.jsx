import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';

export { inputClass } from '../RequestHostModal.jsx';

const variants = {
  primary: 'bg-pumpkin-500 text-stone-950 font-semibold hover:bg-pumpkin-400',
  gold: 'bg-gradient-to-r from-yellow-300 to-amber-500 text-stone-950 font-semibold hover:from-yellow-200 hover:to-amber-400',
  success: 'bg-emerald-500 text-stone-950 font-semibold hover:bg-emerald-400',
  danger: 'bg-red-500/90 text-white font-semibold hover:bg-red-500',
  ghost: 'border border-stone-700 text-stone-200 hover:bg-stone-800',
  subtle: 'text-stone-300 hover:bg-stone-800 hover:text-stone-100',
};

export function Button({ variant = 'ghost', size = 'md', busy, className = '', children, ...props }) {
  const sizes = { sm: 'px-2.5 py-1.5 text-xs', md: 'px-4 py-2 text-sm' };
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

// Asks "Sure?" inline on the first click instead of a browser dialog.
export function ConfirmButton({ onConfirm, children, confirmLabel = 'Click again to confirm', ...props }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Button
      {...props}
      variant={armed ? 'danger' : props.variant}
      onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}
    >
      {armed ? confirmLabel : children}
    </Button>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return (
    <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      {children}
    </p>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-stone-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-2xl border border-stone-800 bg-stone-900 shadow-2xl`}
      >
        <div className="flex items-start justify-between border-b border-stone-800 p-5">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-stone-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 p-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-stone-800 p-5">{footer}</div>
        )}
      </div>
    </div>
  );
}

export function Panel({ children, className = '' }) {
  return <div className={`rounded-xl border border-stone-800 bg-stone-900 ${className}`}>{children}</div>;
}

export function Empty({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-stone-700 bg-stone-900 p-10 text-center text-sm text-stone-400">
      {children}
    </div>
  );
}
