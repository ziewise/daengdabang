"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Reserve the media box but fetch its contents only as it approaches the reader. */
export default function NearbyMedia({ children, className, style, leadPixels = 256, as: Box = "div" }: {
    children: ReactNode; className?: string; style?: CSSProperties; leadPixels?: number; as?: "div" | "span";
}) {
    const ref = useRef<HTMLElement | null>(null);
    const attach = useCallback((node: HTMLElement | null) => { ref.current = node; }, []);
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (!ref.current) return;
        if (!("IntersectionObserver" in window)) {
            setReady(true);
            return;
        }
        const reveal = () => { setReady(true); observer.disconnect(); };
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) reveal();
        }, { rootMargin: `${leadPixels}px 0px` });
        observer.observe(ref.current);
        window.addEventListener("beforeprint", reveal);
        return () => {
            observer.disconnect();
            window.removeEventListener("beforeprint", reveal);
        };
    }, [Box, leadPixels]);
    return <Box ref={attach} className={className} style={style}>{ready ? children : <noscript>{children}</noscript>}</Box>;
}
