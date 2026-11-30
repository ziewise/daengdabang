export type VideoAction = "play" | "pause" | "reset";

const TOUCH_MEDIA = "(hover: none), (pointer: coarse)";
export function isProductVideoTouch(win: Window) {
    return win.matchMedia(TOUCH_MEDIA).matches
        || ((win.navigator?.maxTouchPoints ?? 0) > 0 && win.innerWidth <= 1024);
}

type Entry = {
    element: HTMLElement;
    update: (action: VideoAction) => void;
    action: VideoAction;
    preview: boolean;
};

/** Warm nearby desktop clips in scroll order. Only a real hover starts playback. */
function desktopPreviewWarmup(win: Window, doc: Document) {
    const nearby = new Set<HTMLVideoElement>();
    const loading = new Map<HTMLVideoElement, () => void>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previousY = win.scrollY || 0;
    let direction = 1;
    let hasScrolled = false;

    function allowed() {
        const connection = (win.navigator as Navigator & {
            connection?: { saveData?: boolean; effectiveType?: string };
        } | undefined)?.connection;
        return !doc.hidden && !isProductVideoTouch(win) && doc.documentElement?.dataset.ddbNativeApp !== "true"
            && !doc.documentElement?.classList?.contains("ddb-app-mode")
            && !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
    }

    function schedule() {
        // Further intersections must not postpone work already scheduled during a wheel gesture.
        if (timer === undefined && nearby.size && allowed()) timer = setTimeout(prepare, hasScrolled ? 16 : 80);
    }

    function stopSpeculation(video: HTMLVideoElement) {
        const finish = loading.get(video);
        if (!finish) return;
        finish();
        // A hover switches preload to auto. Never interrupt an actual play, or discard a decoded frame.
        if (video.paused && video.preload === "metadata" && video.readyState < 2) {
            video.preload = "none";
            video.load();
        }
    }

    function start(video: HTMLVideoElement) {
        const events = ["loadeddata", "suspend", "error", "emptied"];
        const finish = () => {
            clearTimeout(deadline);
            for (const event of events) video.removeEventListener(event, finish);
            loading.delete(video);
            schedule();
        };
        const deadline = setTimeout(finish, 5000);
        loading.set(video, finish);
        for (const event of events) video.addEventListener(event, finish);
        video.preload = "metadata";
    }

    function isCompact(video: HTMLVideoElement) {
        return video.getAttribute("src")?.startsWith("/media/desktop-hover-v1/");
    }

    function prepare() {
        timer = undefined;
        if (!allowed()) return;
        const height = win.innerHeight;
        const ahead = Math.min(1800, height * (hasScrolled ? 1.8 : 0.7));
        const candidates: { video: HTMLVideoElement; distance: number }[] = [];
        for (const video of nearby) {
            if (!loading.has(video) && (video.preload !== "none" || video.readyState > 0)) continue;
            const rect = video.getBoundingClientRect();
            if (rect.bottom <= 0 && (direction > 0 || -rect.bottom > ahead)
                || rect.top >= height && (direction < 0 || rect.top - height > ahead)) {
                stopSpeculation(video);
                continue;
            }
            if (loading.has(video) || !video.getAttribute("src")) continue;
            const distance = Math.max(0, rect.top - height, -rect.bottom);
            candidates.push({ video, distance });
        }
        // Fill freed slots from unprepared cards, including the fifth column and later rows.
        candidates.sort((a, b) => a.distance - b.distance);
        // The desktop grid has five columns. Let two rows of small renditions start
        // together so a cold first column cannot block the last tile in the next row.
        // Full-size originals keep their separate, lower network limit.
        const originalLimit = hasScrolled ? 4 : 2;
        let originals = 0;
        for (const video of loading.keys()) if (!isCompact(video)) originals++;
        for (const { video } of candidates) {
            if (loading.size >= 10) break;
            if (!isCompact(video)) {
                if (originals >= originalLimit) continue;
                originals++;
            }
            start(video);
        }
    }

    function forget(element: HTMLElement) {
        const video = element as HTMLVideoElement;
        nearby.delete(video);
        stopSpeculation(video);
        if (!nearby.size) {
            clearTimeout(timer);
            timer = undefined;
        }
    }

    return {
        intersections(changes: IntersectionObserverEntry[]) {
            for (const change of changes) {
                if (change.isIntersecting) nearby.add(change.target as HTMLVideoElement);
                else forget(change.target as HTMLElement);
            }
            if (changes.length) schedule();
        },
        scroll() {
            const y = win.scrollY || 0;
            if (y !== previousY) {
                direction = y > previousY ? 1 : -1;
                previousY = y;
                hasScrolled = true;
            }
            schedule();
        },
        forget,
        schedule,
    };
}

/** One observer and scroll listener for every product grid on the page. */
export function createProductVideoViewport(win: Window, doc: Document) {
    const entries = new Map<HTMLElement, Entry>();
    const warmup = desktopPreviewWarmup(win, doc);
    const mobile = win.matchMedia(TOUCH_MEDIA);
    const native = doc.documentElement?.dataset.ddbNativeApp === "true";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let scrolling = false;
    let touching = false;
    let mounted = false;
    let touchPlayback = false;

    const send = (entry: Entry, action: VideoAction, retry = false) => {
        if (entry.action === action && !retry) return;
        entry.action = action;
        entry.update(action);
    };
    const visible = (element: HTMLElement, top: number, bottom: number) => {
        const rect = element.getBoundingClientRect();
        const height = Math.max(0, Math.min(rect.bottom, bottom) - Math.max(rect.top, top));
        const width = Math.max(0, Math.min(rect.right, win.innerWidth) - Math.max(rect.left, 0));
        return rect.width > 0 && rect.height > 0 && width * height >= rect.width * rect.height * 0.5;
    };
    const update = (retry = false) => {
        if (!isProductVideoTouch(win)) {
            // Desktop hovers are handled by the card. Only reset on a switch from touch.
            if (touchPlayback) for (const entry of entries.values()) send(entry, "reset");
            touchPlayback = false;
            return;
        }
        touchPlayback = true;
        // Read the fixed chrome once, not once per product on every scroll.
        const header = doc.querySelector(native ? ".app-bar" : "[data-site-header]")?.getBoundingClientRect();
        const top = Math.max(0, header?.bottom ?? 0);
        const tabbar = native ? doc.querySelector(".app-tabbar")?.getBoundingClientRect() : undefined;
        const bottom = Math.min(win.innerHeight, tabbar?.top ?? win.innerHeight);
        const shown = new Set([...entries.values()].filter(entry => !doc.hidden && visible(entry.element, top, bottom)));
        // Android was decoding four 1080px videos at once while loading photos.
        // Keep one preview playing and leave the other products as photographs.
        const selected = native ? [...shown].find(entry => !entry.preview && entry.action === "play")
            ?? [...shown].find(entry => !entry.preview) : undefined;
        for (const entry of entries.values()) {
            if (!shown.has(entry) || (native && entry !== selected)) {
                send(entry, "reset");
            } else if (entry.preview) {
                send(entry, "reset");
            } else if (scrolling) {
                if (entry.action === "play") send(entry, "pause");
            } else {
                send(entry, "play", retry);
            }
        }
    };
    const settle = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (touching) return;
            scrolling = false;
            update();
        }, 160);
    };
    const onScroll = () => {
        if (!isProductVideoTouch(win)) {
            warmup.scroll();
            return;
        }
        scrolling = true;
        for (const entry of entries.values()) entry.preview = false;
        if (native) {
            // Scrolling must not force a layout read for every card per event.
            for (const entry of entries.values()) if (entry.action === "play") send(entry, "pause");
        } else update();
        settle();
    };
    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType === "touch") touching = true;
    };
    const onPointerUp = () => {
        touching = false;
        if (scrolling) settle();
        else if (isProductVideoTouch(win) && !doc.hidden) {
            // Retry a browser-blocked initial play inside a real touch gesture.
            update(true);
        }
    };
    const onVisibility = () => {
        syncObserver();
        touching = false;
        scrolling = false;
        clearTimeout(timer);
        update(true);
        warmup.schedule();
    };
    const margin = () => isProductVideoTouch(win) || native ? "0px" : "1800px 0px";
    let rootMargin = margin();
    const makeObserver = () => new IntersectionObserver((changes = []) => {
        if (rootMargin !== "0px") warmup.intersections(changes.filter(change => entries.has(change.target as HTMLElement)));
        update();
    }, { threshold: [0, 0.5, 1], rootMargin });
    let observer = makeObserver();
    function syncObserver() {
        if (rootMargin === margin()) return;
        rootMargin = margin();
        observer.disconnect();
        observer = makeObserver();
        for (const element of entries.keys()) {
            warmup.forget(element);
            observer.observe(element);
        }
    }
    const onResize = () => { syncObserver(); onScroll(); };
    const mount = () => {
        if (mounted) return;
        mounted = true;
        doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
        doc.addEventListener("pointerdown", onPointerDown, { passive: true });
        doc.addEventListener("pointerup", onPointerUp, { passive: true });
        doc.addEventListener("pointercancel", onPointerUp, { passive: true });
        doc.addEventListener("visibilitychange", onVisibility);
        win.addEventListener("resize", onResize, { passive: true });
        win.addEventListener("pageshow", onVisibility);
        mobile.addEventListener("change", onVisibility);
    };
    const unmount = () => {
        if (entries.size) return;
        mounted = false;
        touching = false;
        scrolling = false;
        clearTimeout(timer);
        observer.disconnect();
        doc.removeEventListener("scroll", onScroll, true);
        doc.removeEventListener("pointerdown", onPointerDown);
        doc.removeEventListener("pointerup", onPointerUp);
        doc.removeEventListener("pointercancel", onPointerUp);
        doc.removeEventListener("visibilitychange", onVisibility);
        win.removeEventListener("resize", onResize);
        win.removeEventListener("pageshow", onVisibility);
        mobile.removeEventListener("change", onVisibility);
    };
    return {
        register(element: HTMLElement, callback: Entry["update"]) {
            const entry: Entry = { element, update: callback, action: "reset", preview: false };
            entries.set(element, entry);
            mount();
            observer.observe(element);
            // Initial load, pagination and returning from a product detail also autoplay.
            settle();
            return {
                preview() {
                    entry.preview = true;
                    send(entry, "reset");
                },
                unregister() {
                    send(entry, "reset");
                    observer.unobserve(element);
                    warmup.forget(element);
                    entries.delete(element);
                    unmount();
                },
            };
        },
    };
}

let viewport: ReturnType<typeof createProductVideoViewport> | undefined;
export function productVideoViewport() {
    return viewport ??= createProductVideoViewport(window, document);
}
