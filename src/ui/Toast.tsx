import { useCallback, useRef, useState } from "react";
import type { FC } from "react";

export type ShowToast = (text: string, type?: "success" | "error" | "info") => void;

interface ToastMessage {
  text: string;
  type: "success" | "error" | "info";
}

const LOOK = {
  success: "bg-emerald-950 text-emerald-200 border-emerald-500/40",
  error: "bg-red-950 text-red-200 border-red-500/40",
  info: "bg-sky-950 text-sky-200 border-sky-500/40",
};

export function useToast(): { toast: ToastMessage | null; showToast: ShowToast } {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const showToast = useCallback<ShowToast>((text, type = "info") => {
    clearTimeout(timer.current);
    setToast({ text, type });
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  return { toast, showToast };
}

/** A phone shows it at the top, clear of the keyboard and the dock. */
export const Toast: FC<{ toast: ToastMessage; atTop: boolean }> = ({ toast, atTop }) => (
  <div
    role="status"
    className={`fixed z-[70] rounded-xl shadow-2xl border font-medium flex items-center gap-2 ${
      atTop
        ? "m-toast-in left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+8px)] px-4 py-3 text-sm pointer-events-none"
        : "m-toast-up bottom-5 left-1/2 -translate-x-1/2 max-w-[min(90vw,32rem)] px-4 py-2.5 text-xs"
    } ${LOOK[toast.type]}`}
  >
    <span>{toast.text}</span>
  </div>
);
