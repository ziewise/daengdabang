import { findCatalogProduct } from "./product-lookup";
import rawCatalog from "./raw.json";
import { SUBCAT_ICON, SUBCAT_TO_CAT } from "./labels";
import type { CatalogProduct, CatalogRow, ProductColor, ProductSize, PromoSlug, SubcategorySlug } from "./types";
import colorsData from "./colors.json";
import sizesData from "./sizes.json";
import pricesData from "./prices.json";
import { catalogPriceBadgeKind } from "./price-badge";
import { safeCatalogHoverVideo } from "../pet-tryon-eligibility";
import { applyReviewedHoverOverride } from "./reviewed-hover-overrides";
import { catalogDisplayName } from "./catalog-display-name";
import inventoryData from "./inventory.generated.json";
import { inventoryForProduct } from "./inventory";
import { visibleCatalogProducts } from "./visible-products";
import productGroups from "./product-groups.json";
import { aggregateReviews, exactReviewRows, groupForFolder, visibleProductGroups } from "./review-groups";
import reviewRefresh from "./review-refresh.json";
import { applyReviewRefresh } from "./review-refresh";

const STOREFRONT_ASSET_COMMIT_SHA = process.env.NEXT_PUBLIC_STOREFRONT_ASSET_COMMIT_SHA?.trim() || "";
const STOREFRONT_ASSET_COMMIT_RE = /^[0-9a-f]{40}$/i;
const STOREFRONT_ASSET_CDN_ROOT = "https://cdn.jsdelivr.net/gh/ziewise/daengdabang";

function storefrontOfficialVisualUrl(value: string): string {
    if (
        !STOREFRONT_ASSET_COMMIT_RE.test(STOREFRONT_ASSET_COMMIT_SHA) ||
        !/^\/images\/products\/catalog\/[A-Za-z0-9_.-]+\/details\/official-visual-\d+\.webp$/.test(value)
    ) {
        return value;
    }
    return `${STOREFRONT_ASSET_CDN_ROOT}@${STOREFRONT_ASSET_COMMIT_SHA}/public${value}`;
}

function storefrontDetailImageLabels(labels: CatalogRow["detailImageLabels"]): Record<string, string> | undefined {
    if (!labels) return undefined;
    return Object.fromEntries(
        Object.entries(labels).map(([asset, label]) => [storefrontOfficialVisualUrl(asset), label]),
    );
}

export function storefrontVideoUrl(row: CatalogRow, subcategory: SubcategorySlug): string | undefined {
    const video = safeCatalogHoverVideo({
        id: `p_${row.no}`,
        subcategory,
        image: row.image,
        video: row.video,
        name: row.name,
        folder: row.folder,
        raw: row,
    });
    const deliveryCommit = STOREFRONT_ASSET_COMMIT_RE.test(row.videoDeliveryCommit || "")
        ? row.videoDeliveryCommit! : STOREFRONT_ASSET_COMMIT_SHA;
    if (
        !video ||
        row.videoDelivery !== "jsdelivr_commit_cdn" ||
        !STOREFRONT_ASSET_COMMIT_RE.test(deliveryCommit) ||
        !/^\/images\/products\/catalog\/[A-Za-z0-9_.-]+\/videos\/(?:[a-f0-9]{64}\/)?hover\.mp4$/.test(video)
    ) {
        return video;
    }
    return `${STOREFRONT_ASSET_CDN_ROOT}@${deliveryCommit}/public${video}`;
}

const textOf = (row: CatalogRow) =>
    [row.useMain, row.useSub, row.name, row.categorizeNote, row.season, row.target]
        .filter(Boolean)
        .join(" ");

const categoryTextOf = (row: CatalogRow) =>
    [row.useMain, row.useSub, row.name, row.folder]
        .filter(Boolean)
        .join(" ");

const usageTextOf = (row: CatalogRow) => [row.useMain, row.useSub].filter(Boolean).join(" ");
const nameTextOf = (row: CatalogRow) => [row.name, row.folder].filter(Boolean).join(" ");

function has(text: string, pattern: RegExp) {
    return pattern.test(text);
}

function mapSubcategory(row: CatalogRow): SubcategorySlug {
    const text = categoryTextOf(row);
    const usageText = usageTextOf(row);
    const nameText = nameTextOf(row);
    const feedingText = has(text, /식기|급식|급수|보울|그릇|물병|정수기|오볼|타우러스|피더|리킹|Lick|밥그릇|급체|천천히 먹|슬로우독|slowdog|slow dog/i);
    const carrierText = has(text, /이동|가방|백팩|배낭|힙\s*팩|데이팩|카시트|유모차|캐리어|트레일러|웨건/i);
    const dessertText = !carrierText && has(nameText, /아이스크림|댕크림|요거트|소주|와인|맥주|음료/i);
    const treatPouchText = has(nameText, /트릿백|트릿 트레이더|간식주머니|treattrader/i);
    const explicitToyText =
        has(usageText, /장난감/i) ||
        has(nameText, /장난감|토이|toy|트로비즈|trovbiz|피그볼|치킨볼|볼런쳐|볼\s*토이|ball\s*toy|런커|낫 어 스틱|낫어스틱|우드스틱|포시니|모렐|토드스툴|퍼시픽 루프/i) ||
        (has(nameText, /원반|프리스비|플라이어|디스크/i) && !feedingText);

    if (dessertText) return "dessert";
    if (has(text, /발바닥|발 세정|풋|패드 케어|발세정|프리풋/i)) return "paw";
    if (has(nameText, /크림|밤|미스트|향수|샴푸|브러시|스킨|입욕|비누|클렌저|에센스|퍼퓸|모발영양|브러싱/i)) return "cream";
    if (row.isHygiene || has(text, /위생|배변|배변패드|배변봉투|기저귀|탈취|칫솔|치약|물티슈/i)) return "hygiene";

    if (explicitToyText) {
        if (has(nameText, /노즈워크|퍼즐|지능/i)) return "nosework";
        if (has(nameText, /터그|로프|tug|당기기|루프/i)) return "tug";
        return "latex";
    }

    if (feedingText) return "bowl";
    if (treatPouchText) return "carrier";

    if (has(text, /하네스/i)) return "harness";
    if (has(text, /리드줄|목줄|초크|Leash|Collar/i)) return "leash";
    if (has(text, /고글|안경|아이웨어|보호안경|비콘|세이프티\s*라이트|안전\s*라이트|야간산책.*라이트/i)) return "goggles";
    if (carrierText) return "carrier";
    // Reviewed bedding usage takes priority over ambiguous model-name words
    // such as Chewisty (츄이스티) or seasonal clothing terms.
    if (has(usageText, /침구|방석|침대|베드/i)) return "cushion";
    if (has(text, /의류|자켓|재킷|코트|베스트|쿨러|부츠|신발|양말|보호대|후디|패딩|구명 ?조끼|우비|판초|스노우 슈트/i)) return "wear";

    if (has(text, /디저트|음료|아이스크림|소주|와인|맥주|요거트|댕크림/i)) return "dessert";
    if (has(text, /간식|트릿|츄|껌|캔디|비스킷|저키/i)) return "treats";
    if (has(text, /영양|보조|관절|유산균|오메가|비타민|보충/i)) return "supplement";
    if (row.isFood || has(text, /사료|푸드|건식|습식|스튜|바프|키블|Yora|요라/i)) return "drysoy";

    if (has(text, /쿠션|침대|방석|매트|카페트|침구|베드|도넛/i)) return "cushion";

    if (has(text, /노즈워크|퍼즐|지능/i)) return "nosework";
    if (has(text, /터그|로프|당기기/i)) return "tug";
    if (has(nameText, /라텍스|인형/i)) return "latex";

    return "etc";
}

function mapPromos(row: CatalogRow): PromoSlug[] {
    const text = textOf(row);
    const promos = new Set<PromoSlug>();

    if (row.isWalk || has(text, /산책|외출|야간|안전|아웃도어|활동/i)) promos.add("active");
    if (row.seasonalFlag || has(text, /비|장마|방수|쿨|여름|겨울|보온|시즌|크리스마스/i)) promos.add("seasonal");
    if (has(text, /비|장마|방수|우비/i)) promos.add("rainy");
    if (has(text, /고글|눈|아이웨어|Rex Specs/i)) promos.add("eye");
    if (row.isFood || has(text, /사료|간식|영양|푸드|트릿|디저트|음료/i)) promos.add("food");

    return [...promos];
}

function brandSlug(row: CatalogRow): string {
    const source = row.brandEn || row.brandKo || "brand";
    return source
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function seededRand(no: number, salt: number): number {
    const x = Math.sin(no * 9301 + salt * 49297) * 233280;
    return x - Math.floor(x);
}

function buildMeta(row: CatalogRow, price: number) {
    const brandBoost = row.brandEn === "Ruffwear" ? 240 : row.brandEn === "Rex Specs" ? 180 : 70;
    const popularity = Math.round(brandBoost + seededRand(row.no, 1) * 760);
    const baseTs = new Date("2026-06-01T00:00:00+09:00").getTime();
    const addedAt = baseTs - Math.max(0, 360 - row.no) * 86400000;
    // Verified own-store review data is not connected. External reviews must
    // never populate own-store metrics, structured data or sales signals.
    const reviewCount = 0;
    const rating = 0;
    // 할인율은 관리자에서 저장한 두 가격으로만 계산한다. 정상가가 없거나
    // 최종 판매가 이하이면 할인 표시를 만들지 않아 잘못된 취소선을 막는다.
    const verifiedPriceSources = new Set(["manufacturer_msrp", "supplier_list_price", "recent_store_price"]);
    const candidateOriginalPrice = Number(row.originalPriceNum || 0);
    const originalPrice = verifiedPriceSources.has(String(row.originalPriceSource || "")) && candidateOriginalPrice > price
        ? candidateOriginalPrice
        : null;
    const discountRate = originalPrice
        ? Math.max(1, Math.round(((originalPrice - price) / originalPrice) * 100))
        : 0;

    return { popularity, addedAt, reviewCount, rating, discountRate, originalPrice };
}

type RawColorEntry = {
    file?: string;
    image?: string;
    name: string;
    chip?: string;
    imageWidth?: number;
    imageHeight?: number;
    imageRegion?: ProductColor["imageRegion"];
};

function colorAssetUrl(value: string, directory: string): string {
    return value.startsWith("/") || /^https?:\/\//i.test(value) ? value : `${directory}/${value}`;
}

// colors.json(제품 folder → 색상 목록)을 CatalogProduct.colors 로 변환 — 이미지 경로를 완성해서.
// colors 폴더가 준비된(=sub_image 입력된) 제품만 colors 가 채워지고, 없으면 undefined.
function buildColors(folder: string | undefined): ProductColor[] | undefined {
    if (!folder) return undefined;
    const entries = (colorsData as Record<string, RawColorEntry[]>)[folder];
    if (!entries || entries.length === 0) return undefined;
    const dir = `/images/products/catalog/${folder}/colors`;
    return entries.map((c) => {
        const image = c.image || c.file || "";
        return {
            image: image ? colorAssetUrl(image, dir) : "",
            name: c.name,
            chip: c.chip ? colorAssetUrl(c.chip, dir) : image ? colorAssetUrl(image, dir) : "",
            ...(c.imageWidth !== undefined ? { imageWidth: c.imageWidth } : {}),
            ...(c.imageHeight !== undefined ? { imageHeight: c.imageHeight } : {}),
            ...(c.imageRegion ? { imageRegion: {
                x: c.imageRegion.x,
                y: c.imageRegion.y,
                width: c.imageRegion.width,
                height: c.imageRegion.height,
            } } : {}),
        };
    });
}

// sizes.json(제품 folder → 사이즈 이름 목록)을 CatalogProduct.sizes 로 변환.
// 사이즈가 입력된 제품만 채워지고, 없으면 undefined(=구매 시 사이즈 옵션 미노출).
function buildSizes(folder: string | undefined): ProductSize[] | undefined {
    if (!folder) return undefined;
    const sizes = (sizesData as Record<string, ProductSize[]>)[folder];
    return sizes && sizes.length > 0 ? sizes : undefined;
}

// 엑셀 price 컬럼 override — 입력된 제품만 기본가를 덮어쓴다(빈칸은 raw.json 가격 유지).
function buildPrice(folder: string | undefined): number | undefined {
    if (!folder) return undefined;
    const p = (pricesData as Record<string, number>)[folder];
    return typeof p === "number" ? p : undefined;
}
const wonText = (n: number) => `${n.toLocaleString("ko-KR")}원`;

// 옵션2(드롭다운) 종류명 — OptionSheet 의 placeholder/라벨에 쓰인다. 미지정이면 "사이즈"가 기본.
// sizes 컬럼에 사이즈가 아닌 값(모양·용량 등)을 넣은 제품만 여기 지정한다.
const OPTION2_LABELS: Record<string, string> = {
    ot_sleepingmat: "모양",
    smoothie_rainbow_30ml_3: "용량",
};
function buildOptionLabel(folder: string | undefined): string | undefined {
    return folder ? OPTION2_LABELS[folder] : undefined;
}

function buildCatalog(): CatalogProduct[] {
    return (rawCatalog as CatalogRow[]).map((row) => {
        const reviewedRow = applyReviewedHoverOverride(row);
        const subcategory = mapSubcategory(row);
        const category = SUBCAT_TO_CAT[subcategory];
        const overridePrice = buildPrice(row.folder);
        const price = overridePrice ?? (row.priceNum || 0);
        const group = groupForFolder(productGroups, row.folder);
        const variantRows = (rawCatalog as CatalogRow[]).filter(source => group ? group.members.includes(source.folder ?? "") : source.folder === row.folder);
        const reviewRows = exactReviewRows(row, rawCatalog as CatalogRow[]).map(source => applyReviewRefresh(source, reviewRefresh.sources));
        const reviews = aggregateReviews(reviewRows);

        return {
            id: `p_${row.no}`,
            no: row.no,
            name: row.supplierCatalogSource === "jsk_approved_account" && row.supplierGoodsNo
                ? row.name
                : catalogDisplayName(row.name, row.folder),
            brandKo: row.brandKo,
            brandEn: row.brandEn,
            brandSlug: brandSlug(row),
            price,
            priceText: overridePrice != null ? wonText(overridePrice) : row.priceText,
            category,
            subcategory,
            promos: mapPromos(row),
            ph: (((row.no - 1) % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6,
            icon: SUBCAT_ICON[subcategory],
            season: row.season || undefined,
            seasonalFlag: row.seasonalFlag,
            folder: row.folder,
            image: row.image,
            gallery: row.gallery,
            details: row.details?.map(storefrontOfficialVisualUrl),
            supplierCatalogSource: row.supplierCatalogSource,
            supplierGoodsNo: row.supplierGoodsNo,
            supplierCatalogHistorical: row.supplierCatalogHistorical,
            assortmentWithdrawn: row.assortmentWithdrawn,
            supplierDetailImages: row.supplierDetailImages?.map((image) => ({
                src: storefrontOfficialVisualUrl(image.src),
                width: image.width,
                height: image.height,
                alt: image.alt,
            })),
            supplierDetailText: row.supplierDetailText,
            detailImageLabels: storefrontDetailImageLabels(row.detailImageLabels),
            sizeImage: row.sizeImage,
            video: storefrontVideoUrl(reviewedRow, subcategory),
            externalReviewSource: row.externalReviewSource,
            externalReviewUrl: row.externalReviewUrl,
            externalReviewCount: reviews.count,
            externalReviewAverage: reviews.average,
            externalReviewThemes: row.externalReviewThemes,
            externalReviewSnippets: reviews.snippets,
            externalReviewSources: reviews.sources,
            relatedExternalReviewProducts: variantRows.filter(source => source.folder !== row.folder && !!source.externalReviewUrl && source.externalReviewUrl !== row.externalReviewUrl)
                .map(source => ({ folder: source.folder!, name: source.name, url: source.externalReviewUrl! })),
            reviewGroup: group ? {
                key: group.key,
                canonical: group.canonical,
                variants: variantRows.filter(source => source.supplierCatalogHistorical !== true && !source.assortmentWithdrawn).map(source => ({
                    folder: source.folder!, name: source.name,
                    colors: buildColors(source.folder)?.map(color => color.name) ?? [],
                    sizes: buildSizes(source.folder)?.map(size => size.name) ?? [],
                })),
            } : undefined,
            externalReviewDisclosure: row.externalReviewDisclosure,
            priceBadgeKind: catalogPriceBadgeKind(row.brandEn, row.brandKo),
            recommendable: row.supplierCatalogHistorical !== true && row.recommendable === true,
            availability: row.availability || "unknown",
            operatorReviewedAt: row.operatorReviewedAt,
            raw: reviewedRow,
            colors: buildColors(row.folder),
            sizes: buildSizes(row.folder),
            optionLabel: buildOptionLabel(row.folder),
            inventory: inventoryForProduct(inventoryData, row.folder),
            ...buildMeta({ ...row, externalReviewCount: reviews.count || row.externalReviewCount, externalReviewAverage: reviews.average ?? row.externalReviewAverage }, price),
        };
    });
}

/** Includes historical products for stable detail routes and existing order/cart references. */
export const ALL_CATALOG: CatalogProduct[] = buildCatalog();
export const CATALOG: CatalogProduct[] = visibleProductGroups(visibleCatalogProducts(ALL_CATALOG), productGroups);

export function findById(id: string): CatalogProduct | undefined {
    return findCatalogProduct(ALL_CATALOG, id);
}
