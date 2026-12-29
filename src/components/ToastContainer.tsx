import { AlertCircle, AlertTriangle, CheckCircle2, Info, Sparkles } from 'lucide-react';

export type ToastVariant = 'default' | 'success' | 'gold' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  message: string;
  variant: ToastVariant;
}

export interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case 'success':
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case 'gold':
      return <Sparkles size={15} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={15} aria-hidden="true" />;
    case 'error':
      return <AlertCircle size={15} aria-hidden="true" />;
    default:
      return <Info size={15} aria-hidden="true" />;
  }
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-container" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => {
        const variantClass =
          toast.variant !== 'default' ? `toast--${toast.variant}` : '';
        return (
          <button
            key={toast.id}
            type="button"
            className={`toast ${variantClass}`}
            onClick={() => onDismiss(toast.id)}
            role="status"
          >
            <ToastIcon variant={toast.variant} />
            <span>{toast.message}</span>
          </button>
        );
      })}
    </div>
  );
}
