/**
 * IntroSplash — 첫 화면 인트로 영상(누르거나 Enter · Space · Escape 로 건너뛰기)
 * ---------------------------------------------------------------------
 * 2026-10-26: 건너뛰기 안내 문구를 화면에 맞게 — 휴대폰(767px 이하) "탭하면", PC "클릭하면".
 *   인트로가 뜨면 판에 초점을 옮겨 Escape 가 바로 먹게(예전에는 먼저 판을 눌러야 키가 먹었음). 영상 · 닫기 동작 그대로
 * 2026-10-29: 영상 목록을 R2(media-admin "인트로" 메뉴, lib/intro-r2.ts)에서 먼저 읽는다 — 켜진 영상 중 무작위(몇 개든).
 *   1.5초 안에 못 읽거나 켜진 영상이 없으면 예전 코드 목록(lib/intro-videos.ts · 2·4·5),
 *   R2 영상이 재생 오류면 예전 목록으로 한 번 더 시도한 뒤 닫는다.
 *   ?introSrc=intro/파일 이면 목록 없이 그 영상(media-admin 사이트 미리보기 — 켜기 전 확인용).
 */
"use client";

import { useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { isAppModeNow } from "@/components/app-shell/useAppMode";
import styles from "@/app/intro.module.css";
import { pickIntroVideo } from "@/lib/intro-videos";
import { loadIntroList, pickFromIntroList } from "@/lib/intro-r2";
// media-admin 사이트 미리보기: ?introSrc=intro/파일 — 켜기 전 영상도 사이트 화면으로(우리 intro 폴더만, 2026-10-29)
import { readIntroPreviewSrc } from "@/lib/site-preview";
import { setIntroActive } from "@/lib/intro-state";

const INTRO_SEEN_KEY = "ddb.intro.seen.v2";
const MIN_INTRO_MS = 2200;

export default function IntroSplash() {
    const { menuLabel: labelText } = useI18n();
    const [visible, setVisible] = useState(false);
    const [isMobile] = useState(() =>
        typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
    );
    const [introVideoSrc, setIntroVideoSrc] = useState("");
    const shownAtRef = useRef(0);
    const introVideoRef = useRef<HTMLVideoElement>(null);
    const introMobileRef = useRef(false);
    const closeTimerRef = useRef<number | null>(null);
    // 인트로 판 — 뜨는 순간 초점(키보드 Escape 로 바로 건너뛰기)
    const splashRef = useRef<HTMLDivElement>(null);
    // R2 영상이 안 나오면 예전 코드 목록으로 바꿀 때 쓸 번호 요청 · 한 번만 바꾸기 표시
    const requestedIdRef = useRef<string | null>(null);
    const fellBackRef = useRef(false);

    useEffect(() => {
        // 모바일 여부 1회 판단 (영상 선택 + 인트로 본 기록 키에 공통 사용)
        const mobile = isMobile;
        introMobileRef.current = mobile;

        const show = () => {
            setIntroActive(true);
            const requested = new URLSearchParams(window.location.search).get("introVideo");
            requestedIdRef.current = requested;
            shownAtRef.current = Date.now();
            setVisible(true);
            // 미리보기로 고른 영상이 있으면 목록 없이 그것(재생 오류면 아래 onError 가 예전 목록으로)
            const previewSrc = readIntroPreviewSrc(window.location.search);
            if (previewSrc) {
                setIntroVideoSrc(previewSrc);
                return;
            }
            // R2 목록(1.5초 안) → 없으면 예전 코드 목록. 그동안은 인트로 배경만 보임
            void loadIntroList().then((list) => {
                const fromR2 = list ? pickFromIntroList(list, requested) : null;
                if (!fromR2) fellBackRef.current = true;
                setIntroVideoSrc(fromR2 ?? pickIntroVideo(requested));
            });
        };

        try {
            const params = new URLSearchParams(window.location.search);
            const introMode = params.get("intro");
            if (introMode === "0") { setIntroActive(false); return; }
            // 앱(앱 틀)에서 쇼핑 탭으로 들어올 때는 인트로 영상 없이 바로 쇼핑 화면 (로컬 시안)
            if (introMode !== "1" && isAppModeNow()) { setIntroActive(false); return; }
            if (introMode === "1") {
                show();
                return;
            }
            if (readIntroPreviewSrc(window.location.search) || params.get("introVideo")) {
                show();
                return;
            }
            if (!mobile) {
                setIntroActive(false);
                return;
            }
            const viewportKey = mobile
                ? `${INTRO_SEEN_KEY}.mobile`
                : `${INTRO_SEEN_KEY}.desktop`;
            if (window.sessionStorage.getItem(viewportKey)) { setIntroActive(false); return; }
            show();
        } catch {
            show();
        }
    }, [isMobile]);

    useEffect(() => {
        if (!visible) return;
        document.body.classList.add("ddb-intro-active");

        // 인트로 뒤의 메인 히어로·견종 배지 영상을 함께 디코딩하면 저사양
        // 기기에서 세 영상이 자원을 다투며 전체 영상이 끊길 수 있다. 인트로가
        // 보이는 동안 실제로 재생 중인 배경 영상만 멈추고 종료 후 다시 잇는다.
        const pausedBackgroundVideos = new Set<HTMLVideoElement>();
        const pauseBackgroundVideo = (video: HTMLVideoElement) => {
            if (video === introVideoRef.current) return;
            if (video.autoplay || !video.paused) pausedBackgroundVideos.add(video);
            video.pause();
        };
        const pauseBackgroundVideos = () => {
            document.querySelectorAll<HTMLVideoElement>("video").forEach(pauseBackgroundVideo);
        };

        // 로딩 중이라 첫 스캔 때 paused=true였던 autoplay 영상도 실제 play가
        // 시작되는 capture 단계에서 즉시 막아 인트로와 디코더를 공유하지 않는다.
        const blockBackgroundPlay = (event: Event) => {
            if (event.target instanceof HTMLVideoElement) pauseBackgroundVideo(event.target);
        };

        document.addEventListener("play", blockBackgroundPlay, true);
        pauseBackgroundVideos();
        const observer = new MutationObserver(pauseBackgroundVideos);
        observer.observe(document.body, { childList: true, subtree: true });

        const keepIntroAtNormalSpeed = () => {
            const video = introVideoRef.current;
            if (!video) return;
            video.defaultPlaybackRate = 1;
            if (video.playbackRate !== 1) video.playbackRate = 1;
            if (document.hidden) {
                video.pause();
            } else {
                void video.play().catch(() => undefined);
            }
        };

        document.addEventListener("visibilitychange", keepIntroAtNormalSpeed);
        keepIntroAtNormalSpeed();
        // 판에 초점 — 화면은 움직이지 않게(preventScroll)
        splashRef.current?.focus({ preventScroll: true });

        return () => {
            observer.disconnect();
            document.removeEventListener("play", blockBackgroundPlay, true);
            document.removeEventListener("visibilitychange", keepIntroAtNormalSpeed);
            document.body.classList.remove("ddb-intro-active");
            if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
            }

            const resumeBackgroundVideos = () => {
                pausedBackgroundVideos.forEach((video) => {
                    if (video.isConnected) void video.play().catch(() => undefined);
                });
            };

            // 숨겨진 탭에서 디코딩을 재개하지 않는다. StrictMode의 effect probe로
            // 곧바로 다시 active가 된 경우에도 불필요한 play/pause 왕복을 피한다.
            queueMicrotask(() => {
                if (document.body.classList.contains("ddb-intro-active")) return;
                if (!document.hidden) {
                    resumeBackgroundVideos();
                    return;
                }
                const resumeWhenVisible = () => {
                    if (document.hidden) return;
                    document.removeEventListener("visibilitychange", resumeWhenVisible);
                    if (!document.body.classList.contains("ddb-intro-active")) resumeBackgroundVideos();
                };
                document.addEventListener("visibilitychange", resumeWhenVisible);
            });
        };
    }, [visible]);

    const markSeen = () => {
        try {
            const viewportKey = introMobileRef.current
                ? `${INTRO_SEEN_KEY}.mobile`
                : `${INTRO_SEEN_KEY}.desktop`;
            window.sessionStorage.setItem(viewportKey, "1");
        } catch {
            // Non-critical; the splash can still close for this render.
        }
    };

    const close = () => {
        markSeen();
        setVisible(false);
        setIntroActive(false);
    };

    const closeAfterMinimum = () => {
        const elapsed = Date.now() - shownAtRef.current;
        const remaining = Math.max(0, MIN_INTRO_MS - elapsed);
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(close, remaining);
    };

    if (!visible || !introVideoSrc) return null;

    return (
        <div
            ref={splashRef}
            className={styles.splash}
            onClick={close}
            onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " " || event.key === "Escape") close();
            }}
            role="button"
            tabIndex={0}
            aria-label={labelText("인트로 건너뛰기")}
        >
            <div className={styles.videoFrame}>
                <video
                    ref={introVideoRef}
                    src={introVideoSrc || undefined} /* 목록 읽는 동안은 비워 둠(빈 주소 오류로 닫히지 않게) */
                    autoPlay
                    muted
                    playsInline
                    preload="auto"
                    onPlaying={markSeen}
                    onCanPlay={(event) => {
                        event.currentTarget.defaultPlaybackRate = 1;
                        event.currentTarget.playbackRate = 1;
                        if (document.hidden) {
                            event.currentTarget.pause();
                        } else {
                            void event.currentTarget.play().catch(() => undefined);
                        }
                    }}
                    onRateChange={(event) => {
                        if (event.currentTarget.playbackRate !== 1) event.currentTarget.playbackRate = 1;
                    }}
                    onEnded={closeAfterMinimum}
                    onError={() => {
                        if (!introVideoSrc) return; // 아직 고르는 중
                        // R2 영상이 안 나오면 예전 코드 목록 영상으로 한 번 더, 그것도 안 되면 닫기
                        if (!fellBackRef.current && introVideoSrc) {
                            fellBackRef.current = true;
                            setIntroVideoSrc(pickIntroVideo(requestedIdRef.current));
                            return;
                        }
                        closeAfterMinimum();
                    }}
                />
            </div>
            {/* 휴대폰은 "탭하면", PC 는 "클릭하면"(isMobile = 처음 열 때 767px 이하) */}
            <span className={styles.skipText}>{labelText(isMobile ? "탭하면" : "클릭하면")} {labelText("바로 쇼핑하기")}</span>
        </div>
    );
}
