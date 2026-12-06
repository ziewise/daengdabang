"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type ChangeEvent } from "react";
import {
    fallbackHeroWeather,
    getHeroSeason,
    normalizeHeroWeather,
    resolveHeroScene,
    type HeroContext,
    type HeroWeather,
} from "@/lib/hero-assets";
import {
    HERO_AUTO_REGION_ID,
    HERO_WEATHER_REGION_OPTIONS,
    fetchHeroWeatherReport,
    heroWeatherSummary,
    type HeroWeatherReport,
} from "@/lib/hero-weather";
import { useI18n } from "@/lib/i18n";
// 우리 영상 매핑 — 협업자 날씨/시간 감지 결과로 여름 영상 24종(PC/모바일) 중 선택,
// 그리고 그 영상 속 강아지 견종에 맞는 얼굴 배지 영상 선택
import { pickHeroBreed, pickHeroBreedVideo, pickHeroVideoCandidates } from "@/lib/hero-summer-video";
// 달별 시간대 표(해 뜨고 지는 시각 기준) · R2 후보 주소를 앞에서부터 재생(2026-10-28)
import { getHeroDaylightBucket } from "@/lib/hero-daylight";
import { useHeroVideoSource } from "./useHeroVideoSource";
import { useHeroMedia } from "./useHeroMedia";
// media-admin 사이트 미리보기 · 확인용 주소: ?heroSeason · heroTime 고정, ?heroSrc 교체 전 영상 먼저(2026-10-29)
import { readHeroPreview } from "@/lib/site-preview";
// 워터마크(✦)를 브라우저 크기와 무관하게 동적 추적해 덮는 견종 얼굴 배지
import WatermarkBadge from "./WatermarkBadge";
// 펫렌즈 모달 런처 — 배지 클릭 시 펫렌즈 실행(Header·FloatingDock 과 동일한 런처)
import { usePetLensModal } from "@/components/petlens/PetLensModalLauncher";

const DEFAULT_CONTEXT: HeroContext = {
    weather: "clear",
    season: "summer",
    timeBucket: "day",
};
const HERO_REGION_STORAGE_KEY = "ddb.hero.weather.region.v1";
const HERO_REGION_CHANGE_EVENT = "ddb:hero-weather-region-change";
const KOREAN_HERO_WEATHER_REGIONS = HERO_WEATHER_REGION_OPTIONS.filter((region) => region.countryCode === "KR");
let inMemoryHeroRegion = HERO_AUTO_REGION_ID;

function normalizeStoredHeroRegion(value: string | null | undefined): string {
    const normalized = value?.trim().toLowerCase();
    if (!normalized || normalized === HERO_AUTO_REGION_ID) return HERO_AUTO_REGION_ID;
    return KOREAN_HERO_WEATHER_REGIONS.some((region) => region.id === normalized)
        ? normalized
        : HERO_AUTO_REGION_ID;
}

function readStoredHeroRegion(): string {
    try {
        inMemoryHeroRegion = normalizeStoredHeroRegion(window.localStorage.getItem(HERO_REGION_STORAGE_KEY));
        return inMemoryHeroRegion;
    } catch {
        return inMemoryHeroRegion;
    }
}

function writeStoredHeroRegion(regionId: string) {
    inMemoryHeroRegion = normalizeStoredHeroRegion(regionId);
    try {
        window.localStorage.setItem(HERO_REGION_STORAGE_KEY, inMemoryHeroRegion);
    } catch {
        // The region is only a convenience preference; weather still falls back safely.
    }
    window.dispatchEvent(new Event(HERO_REGION_CHANGE_EVENT));
}

function subscribeStoredHeroRegion(onStoreChange: () => void) {
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(HERO_REGION_CHANGE_EVENT, onStoreChange);
    return () => {
        window.removeEventListener("storage", onStoreChange);
        window.removeEventListener(HERO_REGION_CHANGE_EVENT, onStoreChange);
    };
}

const getServerHeroRegionSnapshot = () => null;
const getClientHeroRegionSnapshot = () => readStoredHeroRegion();

function readManualHeroWeather(): HeroWeather | null {
    try {
        const params = new URLSearchParams(window.location.search);
        return (
            normalizeHeroWeather(params.get("heroWeather")) ??
            normalizeHeroWeather(window.localStorage.getItem("ddb.hero.weather"))
        );
    } catch {
        return null;
    }
}

function parseOpenMeteoLocalDate(value: string | null | undefined): Date | null {
    if (!value) return null;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!match) return null;
    const [, year, month, day, hour, minute] = match;
    return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
}

function resolveClientContext(weatherOverride?: HeroWeather, basisDate?: Date | null): HeroContext {
    const now = basisDate ?? new Date();
    const season = getHeroSeason(now);
    const timeBucket = getHeroDaylightBucket(now); // 달마다 다른 시간대(예전 시계 고정 17–21 저녁 대신)
    const weather = weatherOverride ?? readManualHeroWeather() ?? fallbackHeroWeather(season);
    // 주소에 계절 · 시간대 고정이 있으면 그것으로(media-admin 미리보기 · 확인용 주소 전용, 일반 방문자는 없음)
    const preview = readHeroPreview(window.location.search);

    return { weather, season: preview.season ?? season, timeBucket: preview.timeBucket ?? timeBucket };
}

function localizedSceneLabel(key: string, fallback: string, locale: "ko" | "en") {
    if (locale === "ko") return fallback;
    const base = key.split("-")[0];
    return {
        snow: "Snowy walk",
        storm: "Heavy rain caution",
        rain: "Rainy walk",
        drizzle: "Light rain walk",
        fog: "Misty walk",
        wind: "Breezy walk",
        cloudy: "Cloudy walk",
        clear: "Walk-ready weather",
    }[base] || "Walk-ready weather";
}

export default function HeroSection() {
    const { ref: heroRef, active: mediaActive } = useHeroMedia();
    // 펫렌즈 모달 열기 — 히어로 배지 클릭 시 실행
    const { open: openPetLens } = usePetLensModal();
    const { locale } = useI18n();
    const storedWeatherRegion = useSyncExternalStore(
        subscribeStoredHeroRegion,
        getClientHeroRegionSnapshot,
        getServerHeroRegionSnapshot,
    );
    const regionReady = storedWeatherRegion !== null;
    const weatherRegion = storedWeatherRegion ?? HERO_AUTO_REGION_ID;
    const [context, setContext] = useState<HeroContext>(DEFAULT_CONTEXT);
    const [weatherReport, setWeatherReport] = useState<HeroWeatherReport | null>(null);
    const [videoRegion, setVideoRegion] = useState<string | null>(null);
    // 교체 전 영상 미리보기 주소(?heroSrc — 없으면 null, 화면 시작 뒤에만 읽어 서버 HTML 과 첫 화면을 맞춤)
    const [previewSrc, setPreviewSrc] = useState<string | null>(null);
    // 모바일(세로) 여부 — 9:16 영상, 데스크탑은 16:9 영상
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const mq = window.matchMedia("(max-width: 767px)");
        const update = () => setIsMobile(mq.matches);
        update();
        mq.addEventListener("change", update);
        return () => mq.removeEventListener("change", update);
    }, []);

    useEffect(() => {
        if (!regionReady) return;

        let active = true;
        // Paint the poster and shop controls first. Use a local scene if weather is slow.
        const fallback = window.setTimeout(() => setVideoRegion(weatherRegion), 1600);

        async function refreshWeather() {
            await Promise.resolve();
            if (!active) return;

            const manualWeather = readManualHeroWeather();
            const preview = readHeroPreview(window.location.search).src;
            setPreviewSrc(preview);
            setContext(resolveClientContext(manualWeather ?? undefined));
            setWeatherReport(null);
            if (manualWeather || preview) setVideoRegion(weatherRegion);
            if (manualWeather) return;

            const report = await fetchHeroWeatherReport({ regionId: weatherRegion });
            if (!active) return;
            window.clearTimeout(fallback);
            setVideoRegion(weatherRegion);
            if (!report) return;
            setWeatherReport(report);
            setContext(resolveClientContext(report.weather, parseOpenMeteoLocalDate(report.localTime)));
        }

        void refreshWeather();

        return () => {
            active = false;
            window.clearTimeout(fallback);
        };
    }, [regionReady, weatherRegion]);

    function handleWeatherRegionChange(event: ChangeEvent<HTMLSelectElement>) {
        const nextRegion = normalizeStoredHeroRegion(event.target.value);
        writeStoredHeroRegion(nextRegion);
    }

    const scene = useMemo(() => resolveHeroScene(context), [context]);
    // 협업자가 감지한 날씨/시간 → 우리 가을 영상 주소 (PC/모바일, 2026-10-28 여름에서 교체 · R2 media.daengdabang.com 에서 받음)
    // R2 hero/{계절}/{시간}_{날씨}_{기기}.mp4 → 없으면 대신하기 순서 → 예전 가을 영상(파일이 없으면 onError 로 다음)
    // 교체 전 미리보기 영상이 있으면 맨 앞(없는 파일이면 onError 로 원래 순서로 넘어감)
    const heroCandidates = pickHeroVideoCandidates(context, isMobile);
    const heroVideoSource = useHeroVideoSource(previewSrc ? [previewSrc, ...heroCandidates] : heroCandidates);
    const heroVideo = heroVideoSource.src;
    const playScene = mediaActive && videoRegion === weatherRegion;
    const heroBreed = pickHeroBreed(context.weather, context.timeBucket);
    // 그 영상 속 강아지 견종에 맞는 얼굴 배지 영상 (가을: 아침 맑음·흐림 푸들 · 밤 비 불독, 나머지 기본 견종 / 로그인 펫 견종은 추후)
    const heroBreedVideo = pickHeroBreedVideo(context.weather, context.timeBucket);
    const weatherSummary = heroWeatherSummary(weatherReport, locale);
    const sceneLabel = localizedSceneLabel(scene.key, scene.label, locale);

    return (
        <section ref={heroRef} data-hero-breed={heroBreed} className="hero-shell relative isolate overflow-hidden bg-neutral-950 text-white">
            <div className="absolute inset-0">
                <div className="hero-video-scene" aria-hidden="true">
                    {/* 가을 영상 16종(맑음·비 × 시간 4 × PC/모바일, 흐림은 맑음 영상) 중 선택.
                        key={heroVideo} 로 날씨/시간/기기 바뀌면 영상 자동 교체.
                        첫 장면은 작은 공용 포스터. 인트로가 끝나고 화면에 보일 때 영상 주소를 붙인다.
                        모바일(9:16): scale 확대 없이 object-position "center bottom" 으로 영상 전체를 노출.
                        (예전엔 scale 1.1 + top 정렬로 워터마크 ✦ 를 화면 밖으로 잘라냈으나, 강아지·인물의
                        발 아래까지 함께 잘려 "아래가 잘린다"는 피드백 → scale 제거. 영상 맨 하단 워터마크는
                        섹션 하단의 흰색 그라데이션(아래 div, h-32)이 자연스럽게 덮어 가린다.)
                        PC(16:9)는 협업자 기본 유지(워터마크는 배지가 동적 추적해 가림). */}
                    <video
                        key={heroVideo}
                        src={playScene ? heroVideo : undefined}
                        poster="/images/ui/shop-hero-poster.webp"
                        autoPlay
                        muted
                        loop
                        playsInline
                        preload="none"
                        className="hero-scene-media"
                        style={isMobile ? { objectPosition: "center bottom" } : undefined}
                        onError={heroVideoSource.onError}
                    />
                </div>
                {/* 배경 위 어두운 그라데이션 overlay 제거 — 배경 원본 톤 유지 */}
                {/* 날씨 효과 오버레이(빗금·눈·안개·구름) 렌더 제거 — 영상 자체에 날씨가
                    표현돼 있어 중복이라 끔. 협업자 엔진(hero-assets 의 scene.effect)은
                    그대로 두고, 여기서 오버레이 div 만 렌더하지 않는다. */}
                {/* 견종 얼굴 영상 배지 — 워터마크(✦)를 브라우저 크기와 무관하게 동적 추적해 덮는다.
                    영상 object-position(posX/posY)까지 반영해 object-cover 변환하므로, 창을 확대/축소/줌
                    해도 영상의 실제 크롭을 따라가 배지가 워터마크에서 벗어나지 않는다.
                    PC: "center bottom"(posX 0.5, posY 1) / 모바일: "top center"(posY 0, 세로는 꽉 차 무관).
                    sizeRatio 0.12 로 키워 영상마다 조금씩 다른 워터마크 위치 편차도 흡수한다. */}
                {/* 견종 얼굴 배지.
                    PC(16:9): 워터마크(88%, 78%)를 배지가 동적 추적해 가린다.
                    모바일(9:16): 위 video 에서 영상 하단을 잘라내 워터마크가 안 보이므로, 배지는
                    "가림"이 아니라 "재미 요소"다. 잘 보이고 화면 하단에 안 잘리는 우측 중하단(78%)에 둔다. */}
                <WatermarkBadge
                    playbackActive={playScene}
                    src={heroBreedVideo}
                    xRatio={isMobile ? 0.82 : 0.88}
                    yRatio={isMobile ? 0.58 : 0.78}
                    sizeRatio={isMobile ? 0.2 : 0.12}
                    videoAspect={isMobile ? 9 / 16 : 16 / 9}
                    posX={0.5}
                    posY={isMobile ? 0 : 1}
                    onClick={openPetLens}
                />
                {/* 하단 그라데이션 — 다음 섹션 전환 + 영상 맨 하단 워터마크(✦) 가림.
                    모바일은 더 높고(h-44) 진하게(via 65%) 해서 svh 가 작아도 워터마크가 비치지 않게 한다. */}
                <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#f7f8fb] via-[#f7f8fb]/65 to-transparent sm:h-32 sm:via-[#f7f8fb]/45" />
            </div>

            <div className="hero-content-stage relative z-10 mx-auto flex max-w-[1280px] flex-col justify-start px-4 pt-6 pb-20 md:px-6 md:py-20 md:justify-center">
                {/* 모바일: 배지 줄은 위, 문구(컬렉션 이름 · 제목)는 히어로 왼쪽 아래로 — 영상을 덜 가리게(2026-11-10 사용자).
                    이 판이 히어로 높이만큼 늘어나고(flex-1) 문구 묶음이 mt-auto 로 아래에 붙는다. PC(md 이상)는 예전 그대로 */}
                <div className="flex max-w-[720px] flex-1 flex-col md:block md:flex-none">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-neutral-900/40 px-3 py-1 text-xs font-black text-white ring-1 ring-white/20 backdrop-blur">
                            {sceneLabel}
                        </span>
                        {/* 계절 · 시간 배지(예: 가을 아침)는 PC · 모바일 모두 뺌(2026-11-10 사용자) — 영상 고르기는 계절 · 시간 그대로 씀 */}
                        {/* 날씨 지역 알약 — 터치 기기는 12px 글자 알약(hero-region-pick-text)을 보여 주고 그 위에 16px 투명 선택칸을 덮음
                            (아이폰이 16px 보다 작은 선택칸을 누르면 화면을 확대하고 안 돌아옴 · 2026-11-17). PC 는 예전 선택칸 그대로 */}
                        <span className="hero-region-pick">
                        <span className="hero-region-pick-text" aria-hidden="true">
                            {weatherRegion === HERO_AUTO_REGION_ID
                                ? (locale === "en" ? "Current location" : "현재 위치")
                                : (() => {
                                      const picked = KOREAN_HERO_WEATHER_REGIONS.find((region) => region.id === weatherRegion);
                                      return picked ? (locale === "en" ? picked.nameEn || picked.name : picked.name) : (locale === "en" ? "Current location" : "현재 위치");
                                  })()}
                        </span>
                        <select
                            className="hero-region-select"
                            value={weatherRegion}
                            onChange={handleWeatherRegionChange}
                            aria-label={locale === "en" ? "Hero weather region" : "히어로 날씨 지역"}
                            disabled={!regionReady}
                        >
                            <option value={HERO_AUTO_REGION_ID}>
                                {locale === "en" ? "Current location" : "현재 위치"}
                            </option>
                            {KOREAN_HERO_WEATHER_REGIONS.map((region) => (
                                <option key={region.id} value={region.id}>
                                    {locale === "en" ? region.nameEn || region.name : region.name}
                                </option>
                            ))}
                        </select>
                        </span>
                        {weatherSummary && (
                            <span className="rounded-full bg-neutral-900/40 px-3 py-1 text-xs font-black text-white ring-1 ring-white/20 backdrop-blur">
                                {weatherSummary}
                            </span>
                        )}
                        {/* 펫렌즈 진입은 우하단 플로팅 FAB(FloatingDock)로 이동 — 히어로 버튼 제거 */}
                    </div>
                    {/* hero-title-lockup(flex) 제거 — 라벨/제목을 세로로, 왼쪽 끝선 정렬 */}
                    {/* 모바일은 mt-auto 로 히어로 왼쪽 아래 · 11-10 사용자 "좀 더 아래로 · 영상을 덜 가리게" — 제목 아래가 히어로 끝에서 64px
                        (판 아래 여백 96px[globals.css] 에서 -mb-8 로 32px 당김). 흰 그라데이션 위지만 글자 그림자로 읽힘 · 강아지 · 사람 얼굴을 안 가림 */}
                    <div className="-mb-8 mt-auto md:mb-0 md:mt-4">
                        {/* 컬렉션 라벨 */}
                        <p className="text-xs font-black uppercase tracking-[0.25em] text-white md:text-sm [text-shadow:0_1px_3px_rgb(0_0_0_/_75%),0_2px_12px_rgb(0_0_0_/_55%)]">
                            댕다방 · COLLECTION
                        </p>
                        {/* 메인 카피 — 첨부 이미지 색상: 윗줄 흰색, 아랫줄 핑크. 밝은 배경 가독성 위해 다중 text-shadow */}
                        <h1
                            className="mt-3 font-black leading-[1.08]"
                            aria-label={locale === "en" ? "Every day made special for your dog" : "매일이 더 특별한 댕댕이의 일상"}
                        >
                            <span className="block text-4xl text-white md:text-6xl [text-shadow:0_2px_5px_rgb(0_0_0_/_80%),0_5px_28px_rgb(0_0_0_/_50%)]">
                                {locale === "en" ? "Every day made special" : "매일이 더 특별한"}
                            </span>
                            <span className="block text-4xl text-aurora-pink md:text-6xl [text-shadow:0_2px_6px_rgb(0_0_0_/_45%),0_5px_22px_rgb(0_0_0_/_30%)]">
                                {locale === "en" ? "for your dog" : "댕댕이의 일상"}
                            </span>
                        </h1>
                        <a href="/?intro=1" className="mt-3 inline-flex min-h-11 w-fit items-center rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white hover:bg-black/65 focus-visible:outline-2 md:min-h-0">
                            {locale === "en" ? "Watch intro" : "인트로 보기"}
                        </a>
                    </div>
                </div>
            </div>
        </section>
    );
}
