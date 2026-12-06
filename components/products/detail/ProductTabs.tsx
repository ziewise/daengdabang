"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import ProductReviewPanel from "./ProductReviewPanel";
import Image from "next/image";
import NearbyMedia from "@/components/site/NearbyMedia";
import ManufacturerProductGuide from "./ManufacturerProductGuide";
import { guideDescription } from "@/lib/catalog/manufacturer-guide";
import type { CatalogProduct } from "@/lib/catalog";
import { useI18n } from "@/lib/i18n";
import { openChatWidget } from "@/lib/chat-widget-events";
import ProductDeliveryReturnPolicy from "@/components/products/detail/ProductDeliveryReturnPolicy";
import { englishDetailPhotos, englishDetailSections } from "@/lib/catalog/english-detail-sections";
import { getProductDetailContent } from "@/lib/catalog/product-detail-content";
// 후기 탭(2026-11-17 사용자 "하나의 후기 탭에서 나눠지게") — 댕다방 구매 후기(PurchaseReviews) | 네이버 스토어 후기(ReviewContent)
// 10-25 크레파스 시안(ProductOwnReviews)은 개발 서버 + ?rvpreview=1 + 웹 화면에서만 — 배포 빌드에는 안 보임
import PurchaseReviews from "@/components/reviews/PurchaseReviews";
import ProductOwnReviews from "@/components/reviews/ProductOwnReviews";
import { useReviewPreview, PREVIEW_SUMMARY } from "@/lib/reviews-preview";
import { useWebScreen } from "@/hooks/useWebScreen";

type SectionKey = "detail" | "review" | "qna";

interface Props {
    product: CatalogProduct;
}

export default function ProductTabs({ product: p }: Props) {
    const [active, setActive] = useState<SectionKey>("detail");
    const { t, locale, productName, optionName } = useI18n();
    const previewMode = useReviewPreview();
    const webScreen = useWebScreen();
    const ownPreview = previewMode !== "off" && webScreen && locale !== "en";
    // 후기 탭 안 두 갈래 — 처음엔 댕다방 구매 후기, 댕다방 후기가 0개이고 네이버 후기가 있으면 네이버 쪽을 먼저 보여 줌(손님이 고르기 전까지만)
    const [reviewView, setReviewView] = useState<"own" | "external">("own");
    const viewTouched = useRef(false);
    const pickReviewView = (view: "own" | "external") => { viewTouched.current = true; setReviewView(view); };
    const [serverOwnCount, setServerOwnCount] = useState<number | undefined>(undefined);
    const onOwnSummary = useCallback((summary: { count: number }) => setServerOwnCount(summary.count), []);
    // 댕다방 후기 수 — 시안 미리보기면 예시 수, 아니면 서버에서 불러온 뒤에 채워짐(그 전엔 숫자 없음)
    const ownCount = ownPreview ? (previewMode === "empty" ? 0 : PREVIEW_SUMMARY.count) : serverOwnCount;
    const externalCount = p.externalReviewCount ?? 0;
    const hasStoreReviews = externalCount > 0 || !!p.relatedExternalReviewProducts?.length;
    useEffect(() => {
        if (!viewTouched.current && ownCount === 0 && hasStoreReviews) setReviewView("external");
    }, [ownCount, hasStoreReviews]);
    // 후기 구역이 화면 가까이 오면(200px 앞) 댕다방 후기를 불러옴 — 네이버 쪽을 보고 있어도 숫자는 채워지게 구역 전체를 지켜봄
    const reviewSectionRef = useRef<HTMLElement>(null);
    const [reviewsNear, setReviewsNear] = useState(false);
    useEffect(() => {
        const node = reviewSectionRef.current;
        if (!node) return;
        const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { setReviewsNear(true); observer.disconnect(); } }, { rootMargin: "200px" });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const numberLocale = locale === "en" ? "en-US" : "ko-KR";
    // 탭 숫자 = 두 출처 후기 수를 더한 것(별점은 섞지 않음 — 각자 구역에서 따로)
    const totalReviews = externalCount + (ownCount ?? 0);
    const reviewBadge = p.externalReviewCount ? p.externalReviewCount.toLocaleString(numberLocale) : undefined;
    const tabBadge = totalReviews ? totalReviews.toLocaleString(numberLocale) : undefined;
    const sections: { key: SectionKey; label: string }[] = [
        { key: "detail", label: t("detailInfo") },
        { key: "review", label: locale === "en" ? "Reviews" : "후기" /* 탭은 짧게(휴대폰 탭 줄 넘침) — 안에서 댕다방 | 네이버 로 나눔 */ },
        { key: "qna", label: t("qna") },
    ];

    return (
        <div className="mt-12 md:mt-16">
            {p.reviewGroup && p.reviewGroup.variants.length > 1 && (
                <section aria-label={locale === "en" ? "Product variants" : "색상·시즌별 상품 옵션"} className="mb-6 rounded-xl border border-neutral-200 bg-neutral-50 p-5" data-pd-variants="">
                    <h2 className="text-sm font-bold">{locale === "en" ? "Choose a color or season" : "색상·시즌별 옵션 보기"}</h2>
                    <p className="mt-2 text-xs leading-5 text-neutral-500">{locale === "en" ? "Each version keeps its own size options, price and stock." : "각 상품의 기존 색상·사이즈·가격·재고를 그대로 확인하고 선택할 수 있어요."}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">{p.reviewGroup.variants.map(variant => <Link key={variant.folder} href={`/product/${variant.folder}/`} aria-current={variant.folder === p.folder ? "page" : undefined} className={`rounded-lg border p-3 text-xs leading-5 ${variant.folder === p.folder ? "border-indigo-300 bg-indigo-50" : "border-neutral-200 bg-white hover:border-indigo-300"}`}>
                        <span className="block font-bold">{productName(variant)}</span>
                        {/* 색상 이름마다 span(웹은 알약 · 앱은 지금처럼 " · " 로 이어 보임) */}
                        {variant.colors.length > 0 && <span className="mt-1 block text-neutral-500" data-pd-variant-colors="">{variant.colors.map((color, index) => <span key={color}>{index > 0 && <i aria-hidden="true" data-sep=""> · </i>}<span data-chip="">{optionName(variant.folder, color)}</span></span>)}</span>}
                    </Link>)}</div>
                </section>
            )}
            <nav
                className="pd-tabs sticky top-[var(--header-height)] z-20 -mx-4 border-y border-neutral-200 bg-background/95 px-4 backdrop-blur md:-mx-6 md:px-6"
                aria-label={t("detailInfo")}
            >
                <div className="mx-auto flex max-w-[1280px] gap-1">
                    {sections.map((section) => (
                        <a
                            key={section.key}
                            href={`#tab-${section.key}`}
                            onClick={() => setActive(section.key)}
                            aria-current={active === section.key}
                            className={`pd-tab relative px-4 py-4 text-sm font-black transition md:px-6 ${
                                active === section.key ? "text-neutral-950" : "text-neutral-500 hover:text-neutral-800"
                            }`}
                        >
                            {section.label}
                            {section.key === "review" && tabBadge && (
                                <span className="ml-1 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600">
                                    {tabBadge}
                                </span>
                            )}
                            {active === section.key && (
                                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-indigo-600" />
                            )}
                        </a>
                    ))}
                </div>
            </nav>

            <section id="tab-detail" className="scroll-mt-32 pt-10">
                <SectionTitle title={t("detailInfo")} tone="sky" art="detail" kicker="DETAIL" />
                <AppDetailFold><DetailContent product={p} /></AppDetailFold>
                <ProductDeliveryReturnPolicy />
            </section>

            <section id="tab-review" ref={reviewSectionRef} className="scroll-mt-32 pt-14">
                <SectionTitle title={locale === "en" ? "Reviews" : "구매 후기"} badge={tabBadge} tone="yellow" art="review" kicker="REVIEW" />
                {/* 출처 고르기 — 댕다방 구매 후기 | 네이버 댕다방 스토어 후기(출처를 섞지 않고 두 갈래로) */}
                <div className="rvw-switch" role="tablist" aria-label={locale === "en" ? "Review source" : "후기 출처"} data-review-switch="">
                    <button type="button" role="tab" aria-selected={reviewView === "own"} onClick={() => pickReviewView("own")}>
                        {locale === "en" ? "댕다방 reviews" : "댕다방 구매 후기"} {ownCount !== undefined && <b>{ownCount.toLocaleString(numberLocale)}</b>}
                    </button>
                    <button type="button" role="tab" aria-selected={reviewView === "external"} onClick={() => pickReviewView("external")}>
                        {locale === "en" ? "Naver store reviews" : "네이버 스토어 후기"} {reviewBadge && <b>{reviewBadge}</b>}
                    </button>
                </div>
                {/* 댕다방 구매 후기 — 네이버 쪽을 보는 동안에도 숨겨 둔 채 불러온 내용 · 정렬을 지킴 */}
                {ownPreview ? (
                    reviewView === "own" && <ProductOwnReviews product={p} empty={previewMode === "empty"} />
                ) : (
                    <PurchaseReviews productId={p.id} folder={p.folder} active={reviewsNear} hidden={reviewView !== "own"} onSummary={onOwnSummary} />
                )}
                {/* 네이버 스토어 후기 — 늘 그려 두고(검색 · 다른 시즌 후기 링크 유지) 댕다방 쪽을 보는 동안만 숨김 */}
                <div data-store-reviews="" hidden={reviewView !== "external"}>
                    <ReviewContent product={p} />
                    {!!p.relatedExternalReviewProducts?.length && <aside className="mx-auto mt-6 max-w-3xl rounded-xl border border-neutral-200 p-5" aria-label={locale === "en" ? "Other seasons' store reviews" : "다른 시즌 상품의 네이버 댕다방 스토어 후기"}>
                        <h3 className="text-sm font-bold">{locale === "en" ? "Other seasons' store reviews" : "다른 시즌 상품의 네이버 댕다방 스토어 후기"}</h3>
                        <p className="mt-2 text-xs leading-5 text-neutral-500">{locale === "en" ? "These source products may differ in design or specifications. Their reviews are kept separate from this product's ratings and summary." : "디자인·사양이 다를 수 있는 다른 시즌 상품의 후기입니다. 이 상품의 평점·리뷰 수·요약에는 합산하지 않습니다."}</p>
                        <div className="mt-3 space-y-2">{p.relatedExternalReviewProducts.map(source => <Link key={source.folder} href={`/product/${source.folder}/#tab-review`} className="block rounded-lg border border-neutral-200 px-3 py-2 text-xs leading-5 hover:border-indigo-400">{productName(source)} · {locale === "en" ? "View source reviews" : "원래 상품의 스토어 후기 보기"} →</Link>)}</div>
                    </aside>}
                </div>
            </section>

            <section id="tab-qna" className="scroll-mt-32 pt-14">
                <SectionTitle title={t("qna")} tone="lav" art="qna" kicker="Q&A" />
                <QnaContent product={p} />
            </section>
        </div>
    );
}

// 구역 제목 — tone · art · kicker 는 웹 K5 띠 머리용 이름표(꾸밈은 app/product-detail-web.css, 앱은 그대로)
function SectionTitle({ title, badge, tone, art, kicker }: { title: string; badge?: string; tone?: string; art?: string; kicker?: string }) {
    return (
        <header className="pd-sec-head mb-5 flex items-baseline gap-2" data-pd-band={tone} data-pd-art={art} data-pd-kicker={kicker}>
            <h2 className="pd-sec-title text-xl font-black tracking-tight text-neutral-950 md:text-2xl">{title}</h2>
            {badge && <span className="text-sm font-bold text-neutral-400">{badge}</span>}
        </header>
    );
}

function DetailContent({ product: p }: { product: CatalogProduct }) {
    const { menuLabel: labelText } = useI18n();
    const [expanded, setExpanded] = useState(false);
    const { t, productName, locale, englishProduct } = useI18n();
    const details = p.details ?? [];
    const supplierOriginal = p.supplierCatalogSource === "jsk_approved_account" && Boolean(p.supplierGoodsNo);
    const original = supplierOriginal ? undefined : getProductDetailContent(p.folder);
    const translation = locale === "en" ? englishProduct(p.folder) : undefined;
    const source = translation?.detailSource;
    const isEnglish = locale === "en";
    const storeEdited = !!source?.verifiedDescription && source.verifiedDescription !== translation?.description;
    const sourceLink = source?.kind !== "supplier" && source?.url?.startsWith("https://") ? source.url : "";
    const content = isEnglish
        ? englishDetailSections({ summary: "", features: [], sourceUrl: sourceLink, sourceLabel: p.brandEn }, translation?.description ?? "")
        : original;
    const englishPhotos = isEnglish ? englishDetailPhotos(p, source) : undefined;
    const displayName = productName(p);
    const heroImage = p.image ?? details[0] ?? "";
    const specifications = content?.specifications ?? content?.specs ?? [];
    const careItems = typeof content?.care === "string" ? [content.care] : (content?.care ?? []);
    const cautionItems = [...(content?.cautions ?? []), ...(content?.safety ? [content.safety] : [])];

    const guide = original?.guide;
    if (guide && (!isEnglish || translation?.description === guideDescription(guide, "en"))) {
        return <ManufacturerProductGuide guide={guide} lang={locale} name={displayName} source={original.sourceUrl} detailPhotos={details} />;
    }

    if (supplierOriginal && !isEnglish) {
        return <SupplierDetailContent product={p} />;
    }

    if (details.length === 0 && !content) {
        return (
            <div className="rounded-lg border border-dashed border-neutral-200 bg-white p-8 text-center text-sm font-bold text-neutral-500">
                {t("noDetailImages")}
            </div>
        );
    }

    if (!heroImage) {
        return (
            <div className="bg-white p-8 text-center text-sm font-bold text-neutral-500">
                {t("noDetailImages")}
            </div>
        );
    }

    if (content) {
        const theme = officialTheme(content.sourceLabel);
        const visualIndices = (content.visualDetailIndices ?? details.map((_, index) => index))
            .filter((index) => index >= 0 && index < details.length)
            .slice(0, 6);
        const featureVisuals = englishPhotos?.images ?? visualIndices.map((index) => details[index]);
        const usedVisualIndices = new Set(visualIndices);
        const remainingDetails = isEnglish ? [] : details.filter((_, index) => !usedVisualIndices.has(index));

        return (
            <article lang={locale} className="mx-auto max-w-5xl overflow-hidden bg-white" data-product-detail-copy data-visual-story data-detail-source={source?.kind}>
                {englishPhotos?.lead && <Image src={englishPhotos.lead} alt={displayName} width={860} height={500}
                    sizes="(max-width: 860px) 100vw, 860px" className="mx-auto block h-auto w-full max-w-[860px]" priority />}
                <header className="grid min-h-[520px] md:grid-cols-[1.08fr_0.92fr]">
                    <div className="flex min-h-[360px] items-center justify-center bg-neutral-100 p-6 md:min-h-[520px] md:p-10">
                        <Image
                            src={heroImage}
                            alt={isEnglish ? displayName : `${displayName} 제품 이미지`}
                            width={1200}
                            height={1000}
                            sizes="(max-width: 768px) 100vw, 55vw"
                            className="h-auto max-h-[500px] w-full object-contain"
                            priority
                        />
                    </div>
                    <div className="flex flex-col justify-center px-6 py-12 text-white md:px-12" style={{ backgroundColor: theme.dark }}>
                        <p className="text-xs font-black tracking-[0.22em]" style={{ color: theme.accent }}>{isEnglish && (!sourceLink || storeEdited) ? "PRODUCT GUIDE" : "OFFICIAL PRODUCT GUIDE"}</p>
                        <h3 className="mt-4 break-keep text-3xl font-black leading-tight tracking-tight md:text-5xl">{displayName}</h3>
                        <p className="mt-6 break-keep text-base font-bold leading-8 text-white/80 md:text-lg">{content.summary}</p>
                        {isEnglish && sourceLink && source?.excerpt && <blockquote
                            className="mt-5 border-l-2 border-white/50 pl-4 text-sm font-bold leading-6 text-white/90">
                            “{source.excerpt}”
                        </blockquote>}
                        {content.sourceUrl && <a
                            href={content.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-8 inline-flex w-fit items-center gap-2 border-b border-white/60 pb-1 text-xs font-black text-white transition hover:border-white"
                        >
                            {isEnglish ? (source?.kind === "manufacturer-model" ? "Manufacturer’s model guide" : "Manufacturer’s English guide") : <>{content.sourceLabel ?? "제조사 공식 상품 정보"} {labelText("원문")}</>}
                            <i className="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden="true" />
                        </a>}
                        {isEnglish && sourceLink && source?.title && <p className="mt-2 text-xs font-bold text-white/80">{source.title}</p>}
                        {isEnglish && source?.references?.filter(ref => ref.url.startsWith("https://")).map(ref => (
                            <a key={ref.url} href={ref.url} target="_blank" rel="noreferrer"
                                className="mt-3 w-fit border-b border-white/60 text-xs font-black text-white">{ref.title}</a>
                        ))}
                        {isEnglish && source?.kind === "supplier" && <p className="mt-6 text-xs font-bold text-white/80">From the product packaging or supplier listing</p>}
                    </div>
                </header>

                {(featureVisuals.length > 0 || content.features.length > 0) && <section className="px-5 py-12 text-white md:px-10 md:py-16" style={{ backgroundColor: theme.dark }}>
                    <div className="mx-auto mb-10 flex w-fit items-center gap-1 rounded-full bg-white/80 p-1 text-[11px] font-black text-neutral-700 md:text-sm">
                        <span className="rounded-full bg-white px-4 py-2 shadow-sm">{labelText("핵심 기능")}</span>
                        <span className="px-4 py-2">{labelText("사이즈·소재")}</span>
                        <span className="px-4 py-2">{labelText("사용·관리")}</span>
                    </div>
                    <p className="text-center text-xs font-black tracking-[0.22em]" style={{ color: theme.accent }}>FEATURES</p>
                    <h4 className="mt-3 text-center text-3xl font-black tracking-tight md:text-4xl">{labelText("사진으로 보는 제품의 핵심")}</h4>

                    {featureVisuals.length > 0 && (
                        <div className="mt-10 grid gap-3 md:mt-14 md:grid-cols-2">
                            {featureVisuals.map((src, index) => {
                                const label = isEnglish ? displayName + " · " + (index + 1) : p.detailImageLabels?.[src] ?? `제조사 공식 제품 이미지 ${index + 1}`;
                                return (
                                    <figure key={src} className="overflow-hidden bg-white/10">
                                        <Image
                                            src={src}
                                            alt={`${displayName} ${label}`}
                                            width={1600}
                                            height={1000}
                                            sizes="(max-width: 768px) 100vw, 50vw"
                                            className="aspect-[16/10] h-auto w-full object-contain"
                                            priority={index === 0}
                                        />
                                        <figcaption className="border-t border-white/15 px-5 py-4 text-sm font-black text-white/90">
                                            <span className="mr-2 text-[10px] tracking-[0.16em]" style={{ color: theme.accent }}>{isEnglish ? "PHOTO" : "OFFICIAL"} {String(index + 1).padStart(2, "0")}</span>
                                            {label}
                                        </figcaption>
                                    </figure>
                                );
                            })}
                        </div>
                    )}

                    <ol className="mt-12 grid gap-x-12 gap-y-7 border-t border-white/20 pt-10 md:grid-cols-2">
                        {content.features.map((feature, index) => (
                            <li key={feature} className="flex gap-4 break-keep text-base font-black leading-7 md:text-lg md:leading-8">
                                <span className="text-sm" style={{ color: theme.accent }}>{String(index + 1).padStart(2, "0")}</span>
                                <span>{feature}</span>
                            </li>
                        ))}
                    </ol>
                </section>}

                {(specifications.length > 0 || !!content.composition?.length || !!content.usage?.length || careItems.length > 0) && <section className="px-6 py-12 md:px-12 md:py-16" style={{ backgroundColor: theme.paper }}>
                    <p className="text-xs font-black tracking-[0.2em]" style={{ color: theme.dark }}>PRODUCT DETAILS</p>
                    <div className="mt-5 grid gap-10 md:grid-cols-2 md:gap-14">
                        {specifications.length > 0 && <EditorialList title={labelText("사이즈·사양")} items={specifications} accent={theme.accent} />}
                        {content.composition && content.composition.length > 0 && <EditorialList title={labelText("소재·성분")} items={content.composition} accent={theme.accent} />}
                        {content.usage && content.usage.length > 0 && <EditorialList title={labelText("사용·급여 방법")} items={content.usage} accent={theme.accent} />}
                        {careItems.length > 0 && <EditorialList title={labelText("관리 방법")} items={careItems} accent={theme.accent} />}
                    </div>
                </section>}

                {remainingDetails.length > 0 && (
                    <section className="grid gap-1 bg-white md:grid-cols-2">
                        {remainingDetails.map((src, index) => (
                            <div key={src} className={remainingDetails.length % 2 === 1 && index === remainingDetails.length - 1 ? "md:col-span-2" : ""}>
                                <Image
                                    src={src}
                                    alt={`${displayName} 상세 이미지 ${featureVisuals.length + index + 1}`}
                                    width={1200}
                                    height={1200}
                                    sizes="(max-width: 768px) 100vw, 50vw"
                                    className="h-auto w-full object-contain"
                                />
                            </div>
                        ))}
                    </section>
                )}

                {cautionItems.length > 0 && (
                    <section className="px-6 py-10 text-neutral-950 md:px-12" style={{ backgroundColor: theme.warning }}>
                        <div className="flex items-center gap-3">
                            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                            <h4 className="text-lg font-black">{labelText("사용 전 확인해 주세요")}</h4>
                        </div>
                        <ul className="mt-4 grid gap-2 pl-5 text-sm font-bold leading-7 md:grid-cols-2 md:gap-x-10">
                            {cautionItems.map((item) => <li key={item} className="list-disc break-keep">{item}</li>)}
                        </ul>
                    </section>
                )}
            </article>
        );
    }

    return (
        <div lang={locale} data-product-detail-copy="" className="relative mx-auto max-w-3xl">
            <div className={`relative overflow-hidden transition-all ${expanded ? "max-h-none" : "max-h-[820px]"}`}>
                <div className="flex flex-col gap-2">
                    {translation && <p className="whitespace-pre-wrap break-words px-4 py-6 text-sm leading-7">{translation.description}</p>}
                    {(locale === "en" ? expanded ? details : (p.image ? [p.image] : []) : details).map((src, index) => (
                        <Image
                            key={src}
                            src={src}
                            alt={`${displayName} ${t("detailInfo")} ${index + 1}`}
                            width={1200}
                            height={1600}
                            sizes="(max-width: 768px) 100vw, 768px"
                            className="h-auto w-full"
                            priority={index === 0}
                        />
                    ))}
                </div>
                {details.length > 0 && !expanded && (
                    <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
                        style={{ background: "linear-gradient(to top, var(--background) 0%, rgba(255,255,255,0) 100%)" }}
                    />
                )}
            </div>

            {details.length > 0 && <div className="mt-4 flex justify-center">
                <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    className="inline-flex h-11 items-center gap-2 rounded-md border border-neutral-200 bg-white px-5 text-sm font-black shadow-sm transition hover:border-indigo-300 hover:text-indigo-700"
                >
                    {expanded ? t("fold") : locale === "en" ? "View original product images (Korean)" : t("moreDetail")}
                    <i className={`fa-solid ${expanded ? "fa-chevron-up" : "fa-chevron-down"} text-[10px]`} />
                </button>
            </div>}
        </div>
    );
}

/**
 * 앱 전용 상세 접기(로컬 시안) — 공급사 원본 · 편집 상세도 아래 기본 상세처럼 820px에서 접고 "상세정보 더보기 / 접기".
 * 상세 내용(DetailContent) 바깥에서 감싼다(상세 내용의 결과 구조는 협업자 원래 그대로 — 테스트가 그 구조를 확인함).
 * 접기 · 흐림 · 버튼은 앱 모드 CSS(html.ddb-app-mode, components/app-shell/appShopSkin.ts)에서만, 그것도 공급사 원본 · 편집 상세가
 * 들어 있을 때만 켜진다(기본 상세는 자체 접기가 있어 이 틀은 아무 일도 안 함).
 * 웹은 지금처럼 전부 펼쳐 보이고 버튼 · 흐림은 hidden(화면 · 읽기 프로그램 모두 없음).
 */
function AppDetailFold({ children }: { children: ReactNode }) {
    const [expanded, setExpanded] = useState(false);
    const { t } = useI18n();
    return (
        <div data-app-detail-fold={expanded ? "open" : "closed"}>
            <div data-app-detail-fold-body="">
                {children}
                {!expanded && (
                    <div
                        data-app-detail-fold-fade=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-40"
                        style={{ background: "linear-gradient(to top, var(--background) 0%, rgba(255,255,255,0) 100%)" }}
                    />
                )}
            </div>
            <div data-app-detail-fold-toggle="" className="mt-4 hidden justify-center">
                <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                    className="inline-flex h-11 items-center gap-2 rounded-md border border-neutral-200 bg-white px-5 text-sm font-black shadow-sm transition"
                >
                    {expanded ? t("fold") : t("moreDetail")}
                    <i className={`fa-solid ${expanded ? "fa-chevron-up" : "fa-chevron-down"} text-[10px]`} />
                </button>
            </div>
        </div>
    );
}

function SupplierDetailContent({ product: p }: { product: CatalogProduct }) {
    const { t, locale } = useI18n();
    const details = p.details ?? [];

    if (details.length === 0 && !p.supplierDetailText) {
        return <div className="bg-white p-8 text-center text-sm text-neutral-500">{t("noDetailImages")}</div>;
    }

    return (
        <article
            lang={locale}
            className="mx-auto max-w-[860px] bg-white"
            data-supplier-original-detail={p.supplierGoodsNo}
        >
            {details.map((src, index) => {
                // Match metadata by source URL without sorting or adding other assets.
                const metadata = p.supplierDetailImages?.find((image) => image.src === src);
                const width = metadata?.width;
                const height = metadata?.height;
                const knownDimensions = Number.isInteger(width) && Number.isInteger(height)
                    && Number(width) > 0 && Number(height) > 0;
                const alt = metadata?.alt ?? `${p.name} 상세정보 ${index + 1}`;

                return knownDimensions ? (
                    <NearbyMedia key={`${index}:${src}`} leadPixels={48} style={{ aspectRatio: width + "/" + height }}>
                        <Image
                            src={src}
                            alt={alt}
                            width={width}
                            height={height}
                            sizes="(max-width: 860px) 100vw, 860px"
                            className="block h-auto w-full"
                        />
                    </NearbyMedia>
                ) : (
                    // Unknown source dimensions must use their natural ratio, without invented sizing.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={`${index}:${src}`} src={src} alt={alt} loading="lazy" className="block h-auto w-full" />
                );
            })}
            {p.supplierDetailText && (
                <div className="whitespace-pre-wrap break-words px-4 py-6 text-sm leading-7">{p.supplierDetailText}</div>
            )}
        </article>
    );
}

function EditorialList({ title, items, accent }: { title: string; items: readonly string[]; accent: string }) {
    return (
        <div>
            <h4 className="border-b border-neutral-900/20 pb-3 text-xl font-black tracking-tight">{title}</h4>
            <ul className="mt-4 space-y-3 text-sm font-bold leading-7 text-neutral-700">
                {items.map((item) => (
                    <li key={item} className="flex gap-3 break-keep">
                        <span className="mt-3 h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                        <span>{item}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function officialTheme(sourceLabel?: string) {
    const source = (sourceLabel ?? "").toLowerCase();
    if (source.includes("ruffwear")) return { dark: "#002f47", accent: "#f5b51b", paper: "#f3f1e8", warning: "#fff0c2" };
    if (source.includes("yora")) return { dark: "#173f35", accent: "#d9ef5b", paper: "#f0f4e8", warning: "#e9f4bd" };
    if (source.includes("canagan")) return { dark: "#172234", accent: "#d6ad55", paper: "#f5f0e4", warning: "#f5e7bd" };
    if (source.includes("soopa")) return { dark: "#164836", accent: "#f4ca54", paper: "#f0f6ed", warning: "#f7edbd" };
    if (source.includes("rex specs")) return { dark: "#161616", accent: "#c5e52a", paper: "#f2f2ed", warning: "#eff6ba" };
    if (source.includes("onetigris")) return { dark: "#2f3529", accent: "#c9a86a", paper: "#f2efe7", warning: "#efe2bd" };
    if (source.includes("zoo snoods")) return { dark: "#492a52", accent: "#ffd76a", paper: "#fff4e4", warning: "#ffedbd" };
    return { dark: "#222222", accent: "#f79a49", paper: "#f6f2eb", warning: "#fff0c9" };
}

function ReviewContent({ product: p }: { product: CatalogProduct }) {
    return <ProductReviewPanel product={p} />;
}

function QnaContent({ product: p }: { product: CatalogProduct }) {
    const { t, locale, productName } = useI18n();
    const displayName = productName(p);
    return (
        <div className="mx-auto max-w-2xl rounded-lg border border-neutral-200 bg-white p-7 text-center md:p-10">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-50 text-xl text-indigo-700">
                <i className="fa-regular fa-comment-dots" />
            </div>
            <h3 className="text-lg font-black text-neutral-950">{t("productInquiry")}</h3>
            <p className="mt-2 text-sm font-bold leading-6 text-neutral-600">
                {locale === "en"
                    ? `Ask about sizing, use cases, and comparison products for ${displayName}.`
                    : `${displayName} 기준으로 사이즈, 용도, 비교 상품을 바로 물어볼 수 있습니다.`}
            </p>
            <button
                type="button"
                onClick={() => openChatWidget({ productName: displayName })}
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-md bg-neutral-950 px-5 text-sm font-black text-white transition hover:bg-indigo-700"
            >
                <i className="fa-solid fa-circle-question text-xs" />
                {t("askChatbot")}
            </button>
        </div>
    );
}
