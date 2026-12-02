'use client';
import { ToastProvider } from '../client/components/ui.js';

export function Providers({ children }) {
  return <ToastProvider>{children}</ToastProvider>;
}
