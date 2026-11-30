import rawBundles from "./bundle-data.json";
import { findById, type CatalogProduct } from "@/lib/catalog";

export type BundleAssetStatus = "ready" | "needs_video" | "draft";
export type BundleSource = "curated" | "ai";

export interface BundleDefinition {
    slug: string;
    title: string;
    subtitle: string;
    badge: string;
    theme: string;
    story: string;
    reason: string;
    productIds: string[];
    discountRate: number;
    priority: number;
    assetStatus: BundleAssetStatus;
    source: BundleSource;
    poster?: string;
    video?: string;
    showroom?: string[];
    videoPrompt: string;
}

export interface Bundle extends BundleDefinition {
    products: CatalogProduct[];
    basePrice: number;
    salePrice: number;
    savings: number;
}

const definitions = rawBundles as BundleDefinition[];

/** These contracted brands must keep the supplier's exact retail price. */
export function allowsBundleDiscount(product: Pick<CatalogProduct, "brandEn" | "brandKo">): boolean {
    const brands = [product.brandEn, product.brandKo]
        .map((brand) => String(brand || "").toLowerCase().replace(/[\s_-]+/g, ""));
    return !brands.some((brand) => ["ruffwear", "rexspecs", "러프웨어", "리프웨어", "렉스스펙스"].includes(brand));
}

function roundToHundred(value: number): number {
    return Math.max(0, Math.round(value / 100) * 100);
}

function resolveProducts(productIds: string[]): CatalogProduct[] {
    return productIds.map((id) => findById(id)).filter(Boolean) as CatalogProduct[];
}

export const BUNDLE_DEFINITIONS: BundleDefinition[] = definitions;

export const BUNDLES: Bundle[] = definitions
    .filter((bundle) => {
        const products = resolveProducts(bundle.productIds);
        return products.length === bundle.productIds.length
            && products.every((product) => !product.supplierCatalogHistorical && !product.assortmentWithdrawn)
            && (bundle.discountRate <= 0 || products.every(allowsBundleDiscount));
    })
    .map((bundle) => {
        const products = resolveProducts(bundle.productIds);
        const basePrice = products.reduce((sum, product) => sum + product.price, 0);
        const salePrice = roundToHundred(basePrice * (1 - bundle.discountRate / 100));
        return {
            ...bundle,
            products,
            basePrice,
            salePrice,
            savings: Math.max(0, basePrice - salePrice),
        };
    })
    .filter((bundle) => bundle.products.length > 0)
    .sort((a, b) => b.priority - a.priority || a.title.localeCompare(b.title, "ko"));

export function getFeaturedBundles(limit = 8): Bundle[] {
    return BUNDLES.filter((bundle) => bundle.assetStatus === "ready").slice(0, limit);
}

export function getSmartBundles(limit = 8): Bundle[] {
    return BUNDLES.filter((bundle) => bundle.source === "ai").slice(0, limit);
}

export function getBundleBySlug(slug: string): Bundle | undefined {
    return BUNDLES.find((bundle) => bundle.slug === slug);
}

export function bundleHref(bundle: Pick<BundleDefinition, "slug">): string {
    return `/bundle/${bundle.slug}`;
}

export function bundleCustomerBadge(bundle: Pick<BundleDefinition, "badge">): string {
    return bundle.badge === "완성 영상" ? "영상 미리보기" : bundle.badge;
}

export function bundleImageCandidates(bundle: Bundle): string[] {
    if (bundle.poster) return [bundle.poster];
    return bundle.products.map((product) => product.image).filter(Boolean) as string[];
}
