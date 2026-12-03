"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";

function ErpNavigationProgressInner() {
  const [navigating, setNavigating] = useState(false);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchStr = searchParams?.toString() ?? "";
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Limpiar barra cuando cambia la ruta o los searchParams
  useEffect(() => {
    setNavigating(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [pathname, searchStr]);

  // Interceptar clics en enlaces internos <a href="/erp..."> para mostrar feedback instantáneo
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/erp") || href.startsWith("#")) return;

      try {
        const dest = new URL(href, window.location.origin);
        const cur = new URL(window.location.href);
        if (dest.pathname === cur.pathname && dest.search === cur.search) {
          return;
        }
      } catch {
        return;
      }

      setNavigating(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setNavigating(false), 8000);
    }

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!navigating) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[99998] h-1 bg-lilac-100/80 overflow-hidden pointer-events-none">
      <div className="h-full w-2/5 bg-gradient-to-r from-lilac-500 via-gold-500 to-lilac-600 animate-[erpProgress_1.1s_ease-in-out_infinite] rounded-r-full" />
      <style jsx>{`
        @keyframes erpProgress {
          0% {
            transform: translateX(-100%);
          }
          100% {
            transform: translateX(350%);
          }
        }
      `}</style>
    </div>
  );
}

export default function ErpNavigationProgress() {
  return (
    <Suspense fallback={null}>
      <ErpNavigationProgressInner />
    </Suspense>
  );
}
