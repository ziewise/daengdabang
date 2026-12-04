"use client";

import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useReducer,
    useState,
} from "react";
// 헤더(hooks/useAuth)가 보는 로그인 플래그(daengdabang_logged_in)와 동기화용.
// 로그인/로그아웃이 이 store 에만 기록되고 플래그가 안 바뀌어 헤더가
// "로그인" 버튼을 유지하던 버그 수정 — login/logout 에서 함께 갱신한다.
import { authStorage } from "@/lib/storage";
import { DdbApiError, loadPetProfilesSmart } from "@/lib/customer-api";
import type { CartPetAssignment } from "@/lib/pet-attribution";
import type { AuthProvider } from "@/lib/types";
import { removePaidLineQuantities } from "@/lib/cart-payment-reconciliation";
// 상품 데이터(6MB)는 담기 · 수량 변경 때만 불러온다 — 모든 화면이 처음부터 내려받지 않게(2026-10-18 앱 속도, lib/catalog-lookup.ts 설명)
import { ensureCatalogLookup, findById } from "@/lib/catalog-lookup";
import { optionPurchaseState } from "./catalog/inventory";
import { liveInventoryProduct } from "./catalog/live-inventory";

// selected — 장바구니에서 결제 대상으로 체크된 라인(기본 true). 결제는 선택된 라인만 진행.
export type CartLine = { productId: string; qty: number; color?: string; size?: string; selected?: boolean; petAssignment?: CartPetAssignment };
export type PetProfilePhotoView = {
    viewId: "front" | "left" | "right" | "back";
    dataUrl: string;
    imageName: string;
};
export type PetProfile = {
    apiProfileId?: number;
    name: string;
    breed?: string;
    size: "small" | "medium" | "large";
    age: string;
    birthMonth?: string;
    weightKg?: number;
    sex?: "male" | "female" | "unknown";
    coatColor?: string;
    coat: "short" | "medium" | "long";
    activity: "low" | "normal" | "high";
    concerns: string[];
    allergies?: string[];
    neutered?: "yes" | "no" | "unknown";
    lifeStage?: "puppy" | "adult" | "senior" | "unknown";
    photoDataUrl?: string;
    photoViews?: PetProfilePhotoView[];
    photoServerVerified?: boolean;
    rawAnalysis?: Record<string, unknown>;
    lastAnalyzedAt?: string;
};

export function hasVerifiedPetPhoto(pet: PetProfile): boolean {
    return Boolean(pet.photoDataUrl && pet.photoServerVerified);
}
export type User = {
    apiUserId?: number;
    apiAccessToken?: string;
    authProvider?: AuthProvider;
    name: string;
    email: string;
    phone?: string;
    joinedAt: string;
    pets: PetProfile[];
};
export type Order = {
    id: string;
    createdAt: string;
    lines: CartLine[];
    total: number;
    /**
     * Legacy display-only fields. Delivery PII now lives only in the
     * authenticated payment-order API and must never be persisted here.
     */
    receiver?: string;
    address?: string;
    paymentMethod: string;
    status: "test_paid" | "paid" | "preparing" | "shipped";
};

type State = {
    cart: CartLine[];
    wishlist: string[];
    user: User | null;
    orders: Order[];
};

type Action =
    | { type: "HYDRATE"; state: State }
    | { type: "ADD_TO_CART"; productId: string; qty: number; color?: string; size?: string }
    | { type: "SET_QTY"; productId: string; qty: number; color?: string; size?: string }
    | { type: "REMOVE_FROM_CART"; productId: string; color?: string; size?: string }
    | { type: "REMOVE_PAID_LINES"; lines: CartLine[] }
    | { type: "SET_SELECTED"; productId: string; color?: string; size?: string; selected: boolean }
    | { type: "SET_LINE_PET"; productId: string; color?: string; size?: string; petAssignment?: CartPetAssignment }
    | { type: "SET_ALL_SELECTED"; selected: boolean }
    | { type: "CLEAR_CART" }
    | { type: "TOGGLE_WISHLIST"; productId: string }
    | { type: "LOGIN"; user: User }
    | { type: "RENEW_MEMBER_TOKEN"; previous: string; token: string }
    | { type: "UPDATE_MEMBER_EMAIL"; email: string }
    | { type: "UPDATE_MEMBER_NAME"; name: string }
    | { type: "LOGOUT" }
    | { type: "UPSERT_PET"; pet: PetProfile }
    | { type: "SET_PETS"; pets: PetProfile[] }
    | { type: "ADD_ORDER"; order: Order };

const STORAGE_KEY = "daengdabang.store.v2";
const API_TOKEN_KEY = "ddb.api.accessToken";
const INITIAL: State = { cart: [], wishlist: [], user: null, orders: [] };

function ordersWithoutDeliveryPii(orders: Order[]): Order[] {
    return orders.map((order) => {
        const safeOrder = { ...order };
        delete safeOrder.receiver;
        delete safeOrder.address;
        return safeOrder;
    });
}

function stateForLocalStorage(snapshot: State): State {
    if (!snapshot.user) return snapshot;
    return {
        ...snapshot,
        orders: ordersWithoutDeliveryPii(snapshot.orders),
        user: {
            ...snapshot.user,
            // The bearer token already has one dedicated storage key. Do not
            // duplicate it inside the broader storefront state snapshot.
            apiAccessToken: undefined,
            pets: snapshot.user.pets.map((pet) => {
                const safePet = { ...pet };
                delete safePet.photoDataUrl;
                delete safePet.photoViews;
                delete safePet.photoServerVerified;
                delete safePet.rawAnalysis;
                return safePet;
            }),
        },
    };
}

function withoutMemberData(snapshot: State): State {
    return {
        ...snapshot,
        cart: snapshot.cart.map((line) => {
            const guestLine = { ...line };
            delete guestLine.petAssignment;
            return guestLine;
        }),
        user: null,
        wishlist: [],
        orders: [],
    };
}

function persistLoggedOutState(currentState?: State): void {
    let snapshot = currentState ?? INITIAL;
    if (!currentState) {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (raw) snapshot = { ...INITIAL, ...JSON.parse(raw) };
        } catch {
            snapshot = INITIAL;
        }
    }
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withoutMemberData(snapshot)));
    } catch {
        // A failed rewrite must not leave a stale member snapshot recoverable.
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch {
            // The in-memory logout below still has to complete.
        }
    }
}

function clearPersistedMemberSession(currentState?: State): void {
    persistLoggedOutState(currentState);
    try {
        window.localStorage.removeItem(API_TOKEN_KEY);
    } catch {
        // Continue clearing the remaining session surfaces.
    }
    try {
        authStorage.clear();
    } catch {
        // Continue to the in-memory logout even if storage is unavailable.
    }
}

// 장바구니 라인 식별 — 같은 제품도 색상/사이즈(옵션)가 다르면 다른 라인으로 본다.
function sameLine(line: CartLine, productId: string, color?: string, size?: string): boolean {
    return (
        line.productId === productId &&
        (line.color ?? "") === (color ?? "") &&
        (line.size ?? "") === (size ?? "")
    );
}

function reducer(state: State, action: Action): State {
    switch (action.type) {
        case "HYDRATE":
            return action.state;
        case "ADD_TO_CART": {
            const product = findById(action.productId);
            if (!product || !optionPurchaseState(liveInventoryProduct(product), action.color, action.size).purchasable) return state;
            const existing = state.cart.find((line) => sameLine(line, action.productId, action.color, action.size));
            if (existing) {
                return {
                    ...state,
                    cart: state.cart.map((line) =>
                        sameLine(line, action.productId, action.color, action.size)
                            ? { ...line, qty: Math.min(99, line.qty + action.qty) }
                            : line
                    ),
                };
            }
            return {
                ...state,
                cart: [...state.cart, { productId: action.productId, qty: action.qty, color: action.color, size: action.size, selected: true }],
            };
        }
        case "SET_QTY": {
            const existing = state.cart.find(line => sameLine(line, action.productId, action.color, action.size));
            const product = findById(action.productId);
            if (action.qty > (existing?.qty || 0) && (!product || !optionPurchaseState(liveInventoryProduct(product), action.color, action.size).purchasable)) return state;
            return {
                ...state,
                cart: state.cart
                    .map((line) => (sameLine(line, action.productId, action.color, action.size) ? { ...line, qty: action.qty } : line))
                    .filter((line) => line.qty > 0),
            };
        }
        case "REMOVE_FROM_CART":
            return { ...state, cart: state.cart.filter((line) => !sameLine(line, action.productId, action.color, action.size)) };
        case "REMOVE_PAID_LINES":
            return {
                ...state,
                cart: removePaidLineQuantities(state.cart, action.lines),
            };
        // 결제 대상 선택 토글(라인 단위 / 전체)
        case "SET_SELECTED":
            return {
                ...state,
                cart: state.cart.map((line) =>
                    sameLine(line, action.productId, action.color, action.size) ? { ...line, selected: action.selected } : line
                ),
            };
        case "SET_LINE_PET":
            return {
                ...state,
                cart: state.cart.map((line) =>
                    sameLine(line, action.productId, action.color, action.size)
                        ? { ...line, petAssignment: action.petAssignment }
                        : line
                ),
            };
        case "SET_ALL_SELECTED":
            return { ...state, cart: state.cart.map((line) => ({ ...line, selected: action.selected })) };
        case "CLEAR_CART":
            return { ...state, cart: [] };
        case "TOGGLE_WISHLIST": {
            const exists = state.wishlist.includes(action.productId);
            return {
                ...state,
                wishlist: exists
                    ? state.wishlist.filter((id) => id !== action.productId)
                    : [...state.wishlist, action.productId],
            };
        }
        case "LOGIN":
            return { ...withoutMemberData(state), user: action.user };
        case "RENEW_MEMBER_TOKEN":
            return state.user?.apiAccessToken === action.previous && state.user
                ? { ...state, user: { ...state.user, apiAccessToken: action.token } } : state;
        case "UPDATE_MEMBER_EMAIL":
            return state.user ? { ...state, user: { ...state.user, email: action.email } } : state;
        case "UPDATE_MEMBER_NAME":
            return state.user ? { ...state, user: { ...state.user, name: action.name } } : state;
        case "LOGOUT":
            return withoutMemberData(state);
        case "UPSERT_PET": {
            if (!state.user) return state;
            const pets = state.user.pets.filter((pet) => {
                if (action.pet.apiProfileId) {
                    if (pet.apiProfileId === action.pet.apiProfileId) return false;
                    // Replace an older local-only draft when its first server
                    // save returns an id, but never collapse two real profiles
                    // just because their display names happen to match.
                    if (!pet.apiProfileId && pet.name === action.pet.name) return false;
                    return true;
                }
                // A local-only update may replace only another local-only row.
                // Server-backed profiles are identified by id and stay intact.
                return Boolean(pet.apiProfileId) || pet.name !== action.pet.name;
            });
            return { ...state, user: { ...state.user, pets: [action.pet, ...pets] } };
        }
        case "SET_PETS":
            return state.user ? { ...state, user: { ...state.user, pets: action.pets } } : state;
        case "ADD_ORDER":
            return {
                ...state,
                orders: state.orders.some((order) => order.id === action.order.id)
                    ? state.orders.map((order) => order.id === action.order.id ? action.order : order)
                    : [action.order, ...state.orders],
            };
        default:
            return state;
    }
}

type StoreValue = {
    state: State;
    hydrated: boolean;
    addToCart: (productId: string, qty?: number, color?: string, size?: string) => void;
    setQty: (productId: string, qty: number, color?: string, size?: string) => void;
    removeFromCart: (productId: string, color?: string, size?: string) => void;
    removePaidLines: (lines: CartLine[]) => void;
    setSelected: (productId: string, selected: boolean, color?: string, size?: string) => void;
    setLinePet: (productId: string, petAssignment?: CartPetAssignment, color?: string, size?: string) => void;
    setAllSelected: (selected: boolean) => void;
    clearCart: () => void;
    toggleWishlist: (productId: string) => void;
    isWished: (productId: string) => boolean;
    login: (user: User) => void;
    updateMemberEmail: (email: string) => void;
    renewMemberToken: (previous: string, token: string) => boolean;
    updateMemberName: (name: string) => void;
    logout: () => void;
    upsertPet: (pet: PetProfile) => void;
    addOrder: (order: Order) => void;
};

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
    const [state, dispatch] = useReducer(reducer, INITIAL);
    const [hydrated, setHydrated] = useState(false);
    const memberRefreshIdentity = state.user?.email || "";
    const memberRefreshToken = state.user?.apiAccessToken;

    useEffect(() => {
        try {
            const raw = window.localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = { ...INITIAL, ...JSON.parse(raw) };
                if (parsed.user) {
                    parsed.user.apiAccessToken = window.localStorage.getItem(API_TOKEN_KEY) || parsed.user.apiAccessToken;
                }
                parsed.orders = ordersWithoutDeliveryPii(parsed.orders ?? []);
                // 선택 플래그 도입 전 저장분 보정 — 미지정(undefined)은 선택된 것으로
                parsed.cart = (parsed.cart ?? []).map((line: CartLine) => ({ ...line, selected: line.selected !== false }));
                dispatch({ type: "HYDRATE", state: parsed });
                // 과거(플래그 동기화 전)에 로그인한 사용자 보정 — user 는 있는데
                // 헤더용 로그인 플래그가 없으면 지금 세팅해 헤더를 마이페이지로 전환
                if (parsed.user && !authStorage.get()) {
                    authStorage.set({ provider: "email", ts: Date.now() });
                }
            }
        } catch {
            // Ignore corrupt local storage.
        } finally {
            setHydrated(true);
        }
    }, []);

    useEffect(() => {
        if (!hydrated) return;
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateForLocalStorage(state)));
        } catch {
            // The server remains the source of truth. A quota failure must not
            // break the live member session or discard in-memory photos.
        }
    }, [state, hydrated]);

    useEffect(() => {
        if (!memberRefreshIdentity) return;
        const onExpired = (event: Event) => {
            const rejectedToken = (event as CustomEvent<string>).detail;
            if (!rejectedToken || rejectedToken !== memberRefreshToken || window.localStorage.getItem(API_TOKEN_KEY) !== rejectedToken) return;
            clearPersistedMemberSession();
            dispatch({ type: "LOGOUT" });
        };
        const onStorage = (event: StorageEvent) => {
            if (event.key !== STORAGE_KEY) return;
            if (event.newValue === null) {
                dispatch({ type: "LOGOUT" });
                return;
            }
            try {
                const next = JSON.parse(event.newValue) as Partial<State>;
                if (!next.user) dispatch({ type: "LOGOUT" });
            } catch {
                // Ignore malformed writes from another tab.
            }
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener("ddb:member-session-expired", onExpired);
        return () => {
            window.removeEventListener("storage", onStorage);
            window.removeEventListener("ddb:member-session-expired", onExpired);
        };
    }, [memberRefreshIdentity, memberRefreshToken]);

    useEffect(() => {
        if (!hydrated || !memberRefreshIdentity) return;
        let cancelled = false;
        loadPetProfilesSmart(memberRefreshToken)
            .then((pets) => {
                if (!cancelled && pets) dispatch({ type: "SET_PETS", pets });
            })
            .catch((error) => {
                if (!cancelled && window.localStorage.getItem(API_TOKEN_KEY) === (memberRefreshToken || null)
                    && error instanceof DdbApiError && error.status === 401) {
                    clearPersistedMemberSession();
                    dispatch({ type: "LOGOUT" });
                }
                // Keep the last local snapshot only for transient/offline failures.
                // An expired API session must not keep impersonating a signed-in member.
            });
        return () => {
            cancelled = true;
        };
    }, [hydrated, memberRefreshIdentity, memberRefreshToken]);

    const value = useMemo<StoreValue>(
        () => ({
            state,
            hydrated,
            // 담기 · 수량 변경은 상품 데이터를 불러온 뒤 같은 검사(살 수 없는 옵션 막기)를 거쳐 반영 — 상품 화면에서는 이미 불러온 상태라 바로 반영
            // (불러오기 실패 시에는 예전에 상품을 못 찾았을 때처럼 담지 않음)
            addToCart: (productId, qty = 1, color, size) => {
                void ensureCatalogLookup().then(() => dispatch({ type: "ADD_TO_CART", productId, qty, color, size }), () => undefined);
            },
            setQty: (productId, qty, color, size) => {
                // 줄이기 · 빼기는 검사가 필요 없어 바로(오프라인이어도 됨), 늘리기만 상품 데이터를 불러온 뒤
                const current = state.cart.find((line) => sameLine(line, productId, color, size))?.qty || 0;
                if (qty <= current) { dispatch({ type: "SET_QTY", productId, qty, color, size }); return; }
                void ensureCatalogLookup().then(() => dispatch({ type: "SET_QTY", productId, qty, color, size }), () => undefined);
            },
            removeFromCart: (productId, color, size) => dispatch({ type: "REMOVE_FROM_CART", productId, color, size }),
            removePaidLines: (lines) => dispatch({ type: "REMOVE_PAID_LINES", lines }),
            setSelected: (productId, selected, color, size) => dispatch({ type: "SET_SELECTED", productId, color, size, selected }),
            setLinePet: (productId, petAssignment, color, size) => dispatch({ type: "SET_LINE_PET", productId, color, size, petAssignment }),
            setAllSelected: (selected) => dispatch({ type: "SET_ALL_SELECTED", selected }),
            clearCart: () => dispatch({ type: "CLEAR_CART" }),
            toggleWishlist: (productId) => dispatch({ type: "TOGGLE_WISHLIST", productId }),
            isWished: (productId) => state.wishlist.includes(productId),
            login: (user) => {
                // 헤더/추천 섹션이 보는 로그인 플래그도 함께 세팅(마이페이지 버튼 전환)
                authStorage.set({ provider: user.authProvider ?? "email", ts: Date.now() });
                dispatch({ type: "LOGIN", user });
            },
            renewMemberToken: (previous, token) => {
                if (state.user?.apiAccessToken !== previous || window.localStorage.getItem(API_TOKEN_KEY) !== previous) return false;
                window.localStorage.setItem(API_TOKEN_KEY, token);
                dispatch({ type: "RENEW_MEMBER_TOKEN", previous, token });
                return true;
            },
            updateMemberEmail: (email) => dispatch({ type: "UPDATE_MEMBER_EMAIL", email }),
            updateMemberName: (name) => dispatch({ type: "UPDATE_MEMBER_NAME", name }),
            logout: () => {
                clearPersistedMemberSession(state);
                dispatch({ type: "LOGOUT" });
            },
            upsertPet: (pet) => dispatch({ type: "UPSERT_PET", pet }),
            addOrder: (order) => dispatch({ type: "ADD_ORDER", order }),
        }),
        [state, hydrated]
    );

    return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
    const value = useContext(StoreContext);
    if (!value) throw new Error("useStore must be used inside StoreProvider");
    return value;
}

export function useCart() {
    const store = useStore();
    const count = store.state.cart.reduce((sum, line) => sum + line.qty, 0);
    return { ...store, lines: store.state.cart, count };
}

export function useAuth() {
    const store = useStore();
    return {
        hydrated: store.hydrated,
        user: store.state.user,
        login: store.login,
        updateMemberEmail: store.updateMemberEmail,
        renewMemberToken: store.renewMemberToken,
        updateMemberName: store.updateMemberName,
        logout: store.logout,
        upsertPet: store.upsertPet,
    };
}
