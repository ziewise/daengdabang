/**
 * ProductCard — 공용 상품 카드 (영상 호버 지원)
 * ---------------------------------------------------------------------
 * 사용처: 모든 페이지의 상품 카드 (메인 베스트/신상품, /products, /category, ...)
 *
 * 영상 호버:
 *   - 데스크톱: 마우스 호버 시 영상 페이드 인 + 자동 재생
 *   - 모바일: 스크롤 정지 후 보이는 영상 자동 재생, 탭하면 바로 상세 이동
 *   - 영상 없으면 정적 이미지만
 *
 * 영상 호버는 미래에 모든 상품이 영상 갖게 될 것을 전제로 일관 적용.
 * sync-images.mjs 가 products/{folder}/video.mp4 감지 시 catalog.video 자동 채움.
 */
"use client";
import { reviewSellerLabel } from "@/lib/catalog/review-groups";

import { useState } from "react";
import Link from "@/components/site/IntentLink";
import type { CatalogProduct } from "@/lib/catalog";
import { getBestRank, isNewProduct } from "@/lib/catalog/card-badges";
import { catalogPriceBadgeClass, catalogPriceBadgeLabel } from "@/lib/catalog/price-badge";
import { productHref } from "@/lib/product-url";
import { productCardImage } from "@/lib/catalog/card-image";
import { useStore } from "@/lib/store";            // 운영 사이트 위시리스트 기능
import { useI18n } from "@/lib/i18n";
import bestStyles from "@/components/main/best.module.css";
import VideoBrandOverlay from "@/components/products/VideoBrandOverlay";
import { hoverVideoFraming, hoverVideoStyle } from "@/lib/catalog/hover-video-framing";
import ProductColorImage from "@/components/products/ProductColorImage";
import { useProductVideo } from "@/components/products/useProductVideo";
import { productPurchaseState, purchaseStateLabel } from "@/lib/catalog/inventory";
import { useLiveInventoryProduct } from "@/lib/catalog/live-inventory";

interface Props {
    product: CatalogProduct;
    /** NEW 배지 강제 — undefined 면 자동 (큐레이션 신상품 리스트로 판단) */
    showNewBadge?: boolean;
    /** 베스트 랭킹 강제 표시 — 명시 안 하면 자동(getBestRank) */
    rank?: number;
    /** 랭킹 표시 스타일 — "large" (베스트 페이지) | "label" (다른) | "off" */
    rankStyle?: "large" | "label" | "off";
    sizeClass?: string;
}

export default function ProductCard({
    product,
    showNewBadge,
    rank,
    rankStyle = "label",
    sizeClass,
}: Props) {
    const p = useLiveInventoryProduct(product);
    const { toggleWishlist, isWished } = useStore();   // 운영 사이트 위시리스트
    const { locale, t, productName, formatPrice, optionName } = useI18n();
    const wished = isWished(p.id);
    const effectiveRank = rank ?? getBestRank(p);
    const shouldShowNew = showNewBadge ?? isNewProduct(p);
    const showBest = effectiveRank !== null && rankStyle !== "off";
    const detailHref = productHref(p);                 // 운영 사이트 라우트(/product/{slug})
    const displayName = productName(p);
    const purchaseState = productPurchaseState(p);
    const hasDiscount = p.discountRate > 0 && p.originalPrice !== null;
    const priceBadgeLabel = catalogPriceBadgeLabel(p.priceBadgeKind, locale);
    const priceBadgeClass = catalogPriceBadgeClass(p.priceBadgeKind, true);
    const colors = p.colors ?? [];
    const [colorIdx, setColorIdx] = useState<number | null>(null);
    const selectedColor = colorIdx === null ? undefined : colors[colorIdx];
    // 카드 사진: 고른 색상 사진 → 카드용 크림 사진(productCardImage — 없으면 대표 사진)
    const thumbnail = selectedColor?.image || productCardImage(p);
    const nativeApp = typeof navigator !== "undefined" && /\bDDBNative\//.test(navigator.userAgent);

    // ===== 영상 호버 로직 =====
    const { videoRef, videoActive, activate, deactivate, previewColor, ...videoEvents } = useProductVideo(p.video, true);
    const hasVideo = !!p.video;
    const playOnce = (p.raw?.videoProvider === "ddb_original_video_editor"
        || p.raw?.videoZiewcraftIdentity?.kind === "ziewcraft_human_review_single_4s.v1"
        || p.raw?.videoZiewcraftIdentity?.kind === "ziewcraft_owner_delegated_ai.v1")
        && p.raw.videoPlaybackMode === "once_hold_last_frame";
    const videoCaption = playOnce && p.folder === "hugo_icecream_salmon"
        ? (locale === "en" ? "Salmon flavour shown" : "연어 맛 사용 영상") : undefined;

    return (
        <article
            data-pet-product="true"
            data-pet-name={displayName}
            data-pet-category={p.category}
            data-pet-subcategory={p.subcategory}
            data-pet-href={detailHref}
            className={`block bg-white rounded-2xl overflow-hidden shadow-card hover:shadow-hover hover:-translate-y-1 transition-all ${sizeClass ?? ""}`}
        >
            {/* 이미지 영역 — 영상 호버 인터랙션 영역 */}
            <div
                onMouseEnter={activate}
                onMouseLeave={deactivate}
                onFocus={activate}
                onBlur={deactivate}
                className={`relative aspect-square overflow-hidden ${thumbnail ? "bg-white" : bestStyles[`ph${p.ph}`]}`}
            >
                <Link
                    href={detailHref}
                    prefetch={nativeApp ? false : undefined}
                    scroll={nativeApp ? false : undefined}
                    aria-label={`${displayName} ${t("detailInfo")}`}
                    className="absolute inset-0 flex cursor-pointer items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-indigo-600"
                >
                    {thumbnail ? (
                        <ProductColorImage
                            src={thumbnail}
                            color={selectedColor}
                            alt={selectedColor ? `${displayName} · ${optionName(p.folder, selectedColor.name)}` : displayName}
                            sizes="(max-width: 640px) 160px, (max-width: 768px) 200px, 230px"
                            className="object-contain opacity-100"
                        />
                    ) : (
                        <i className={`fa-solid ${p.icon} text-4xl md:text-5xl text-white/95 drop-shadow-md`} />
                    )}

                {/* Load videos on hover or visible mobile playback, keeping
                    offscreen videos from competing with product photos. */}
                    {hasVideo && (
                        <video
                            ref={videoRef}
                            src={p.video}
                            poster={thumbnail}
                            style={{ ...hoverVideoStyle(p.video), visibility: videoActive ? "visible" : "hidden" }}
                            data-hover-video-fit="cover"
                            muted
                            loop={false}
                            playsInline
                            preload="none"
                            {...videoEvents}
                            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 [@media(hover:hover)_and_(pointer:fine)]:duration-100 pointer-events-none ${videoActive ? "opacity-100" : "opacity-0"}`}
                        />
                    )}
                    {hasVideo && videoActive && <VideoBrandOverlay src={p.video} forceOverlay={hoverVideoFraming(p.video)?.restoreBrandOverlay} />}
                    {hasVideo && videoActive && videoCaption && (
                        <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-white/95 px-2 py-1 text-[10px] text-neutral-700">{videoCaption}</span>
                    )}

                {/* 좌상단 배지 — BEST + NEW */}
                    {(showBest || shouldShowNew) && (
                    <div className="absolute top-2 left-2 z-[1] flex flex-col gap-1 items-start pointer-events-none">
                        {showBest && (
                            rankStyle === "large" ? (
                                <span className="min-w-[26px] h-[26px] px-1.5 rounded-md bg-foreground/85 text-white text-xs font-black flex items-center justify-center backdrop-blur-sm shadow-md">
                                    {effectiveRank}
                                </span>
                            ) : (
                                <span className="px-1.5 py-0.5 rounded-full bg-gradient-to-r from-danger to-orange-500 text-white text-[9px] font-black tracking-wider shadow">
                                    BEST
                                </span>
                            )
                        )}
                        {shouldShowNew && (
                            <span className="px-1.5 py-0.5 rounded-full bg-gradient-to-r from-aurora-indigo to-aurora-pink text-white text-[9px] font-black tracking-wider shadow">
                                NEW
                            </span>
                        )}
                    </div>
                    )}
                </Link>

                {/* 찜 버튼 — 운영 사이트 위시리스트 기능 연결 (모양은 초기 우상단 작은 원형) */}
                <button
                    type="button"
                    onClick={() => {
                        toggleWishlist(p.id);
                    }}
                    className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-white/95 hover:bg-white shadow-card flex items-center justify-center"
                    aria-label={wished ? t("wishlistRemove") : t("wishlistAdd")}
                >
                    <i className={`fa-heart text-xs ${wished ? "fa-solid text-rose-500" : "fa-regular text-neutral-400"}`} />
                </button>

            </div>

            {colors.length > 0 && (
                <div className="border-b border-neutral-100 px-2 pb-1 pt-2 md:px-3">
                    <div
                        role="group"
                        aria-label={`${displayName} ${locale === "en" ? "color preview" : "색상 미리보기"}`}
                        className="flex gap-0.5 overflow-x-auto pb-1"
                    >
                        {colors.map((color, idx) => (
                            <button
                                key={`${color.name}-${idx}`}
                                type="button"
                                aria-label={`${optionName(p.folder, color.name)} ${locale === "en" ? "preview" : "미리보기"}`}
                                aria-pressed={idx === colorIdx}
                                title={optionName(p.folder, color.name)}
                                onClick={() => {
                                    previewColor();
                                    setColorIdx(current => current === idx ? null : idx);
                                }}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-600"
                            >
                                <span className={`relative h-7 w-7 overflow-hidden rounded-full ${idx === colorIdx ? "ring-2 ring-indigo-600 ring-offset-2" : "ring-1 ring-neutral-300 hover:ring-indigo-300"}`}>
                                    <ProductColorImage src={color.chip || color.image} color={color} alt="" sizes="28px" className="object-cover" />
                                </span>
                            </button>
                        ))}
                    </div>
                    <p aria-live="polite" className="min-h-4 px-1 text-[10px] leading-4 text-neutral-600">
                        {selectedColor?.name ?? (locale === "en" ? `${colors.length} colors` : `${colors.length}가지 색상`)}
                    </p>
                </div>
            )}

            {/* 정보 영역 — 상세 페이지로 이동 */}
            <Link href={detailHref} prefetch={nativeApp ? false : undefined} scroll={nativeApp ? false : undefined} className="block hover:bg-neutral-50/40 transition-colors">
                <div className="p-3 md:p-4">
                    <p className="text-[10px] font-extrabold tracking-wider text-aurora-indigo mb-1 uppercase">
                        {p.brandEn || p.brandKo}
                    </p>
                    <p className="text-xs md:text-sm font-bold line-clamp-2 mb-2 min-h-[2.6em]">
                        {displayName}
                    </p>
                    {!purchaseState.purchasable && <p data-inventory-state={purchaseState.state} className="mt-1 text-xs font-black text-rose-700">{purchaseStateLabel(purchaseState, locale)}</p>}

                    {/* 가격 — 할인 row 는 항상 공간 차지 (카드 높이 일관) */}
                    <div className="text-right">
                        <div className="flex items-center justify-end gap-1.5 mb-0.5 h-[14px] md:h-[16px]">
                            {hasDiscount && p.originalPrice && (
                                <>
                                    <span className="text-[11px] md:text-xs font-extrabold text-danger">
                                        {p.discountRate}%
                                    </span>
                                    <span className="text-[10px] md:text-[11px] text-neutral-400 line-through decoration-rose-300 decoration-2">
                                        {formatPrice(p.originalPrice)}
                                    </span>
                                </>
                            )}
                        </div>
                        <div className="flex min-h-[42px] min-w-0 flex-col items-end justify-end gap-0.5 md:min-h-[24px] md:flex-row md:items-baseline md:gap-1.5">
                            <span className={priceBadgeClass}>
                                {priceBadgeLabel}
                            </span>
                            <p className="ddb-crayon-price max-w-full whitespace-nowrap text-lg md:text-xl">
                                {formatPrice(p.price)}
                            </p>
                        </div>
                    </div>

                    {/* 평점 + 리뷰 수 — 항상 자리 (리뷰 0 시 빈 영역) */}
                    <div className="flex min-h-8 flex-wrap items-center justify-end gap-x-1 mt-1.5 text-[10px] md:text-[11px] text-neutral-500">
                        {(p.externalReviewCount ?? 0) > 0 && (
                            <>
                                <span>{locale === "en" ? "댕다방 store on Naver reviews" : "네이버 댕다방 스토어 후기"}</span>
                                <i className="fa-solid fa-star text-amber-400" />
                                <span className="font-bold text-neutral-700">{p.externalReviewAverage?.toFixed(1) ?? '—'}</span>
                                <span className="text-neutral-400">({p.externalReviewCount})</span>
                                <span className="basis-full text-right">{reviewSellerLabel(p.externalReviewUrl, locale === "en")}</span>
                            </>
                        )}
                    </div>
                </div>
            </Link>
        </article>
    );
}
