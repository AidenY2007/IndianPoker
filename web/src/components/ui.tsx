import { AnimatePresence, motion } from "framer-motion";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { formatEther } from "viem";

export function Modal({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            className="modal"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type Toast = { id: number; msg: string; kind: "info" | "error" };
const ToastCtx = createContext<(msg: string, kind?: "info" | "error") => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((msg: string, kind: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} className={`toast ${t.kind}`} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}>
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

export function eth(v: bigint, digits = 4) {
  const s = formatEther(v);
  const [i, f = ""] = s.split(".");
  const t = f.slice(0, digits).replace(/0+$/, "");
  return t ? `${i}.${t}` : i;
}

/** Deterministic gradient avatar from an address. */
export function Avatar({ addr, size = 40 }: { addr: string; size?: number }) {
  let h = 0;
  for (let i = 2; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) >>> 0;
  const a = h % 360;
  const b = (a + 80 + (h >> 8) % 120) % 360;
  return (
    <div
      style={{
        width: size, height: size, borderRadius: "50%", flex: "none",
        background: `conic-gradient(from ${h % 360}deg, hsl(${a} 90% 60%), hsl(${b} 90% 55%), hsl(${a} 90% 60%))`,
        boxShadow: `inset 0 0 0 2px rgba(0,0,0,.5)`,
      }}
    />
  );
}

export function errMsg(e: any): string {
  return e?.shortMessage ?? e?.details ?? e?.message ?? String(e);
}
