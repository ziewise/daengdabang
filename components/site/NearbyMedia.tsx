"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Reserve the media box but fetch its contents only as it approaches the reader. */
export default function NearbyMedia({ children, className, style, leadPixels = 256 }: {
    children: ReactNode; className?: string; style?: CSSProperties; leadPixels?: number;
}) {
    const ref = useRef<HTMLDivElement>(null);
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
    }, [leadPixels]);
    return <div ref={ref} className={className} style={style}>{ready ? children : <noscript>{children}</noscript>}</div>;
}
