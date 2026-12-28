import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface PrintPortalProps {
  children: ReactNode;
}

/**
 * Mounts printable modals directly under document.body so @media print can
 * hide the app shell cleanly without dark backdrops, fixed positioning, or
 * scroll-container clipping.
 */
export function PrintPortal({ children }: PrintPortalProps) {
  useEffect(() => {
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="print-modal-portal">{children}</div>,
    document.body,
  );
}

/**
 * Triggers the browser's print dialog with a clean PDF filename suggestion
 * (via document.title) and safe cleanup after printing completes.
 */
export function triggerPrint(suggestedTitle?: string) {
  if (typeof window === 'undefined') return;
  const previousTitle = document.title;

  const restore = () => {
    if (suggestedTitle) {
      document.title = previousTitle;
    }
    document.body.classList.remove('has-print-card');
    document.querySelectorAll('[data-printing-card="true"]').forEach((el) => {
      el.removeAttribute('data-printing-card');
    });
    window.removeEventListener('afterprint', restore);
  };

  if (suggestedTitle) {
    document.title = suggestedTitle;
  }

  window.addEventListener('afterprint', restore);
  window.print();

  // Fallback cleanup for browsers that do not reliably fire afterprint
  setTimeout(restore, 10000);
}
