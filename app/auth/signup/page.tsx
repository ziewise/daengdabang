"use client";

/*
 * 회원가입(/auth/signup) — 2026-10-24 웹 크레파스 결: 이름표(su-* · data-signup-web)만 붙이고 꾸밈은 app/auth-web.css(웹 전용).
 * 무지개 고리 강아지 · 영문 손글씨 · 주아 제목 · 쿠션 판 · 크림 입력칸 · 분홍 알약. 가입 · 인증 · 사진 분석 동작 그대로.
 * 2026-10-26 웹: "이메일 확인 후 계정 열기"(activation) 화면에 3D 그림 · 손글씨 꼬리표(hidden → 웹 CSS로 보임) ·
 *   가운데 제목 · 해요체 설명(useWebScreen 으로 웹에서만)을 더함. 꾸밈은 app/auth-web.css "이메일 확인 화면". 앱 글 · 모양 그대로.
 */

import { useI18n } from "@/lib/i18n";
import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import SignupAccess from "@/components/auth/SignupAccess";
// 그림 부품 — 이 파일은 브라우저 기본 Image(사진 읽기)도 쓰므로 이름을 NextImage 로
import NextImage from "next/image";
import "../../auth-web.css";
import "../../signup-web.css";
import {
    customerApiErrorMessage,
    DdbApiError,
    ddbApiReady,
    loadPetProfilesSmart,
    loginCustomer,
    savePetProfileSmart,
    setCustomerToken,
    signupCustomer,
} from "@/lib/customer-api";
import {
    analyzePetLensSmart,
    getPetLensStorefrontCandidates,
    getPetLensWeightEstimate,
    type PetLensWeightEstimate,
} from "@/lib/daengdabang-llm";
import { resizePetPhoto } from "@/lib/pet-photo";
import {
    clearPetLensSignupDraft,
    loadPetLensSignupDraft,
    savePetLensSignupDraft,
} from "@/lib/petlens-signup-draft";
import {
    SIGNUP_PRIVACY_VERSION,
    SIGNUP_PETLENS_PRIVACY_CONSENT,
    SIGNUP_REQUIRED_PRIVACY_CONSENT,
    SIGNUP_TERMS_VERSION,
    SIGNUP_TERMS_AGREEMENT,
} from "@/lib/signup-agreements";
import {
    getPetBreedVisual,
    isPetBreedId,
    PET_BREEDS,
    resolvePetBreedIdExact,
} from "@/lib/pet-companion-breeds";
import { useAuth, type PetProfile, type User } from "@/lib/store";
import { useDdbApiReady } from "@/hooks/useDdbApiReady";
import { useWebScreen } from "@/hooks/useWebScreen";
import SignupWebFlow, { type SignupWebErrorKind } from "@/components/auth/signup-web/SignupWebFlow";
import SocialAuthButtons from "@/components/auth/SocialAuthButtons";
import SignupBotChallenge, { signupTurnstileSiteKey } from "@/components/auth/SignupBotChallenge";
import SignupEmailVerification, { type SignupEmailVerificationResult } from "@/components/auth/SignupEmailVerification";
import DaengLabCoinMark from "@/components/petlens/DaengLabCoinMark";
import { safeInternalRedirect } from "@/lib/internal-redirect";
import { petLensPostAuthDestination } from "@/lib/petlens-routing";
import {
    clearSignupActivationResume,
    clearSignupEmailResume,
    loadSignupActivationResume,
    loadSignupEmailResume,
    saveSignupActivationResume,
    saveSignupEmailResume,
} from "@/lib/signup-email-verification";
import { trackSignupCompleted } from "@/lib/storefront-analytics";

const CONCERN_OPTIONS = ["눈 보호", "피부/발바닥 케어", "체중 관리", "산책 안전", "놀이/분리불안"];
const CUSTOM_BREED_OPTION = "__custom";
const passwordUtf8Bytes = (value: string) => new TextEncoder().encode(value).length;
const subscribeToLocation = () => () => {};
const getServerRedirect = () => null;
const getClientRedirect = () => {
    if (typeof window === "undefined") return null;
    const redirect = new URLSearchParams(window.location.search).get("redirect");
    return safeInternalRedirect(redirect, window.location.origin);
};
const PET_PHOTO_VIEWS = [
    { id: "front", label: "정면", helper: "얼굴·가슴" },
    { id: "left", label: "왼쪽", helper: "옆선·다리" },
    { id: "right", label: "오른쪽", helper: "반대 옆선" },
    { id: "back", label: "뒷면", helper: "등선·꼬리" },
] as const;
type PetPhotoViewId = typeof PET_PHOTO_VIEWS[number]["id"];
type PetPhotoCapture = {
    dataUrl: string;
    imageName: string;
    file?: File;
    restored?: boolean;
};
type PetPhotoCaptures = Partial<Record<PetPhotoViewId, PetPhotoCapture>>;
type PendingBonusVerification = {
    kind: "bonus";
    member: User;
    destination: string;
};
type PendingAccountActivation = {
    kind: "activation";
    apiUserId: number;
    name: string;
    email: string;
    destination: string;
    pets: PetProfile[];
    verified: boolean;
    activationToken?: string;
    activationExpiresAt?: number;
};
type PendingVerification = PendingBonusVerification | PendingAccountActivation;

const PET_PHOTO_VIEW_LABELS = PET_PHOTO_VIEWS.reduce((acc, view) => {
    acc[view.id] = view.label;
    return acc;
}, {} as Record<PetPhotoViewId, string>);

function petLensCandidateMessage(rawAnalysis: unknown) {
    const candidates = getPetLensStorefrontCandidates(rawAnalysis);
    const labels = [
        candidates.size ? "크기" : "",
        candidates.coat ? "모질" : "",
        candidates.coatColor ? "털 색상" : "",
        candidates.weightEstimate ? "예상 체중 범위" : "",
    ].filter(Boolean);
    if (labels.length === 0) {
        return "신뢰 가능한 자동 후보를 확정하지 못해 기존 입력값을 유지했습니다. 실제 정보를 직접 확인해 주세요.";
    }
    return `사진 분석 후보(${labels.join("·")})를 불러왔습니다. 가입 전에 실제 정보와 맞는지 확인해 주세요.`;
}

function petPhotoViewEntries(views: PetPhotoCaptures): Array<[PetPhotoViewId, PetPhotoCapture]> {
    return PET_PHOTO_VIEWS
        .map((view): [PetPhotoViewId, PetPhotoCapture | undefined] => [view.id, views[view.id]])
        .filter((entry): entry is [PetPhotoViewId, PetPhotoCapture] => Boolean(entry[1]));
}

function petPhotoViewCount(views: PetPhotoCaptures) {
    return petPhotoViewEntries(views).length;
}

function primaryPetPhotoEntry(views: PetPhotoCaptures): [PetPhotoViewId, PetPhotoCapture] | undefined {
    if (views.front) return ["front", views.front];
    return petPhotoViewEntries(views)[0];
}

function petPhotoViewMetadata(views: PetPhotoCaptures) {
    return petPhotoViewEntries(views).map(([viewId, photo]) => ({
        viewId,
        label: PET_PHOTO_VIEW_LABELS[viewId],
        imageName: photo.imageName,
        usedForPetLensAnalysis: true,
    }));
}

function loadSignupImage(dataUrl: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("PetLens image could not be loaded."));
        image.src = dataUrl;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("PetLens contact sheet could not be generated."));
        }, type, quality);
    });
}

async function buildPetLensViewSheet(views: PetPhotoCaptures) {
    const entries = petPhotoViewEntries(views);
    if (entries.length === 0) return undefined;
    if (entries.length === 1 && entries[0][1].file) {
        const [viewId, photo] = entries[0];
        return {
            file: photo.file,
            imageName: `${PET_PHOTO_VIEW_LABELS[viewId]}_${photo.imageName}`,
        };
    }

    const cellSize = 480;
    const labelHeight = 48;
    const padding = 18;
    const canvas = document.createElement("canvas");
    canvas.width = cellSize * 2;
    canvas.height = cellSize * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("PetLens contact sheet is not supported.");
    ctx.fillStyle = "#fffaf3";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#e8ddd2";
    ctx.lineWidth = 3;
    ctx.font = "700 28px sans-serif";
    ctx.textBaseline = "middle";

    await Promise.all(entries.map(async ([viewId, photo], index) => {
        const image = await loadSignupImage(photo.dataUrl);
        const column = index % 2;
        const row = Math.floor(index / 2);
        const x = column * cellSize;
        const y = row * cellSize;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + 6, y + 6, cellSize - 12, cellSize - 12);
        ctx.strokeRect(x + 6, y + 6, cellSize - 12, cellSize - 12);
        ctx.fillStyle = "#2f2926";
        ctx.fillText(PET_PHOTO_VIEW_LABELS[viewId], x + padding, y + labelHeight / 2);

        const drawX = x + padding;
        const drawY = y + labelHeight;
        const drawWidth = cellSize - padding * 2;
        const drawHeight = cellSize - labelHeight - padding;
        const scale = Math.min(drawWidth / image.width, drawHeight / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        const offsetX = drawX + (drawWidth - width) / 2;
        const offsetY = drawY + (drawHeight - height) / 2;
        ctx.drawImage(image, offsetX, offsetY, width, height);
    }));

    const blob = await canvasToBlob(canvas, "image/jpeg", 0.88);
    return {
        file: new File([blob], "daengdabang-petlens-four-view.jpg", {
            type: "image/jpeg",
            lastModified: Date.now(),
        }),
        imageName: "정면-좌-우-뒷면 PetLens 분석 시트.jpg",
    };
}

export default function SignupPage() {
    const redirect = useSyncExternalStore(subscribeToLocation, getClientRedirect, getServerRedirect);
    return <SignupAccess loginHref={redirect ? `/auth/login?redirect=${encodeURIComponent(redirect)}` : "/auth/login"}><SignupForm redirect={redirect} /></SignupAccess>;
}

function SignupForm({ redirect }: { redirect: string | null }) {
    const { menuLabel: labelText } = useI18n();
    const router = useRouter();
    const { login, updateMemberEmail, user } = useAuth();
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [petName, setPetName] = useState("");
    const [petAge, setPetAge] = useState("성견");
    const [petSize, setPetSize] = useState<PetProfile["size"]>("medium");
    const [petWeightKg, setPetWeightKg] = useState("");
    const [petWeightEstimate, setPetWeightEstimate] = useState<PetLensWeightEstimate | undefined>();
    const [petSex, setPetSex] = useState<NonNullable<PetProfile["sex"]>>("unknown");
    const [petCoatColor, setPetCoatColor] = useState("");
    const [petCoatColorSource, setPetCoatColorSource] = useState<"" | "ai" | "manual">("");
    const [petCoat, setPetCoat] = useState<PetProfile["coat"]>("medium");
    const [petActivity, setPetActivity] = useState<PetProfile["activity"]>("normal");
    const [petConcerns, setPetConcerns] = useState<string[]>(["일상 케어"]);
    const [petPhotoDataUrl, setPetPhotoDataUrl] = useState<string | undefined>();
    const [petPhotoViews, setPetPhotoViews] = useState<PetPhotoCaptures>({});
    const [petBreedId, setPetBreedId] = useState("");
    const [petBreedCustom, setPetBreedCustom] = useState("");
    const [petBreedSource, setPetBreedSource] = useState<"" | "ai" | "manual">("");
    const [petBreedMessage, setPetBreedMessage] = useState("");
    const [petAnalysisMessage, setPetAnalysisMessage] = useState("");
    const [petRawAnalysis, setPetRawAnalysis] = useState<Record<string, unknown> | undefined>();
    const [photoLoading, setPhotoLoading] = useState(false);
    const [photoError, setPhotoError] = useState("");
    const [error, setError] = useState("");
    // 웹 새 가입 화면의 갈림길(이미 가입된 이메일 · 가입 불가 이메일) — 앱 화면은 안 씀
    const [errorKind, setErrorKind] = useState<SignupWebErrorKind>("");
    const [loading, setLoading] = useState(false);
    const [pendingVerification, setPendingVerification] = useState<PendingVerification | null>(null);
    const [activationFinalizing, setActivationFinalizing] = useState(false);
    const [activationLoginError, setActivationLoginError] = useState("");
    const activationFinalizeInFlightRef = useRef(false);
    const petPhotoViewsRef = useRef<PetPhotoCaptures>({});
    const photoCaptureInFlight = useRef(false);
    const [agreeTerms, setAgreeTerms] = useState(false);
    const [agreePrivacy, setAgreePrivacy] = useState(false);
    const [agreePetLensPrivacy, setAgreePetLensPrivacy] = useState(false);
    const [botToken, setBotToken] = useState("");
    const [botResetKey, setBotResetKey] = useState(0);
    const apiReady = useDdbApiReady();
    // 웹이면 단계별 새 가입 화면(SignupWebFlow), 앱이면 아래 한 장 화면 그대로
    const webScreen = useWebScreen();
    const botChallengeConfigured = Boolean(signupTurnstileSiteKey());
    const requiredConsentsAccepted = agreeTerms && agreePrivacy;
    const signupSecurityReady = (
        botChallengeConfigured
        && requiredConsentsAccepted
        && Boolean(botToken)
    );

    useEffect(() => {
        const draft = loadPetLensSignupDraft();
        if (!draft) return;
        const restoreId = window.setTimeout(() => {
            setPetName(draft.name || "우리 아이");
            setPetAge(draft.age || "성견");
            setPetSize(draft.size);
            setPetCoat(draft.coat);
            setPetActivity(draft.activity);
            setPetConcerns(draft.concerns.length > 0 ? draft.concerns : ["일상 케어"]);
            setPetPhotoDataUrl(draft.photoDataUrl);
            if (draft.photoViews?.length) {
                const restored = draft.photoViews.reduce<PetPhotoCaptures>((views, photo) => {
                    views[photo.viewId] = {
                        dataUrl: photo.dataUrl,
                        imageName: photo.imageName,
                        restored: true,
                    };
                    return views;
                }, {});
                if (Object.keys(petPhotoViewsRef.current).length === 0) {
                    petPhotoViewsRef.current = restored;
                    setPetPhotoViews(restored);
                }
            } else if (draft.photoDataUrl) {
                const restored = { front: { dataUrl: draft.photoDataUrl, imageName: "펫렌즈 저장 사진", restored: true } };
                if (Object.keys(petPhotoViewsRef.current).length === 0) {
                    petPhotoViewsRef.current = restored;
                    setPetPhotoViews(restored);
                }
            }
            setPetRawAnalysis(draft.rawAnalysis);
            if (draft.rawAnalysis?.petLensDraftPhotosDropped === true) {
                setPhotoError("브라우저 저장 공간이 부족해 이전 사진은 옮기지 못했습니다. 네 방향 사진을 다시 등록해 주세요.");
            }
            setPetWeightEstimate(getPetLensWeightEstimate(draft.rawAnalysis));
            setPetSex("unknown");
            if (draft.coatColor) {
                setPetCoatColor(draft.coatColor);
                setPetCoatColorSource("ai");
            }
            const rawBreedCandidate = (draft.breed || "").trim();
            const candidateId = resolvePetBreedIdExact(rawBreedCandidate, "");
            if (candidateId && isPetBreedId(candidateId)) {
                const candidate = getPetBreedVisual(candidateId);
                setPetBreedId(candidateId);
                setPetBreedCustom("");
                setPetBreedSource("ai");
                setPetBreedMessage(`펫렌즈 견종 후보: ${candidate.ko} · ${candidate.en}. 실제 견종인지 확인하거나 수정해 주세요.`);
            } else if (rawBreedCandidate) {
                setPetBreedId(CUSTOM_BREED_OPTION);
                setPetBreedCustom(rawBreedCandidate);
                setPetBreedSource("ai");
                setPetBreedMessage(`펫렌즈 견종 후보: ${rawBreedCandidate}. 120종 캐릭터 목록 밖의 견종 또는 상위 분류이므로 직접 확인해 주세요.`);
            } else {
                setPetBreedMessage("펫렌즈 분석을 불러왔습니다. 실제 견종을 직접 선택해 주세요.");
            }
            setPetAnalysisMessage(petLensCandidateMessage(draft.rawAnalysis));
        }, 0);
        return () => window.clearTimeout(restoreId);
    }, []);

    useEffect(() => {
        if (pendingVerification) return;
        const activationResume = loadSignupActivationResume();
        if (activationResume) {
            const stagedPet = loadPetLensSignupDraft();
            const restoreId = window.setTimeout(() => {
                setName(activationResume.name);
                setEmail(activationResume.email);
                setPendingVerification({
                    kind: "activation",
                    apiUserId: activationResume.apiUserId,
                    name: activationResume.name,
                    email: activationResume.email,
                    destination: activationResume.returnTo,
                    pets: stagedPet ? [stagedPet] : [],
                    verified: activationResume.phase === "verified_login",
                    activationToken: activationResume.activationToken,
                    activationExpiresAt: activationResume.activationExpiresAt,
                });
            }, 0);
            return () => window.clearTimeout(restoreId);
        }
        if (!user?.apiAccessToken) return;
        const resume = loadSignupEmailResume();
        if (resume?.source !== "email") return;
        const restoreId = window.setTimeout(() => {
            setPendingVerification({
                kind: "bonus",
                member: user,
                destination: resume.returnTo,
            });
        }, 0);
        return () => window.clearTimeout(restoreId);
    }, [pendingVerification, user]);

    const toggleConcern = (concern: string) => {
        setPetConcerns((prev) =>
            prev.includes(concern)
                ? prev.filter((item) => item !== concern)
                : [...prev.filter((item) => item !== "일상 케어"), concern]
        );
    };

    const handlePetPhotoView = async (viewId: PetPhotoViewId, file?: File) => {
        if (!file || photoCaptureInFlight.current) return;
        photoCaptureInFlight.current = true;
        setPhotoLoading(true);
        setPhotoError("");
        setPetBreedId("");
        setPetBreedCustom("");
        setPetBreedSource("");
        setPetBreedMessage("");
        setPetAnalysisMessage("");
        setPetRawAnalysis(undefined);
        setPetWeightEstimate(undefined);
        if (petCoatColorSource === "ai") {
            setPetCoatColor("");
            setPetCoatColorSource("");
        }
        try {
            const dataUrl = await resizePetPhoto(file);
            const nextViews: PetPhotoCaptures = {
                ...petPhotoViewsRef.current,
                [viewId]: {
                    dataUrl,
                    imageName: file.name,
                    file,
                },
            };
            petPhotoViewsRef.current = nextViews;
            const primaryEntry = primaryPetPhotoEntry(nextViews);
            const primaryPhoto = primaryEntry?.[1];
            const viewMeta = petPhotoViewMetadata(nextViews);
            const viewCount = petPhotoViewCount(nextViews);
            setPetPhotoViews(nextViews);
            setPetPhotoDataUrl(primaryPhoto?.dataUrl || dataUrl);

            // The server classifier is helpful when configured, but its result
            // is always shown as an editable candidate. A missing/unavailable
            // model must never silently turn a member's dog into a poodle.
            if (!ddbApiReady()) {
                setPetBreedMessage(`사진 ${viewCount}장을 준비했습니다. 견종을 직접 선택해 주세요.`);
                return;
            }

            try {
                const analysisImage = await buildPetLensViewSheet(nextViews);
                if (!analysisImage) return;
                const analysis = await analyzePetLensSmart({
                    name: petName,
                    age: petAge,
                    size: petSize,
                    coat: petCoat,
                    activity: petActivity,
                    concerns: petConcerns,
                    imageName: analysisImage.imageName,
                    photoDataUrl: primaryPhoto?.dataUrl || dataUrl,
                    photoViews: viewMeta,
                }, analysisImage.file);
                const rawAnalysis = {
                    ...(analysis.profile.rawAnalysis || {}),
                    petPhotoViews: viewMeta,
                    petPhotoViewCount: viewMeta.length,
                    petPhotoPrimaryView: primaryEntry?.[0] || viewId,
                    multiViewAnalysis: {
                        enabled: viewMeta.length > 1,
                        source: viewMeta.length > 1 ? "signup_multiview_contact_sheet" : "signup_single_photo",
                        imageName: analysisImage.imageName,
                        requiresUserConfirmation: true,
                    },
                };
                setPetRawAnalysis(rawAnalysis);
                setPetSize(analysis.profile.size);
                setPetCoat(analysis.profile.coat);
                setPetWeightEstimate(getPetLensWeightEstimate(rawAnalysis));
                if (analysis.profile.coatColor) {
                    setPetCoatColor(analysis.profile.coatColor);
                    setPetCoatColorSource("ai");
                }
                setPetAnalysisMessage(
                    `${petLensCandidateMessage(rawAnalysis)}${viewMeta.length > 1 ? " 여러 방향 사진을 함께 비교해 확인했습니다." : ""}`
                );
                const rawBreedCandidate = (analysis.profile.breed || "").trim();
                const candidateId = resolvePetBreedIdExact(rawBreedCandidate, "");
                if (candidateId && isPetBreedId(candidateId)) {
                    const candidate = getPetBreedVisual(candidateId);
                    setPetBreedId(candidateId);
                    setPetBreedCustom("");
                    setPetBreedSource("ai");
                    setPetBreedMessage(`사진 분석 후보: ${candidate.ko} · ${candidate.en}. 아래에서 꼭 확인하거나 수정해 주세요.`);
                } else if (rawBreedCandidate) {
                    setPetBreedId(CUSTOM_BREED_OPTION);
                    setPetBreedCustom(rawBreedCandidate);
                    setPetBreedSource("ai");
                    setPetBreedMessage(`사진 분석 후보: ${rawBreedCandidate}. 목록 외 견종/믹스견 입력값으로 가져왔으니 꼭 확인해 주세요.`);
                } else {
                    setPetBreedMessage("사진 분석 결과를 확정하지 못했습니다. 아래 120종 중 견종을 직접 선택해 주세요.");
                }
            } catch {
                setPetBreedMessage(`사진 ${viewCount}장은 준비되었지만 견종 분석을 확정하지 못했습니다. 아래에서 직접 선택해 주세요.`);
            }
        } catch {
            setPhotoError("사진을 불러오지 못했습니다. 다른 이미지를 선택해 주세요.");
        } finally {
            photoCaptureInFlight.current = false;
            setPhotoLoading(false);
        }
    };

    // 견종 고르기(앱 · 웹 같이 씀 — 원래 고르기 칸 동작 그대로 꺼냄)
    const selectBreed = (nextBreedId: string) => {
        setPetBreedId(nextBreedId);
        setPetBreedSource(nextBreedId ? "manual" : "");
        if (isPetBreedId(nextBreedId)) {
            const selected = getPetBreedVisual(nextBreedId);
            setPetBreedCustom("");
            setPetBreedMessage(`선택됨: ${selected.ko} · ${selected.en}`);
        } else if (nextBreedId === CUSTOM_BREED_OPTION) {
            setPetBreedMessage("목록 외 견종 또는 믹스견 이름을 아래에 직접 입력해 주세요.");
        } else {
            setPetBreedCustom("");
            setPetBreedMessage("");
        }
    };

    // options.skipPet — 웹 새 가입 화면에서 "우리 아이는 나중에"를 고르면 입력해 둔 반려견 정보를 저장하지 않음(앱은 넘기지 않음 → 그대로)
    const submit = async (event: FormEvent, options: { skipPet?: boolean } = {}) => {
        event.preventDefault();
        setError("");
        setErrorKind("");
        if (!ddbApiReady()) {
            setCustomerToken();
            setError("지금은 회원가입 준비 중입니다. 잠시 후 다시 이용해 주세요.");
            return;
        }
        const passwordBytes = passwordUtf8Bytes(password);
        if (password.length < 8 || passwordBytes > 72) {
            setError("비밀번호는 8자 이상, 최대 72바이트로 입력해 주세요.");
            return;
        }
        if (!agreeTerms || !agreePrivacy) {
            setError("필수 약관과 개인정보 수집·이용에 동의해 주세요.");
            return;
        }
        if (!botChallengeConfigured) {
            setError("가입 보안 확인을 준비 중입니다. 잠시 후 다시 이용해 주세요.");
            return;
        }
        if (!botToken) {
            setError("가입 보안 확인을 완료해 주세요.");
            return;
        }
        const weightText = petWeightKg.trim();
        const confirmedWeightKg = weightText ? Number(weightText) : undefined;
        if (
            confirmedWeightKg !== undefined &&
            (!Number.isFinite(confirmedWeightKg) || confirmedWeightKg < 0.1 || confirmedWeightKg > 120)
        ) {
            setError("현재 체중은 직접 확인한 값으로 0.1~120kg 사이를 입력해 주세요.");
            return;
        }
        const photoViewMeta = petPhotoViewMetadata(petPhotoViews);
        const primaryPhotoView = primaryPetPhotoEntry(petPhotoViews)?.[0];
        const shouldCreatePet = !options.skipPet && Boolean(
            petName.trim() ||
            petPhotoDataUrl ||
            photoViewMeta.length > 0 ||
            petBreedId ||
            petBreedCustom.trim() ||
            confirmedWeightKg !== undefined ||
            petCoatColor.trim() ||
            petSex !== "unknown"
        );
        if (shouldCreatePet && !agreePetLensPrivacy) {
            setError("반려동물 사진·품종·체중 등 PetLens 프로필을 함께 저장하려면 선택 개인정보 수집·이용 동의가 필요합니다. 동의하지 않아도 회원가입은 가능하며, 가입 후 마이페이지에서 다시 등록할 수 있습니다.");
            return;
        }
        const customBreed = petBreedId === CUSTOM_BREED_OPTION ? petBreedCustom.trim().slice(0, 100) : "";
        if (shouldCreatePet && !isPetBreedId(petBreedId) && customBreed.length < 2) {
            setError("반려견 사진 또는 정보를 등록하셨다면, 아래에서 우리 아이의 견종을 확인해 주세요.");
            return;
        }
        const selectedBreed = isPetBreedId(petBreedId)
            ? getPetBreedVisual(petBreedId)
            : null;
        const confirmedBreed = selectedBreed?.ko || customBreed || undefined;
        const pets: PetProfile[] = shouldCreatePet
            ? [{
                name: petName.trim() || "우리 아이",
                breed: confirmedBreed,
                size: petSize,
                age: petAge.trim() || "성견",
                weightKg: confirmedWeightKg,
                sex: petSex,
                coatColor: petCoatColor.trim() || undefined,
                coat: petCoat,
                activity: petActivity,
                concerns: petConcerns.length > 0 ? petConcerns : ["일상 케어"],
                photoDataUrl: petPhotoDataUrl,
                photoViews: petPhotoViewEntries(petPhotoViews).map(([viewId, photo]) => ({
                    viewId,
                    dataUrl: photo.dataUrl,
                    imageName: photo.imageName,
                })),
                rawAnalysis: confirmedBreed
                    ? {
                        ...(petRawAnalysis || {}),
                        ...(photoViewMeta.length > 0 ? {
                            petPhotoViews: photoViewMeta,
                            petPhotoViewCount: photoViewMeta.length,
                            petPhotoPrimaryView: primaryPhotoView,
                        } : {}),
                        ...(selectedBreed ? {
                        breedId: selectedBreed.id,
                        breed_ko: selectedBreed.ko,
                        breed_en: selectedBreed.en,
                        } : {
                            breed_ko: confirmedBreed,
                        }),
                        breedSource: petBreedSource || "manual",
                        storefrontConfirmation: {
                            size: petSize,
                            weightKgSource: confirmedWeightKg === undefined ? "not_provided" : "member_input",
                            sexSource: petSex === "unknown" ? "not_provided" : "member_input",
                            coatColorSource: petCoatColor.trim() ? (petCoatColorSource || "manual") : "not_provided",
                        },
                    }
                    : undefined,
                lastAnalyzedAt: new Date().toISOString(),
            }]
            : [];

        setLoading(true);
        try {
            const apiUser = await signupCustomer({
                email: email.trim(),
                password,
                name: name.trim() || "댕다방 회원",
                bot_token: botToken,
                terms_version: SIGNUP_TERMS_VERSION,
                privacy_version: SIGNUP_PRIVACY_VERSION,
            });
            const destination = petLensPostAuthDestination(redirect, pets);
            if (apiUser.email_verification_required) {
                const activationToken = String(apiUser.activation_token || "");
                const activationExpiresIn = Number(apiUser.activation_expires_in || 0);
                if (activationToken.length < 20 || activationExpiresIn <= 0) {
                    throw new Error("Signup activation grant is missing.");
                }
                const createdAt = Date.now();
                const activationExpiresAt = createdAt + activationExpiresIn * 1_000;
                clearPetLensSignupDraft();
                if (pets[0]) savePetLensSignupDraft(pets[0]);
                setCustomerToken();
                clearSignupEmailResume();
                saveSignupActivationResume({
                    phase: "pending_email",
                    email: apiUser.email,
                    name: apiUser.name || name.trim() || "댕다방 회원",
                    apiUserId: apiUser.id,
                    returnTo: destination,
                    createdAt,
                    activationToken,
                    activationExpiresAt,
                });
                setPendingVerification({
                    kind: "activation",
                    apiUserId: apiUser.id,
                    name: apiUser.name || name.trim() || "댕다방 회원",
                    email: apiUser.email,
                    destination,
                    pets,
                    verified: false,
                    activationToken,
                    activationExpiresAt,
                });
                return;
            }

            const token = await loginCustomer({ email: email.trim(), password });
            const apiAccessToken = token.access_token;
            setCustomerToken(apiAccessToken);

            if (pets[0]) {
                await savePetProfileSmart(pets[0], apiAccessToken);
            }
            const savedPets = (await loadPetProfilesSmart(apiAccessToken).catch(() => null)) || pets;

            const member: User = {
                apiUserId: apiUser.id,
                apiAccessToken,
                name: apiUser.name || name.trim() || "댕다방 회원",
                email: apiUser.email,
                joinedAt: new Date().toISOString(),
                pets: savedPets,
            };
            const confirmedDestination = petLensPostAuthDestination(redirect, savedPets);
            login(member);
            trackSignupCompleted("email");
            clearPetLensSignupDraft();
            clearSignupActivationResume();
            saveSignupEmailResume({ source: "email", returnTo: confirmedDestination });
            setPendingVerification({
                kind: "bonus",
                member,
                destination: confirmedDestination,
            });
        } catch (err) {
            setCustomerToken();
            setBotToken("");
            setBotResetKey((value) => value + 1);
            setError(customerApiErrorMessage(err));
            if (err instanceof DdbApiError) {
                setErrorKind(err.status === 409 ? "email_taken" : err.apiCode === "signup_email_domain_not_allowed" ? "email_domain" : "");
            }
        } finally {
            setLoading(false);
        }
    };

    const finishBonusSignup = () => {
        if (!pendingVerification || pendingVerification.kind !== "bonus") return;
        const destination = pendingVerification.destination;
        clearSignupEmailResume();
        setPendingVerification(null);
        router.push(destination);
    };

    const finalizeActivatedSignup = async (
        activation: PendingAccountActivation,
        loginPassword: string
    ) => {
        if (activationFinalizeInFlightRef.current) return;
        const passwordBytes = passwordUtf8Bytes(loginPassword);
        if (loginPassword.length < 8 || passwordBytes > 72) {
            setActivationLoginError("가입 때 입력한 비밀번호를 다시 입력해 주세요.");
            return;
        }

        activationFinalizeInFlightRef.current = true;
        setActivationFinalizing(true);
        setActivationLoginError("");
        try {
            const token = await loginCustomer({
                email: activation.email,
                password: loginPassword,
            });
            const apiAccessToken = token.access_token;
            setCustomerToken(apiAccessToken);
            if (activation.pets[0]) {
                await savePetProfileSmart(activation.pets[0], apiAccessToken);
            }
            const savedPets = (
                await loadPetProfilesSmart(apiAccessToken).catch(() => null)
            ) || activation.pets;
            const member: User = {
                apiUserId: activation.apiUserId,
                apiAccessToken,
                name: activation.name,
                email: activation.email,
                joinedAt: new Date().toISOString(),
                pets: savedPets,
            };
            login(member);
            trackSignupCompleted("email");
            clearSignupActivationResume();
            clearSignupEmailResume();
            clearPetLensSignupDraft();
            setPendingVerification(null);
            router.push(activation.destination);
        } catch (reason) {
            setCustomerToken();
            setActivationLoginError(customerApiErrorMessage(reason));
        } finally {
            activationFinalizeInFlightRef.current = false;
            setActivationFinalizing(false);
        }
    };

    const completeEmailVerification = (result: SignupEmailVerificationResult) => {
        if (!pendingVerification) return;
        if (pendingVerification.kind === "activation") {
            const verifiedActivation: PendingAccountActivation = {
                ...pendingVerification,
                email: result.verifiedEmail || pendingVerification.email,
                verified: true,
                activationToken: undefined,
                activationExpiresAt: undefined,
            };
            saveSignupActivationResume({
                phase: "verified_login",
                email: verifiedActivation.email,
                name: verifiedActivation.name,
                apiUserId: verifiedActivation.apiUserId,
                returnTo: verifiedActivation.destination,
                createdAt: Date.now(),
            });
            setPendingVerification(verifiedActivation);
            void finalizeActivatedSignup(verifiedActivation, password);
            return;
        }
        if (result.verifiedEmail) updateMemberEmail(result.verifiedEmail);
        finishBonusSignup();
    };

    // 웹 — 단계별 새 가입 화면(값 · 사진 분석 · 가입은 이 페이지 것 그대로). 가입이 끝나면(보너스 모드) 같은 부품이 완료 화면을 그림.
    // 서버가 "이메일 확인 후 계정 열기"(activation) 방식이면 아래 기존 확인 화면을 그대로 씀.
    if (webScreen && pendingVerification?.kind !== "activation") {
        const hasPetData = Boolean(
            petName.trim() || petPhotoDataUrl || Object.keys(petPhotoViews).length || petBreedId || petBreedCustom.trim() || petWeightKg.trim()
        );
        return (
            <main className="sxw" data-signup-flow>
                <SignupWebFlow
                    apiReady={apiReady}
                    returnTo={redirect || "/mypage"}
                    name={name}
                    setName={setName}
                    email={email}
                    setEmail={setEmail}
                    password={password}
                    setPassword={setPassword}
                    agreeTerms={agreeTerms}
                    setAgreeTerms={setAgreeTerms}
                    agreePrivacy={agreePrivacy}
                    setAgreePrivacy={setAgreePrivacy}
                    agreePetLens={agreePetLensPrivacy}
                    setAgreePetLens={setAgreePetLensPrivacy}
                    botConfigured={botChallengeConfigured}
                    botToken={botToken}
                    setBotToken={setBotToken}
                    botResetKey={botResetKey}
                    pet={{
                        name: petName,
                        setName: setPetName,
                        age: petAge,
                        setAge: setPetAge,
                        size: petSize,
                        setSize: setPetSize,
                        weightKg: petWeightKg,
                        setWeightKg: setPetWeightKg,
                        weightEstimate: petWeightEstimate,
                        sex: petSex,
                        setSex: setPetSex,
                        coatColor: petCoatColor,
                        onCoatColor: (value) => {
                            setPetCoatColor(value);
                            setPetCoatColorSource(value ? "manual" : "");
                        },
                        coatColorFromAi: petCoatColorSource === "ai",
                        coat: petCoat,
                        setCoat: setPetCoat,
                        activity: petActivity,
                        setActivity: setPetActivity,
                        concerns: petConcerns,
                        toggleConcern,
                        photos: petPhotoViews,
                        onPhoto: (viewId, file) => void handlePetPhotoView(viewId, file),
                        photoLoading,
                        photoError,
                        breedId: petBreedId,
                        onBreedId: selectBreed,
                        breedCustom: petBreedCustom,
                        onBreedCustom: (value) => {
                            setPetBreedCustom(value);
                            setPetBreedSource("manual");
                        },
                        breedMessage: petBreedMessage,
                        analysisMessage: petAnalysisMessage,
                        hasData: hasPetData,
                    }}
                    options={{ photoViews: PET_PHOTO_VIEWS, concerns: CONCERN_OPTIONS, customBreed: CUSTOM_BREED_OPTION }}
                    loading={loading}
                    error={error}
                    errorKind={errorKind}
                    clearError={() => {
                        setError("");
                        setErrorKind("");
                    }}
                    submit={(event, options) => void submit(event, options)}
                    done={pendingVerification?.kind === "bonus" ? {
                        member: pendingVerification.member,
                        onFinish: finishBonusSignup,
                        onLeave: clearSignupEmailResume,
                    } : null}
                />
            </main>
        );
    }

    if (pendingVerification) {
        if (pendingVerification.kind === "activation") {
            if (pendingVerification.verified) {
                return (
                    <main className="mx-auto max-w-lg px-4 py-10 sm:py-16" data-signup-web="verify">
                        {/* 웹 전용 머리 — 3D 확인 그림 · 손글씨 꼬리표(hidden, 웹 CSS에서만 보임) */}
                        <NextImage className="hidden su-verify-art" src="/images/ui/cs-check-160.webp" alt="" width={96} height={96} priority />
                        <p className="hidden su-kicker">EMAIL CHECKED</p>
                        <h1 className="su-title text-2xl font-black tracking-tight text-neutral-950">{labelText("이메일 확인 완료")}</h1>
                        <p className="mt-2 text-sm font-bold leading-6 text-neutral-600">
                            {/* 웹은 해요체 안내, 앱은 기존 글 그대로 */}
                            {labelText(webScreen
                                ? "이메일 확인이 끝났어요! 안전하게 시작할 수 있도록 가입할 때 정한 비밀번호로 한 번 로그인해 주세요."
                                : "이메일이 확인되었습니다. 안전하게 계정 이용을 시작하기 위해 가입 때 입력한 비밀번호로 로그인해 주세요.")}
                        </p>
                        {activationFinalizing ? (
                            <p role="status" className="mt-5 rounded-xl bg-indigo-50 px-4 py-3 text-sm font-black text-indigo-800" data-su-progress>
                                <i className="fa-solid fa-circle-notch fa-spin mr-2" />
                                {labelText(webScreen ? "계정과 우리 아이 프로필을 준비하고 있어요." : "계정과 반려견 프로필을 준비하고 있습니다.")}
                            </p>
                        ) : (
                            <form
                                className="surface mt-5 grid gap-4 p-5"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void finalizeActivatedSignup(pendingVerification, password);
                                }}
                            >
                                {activationLoginError && (
                                    <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm font-bold leading-6 text-rose-700">
                                        {activationLoginError}
                                    </p>
                                )}
                                <label>
                                    <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("가입 비밀번호")}</span>
                                    <input
                                        type="password"
                                        value={password}
                                        onChange={(event) => setPassword(event.target.value)}
                                        className="input"
                                        minLength={8}
                                        maxLength={72}
                                        autoComplete="current-password"
                                        required
                                    />
                                </label>
                                <button type="submit" className="btn btn-primary w-full">
                                    {labelText("계정 이용 시작")}
                                </button>
                            </form>
                        )}
                    </main>
                );
            }

            return (
                <main className="mx-auto max-w-lg px-4 py-10 sm:py-16" data-signup-web="verify">
                    {/* 웹 전용 머리 — 3D 편지 그림 · 손글씨 꼬리표(hidden, 웹 CSS에서만 보임) */}
                    <NextImage className="hidden su-verify-art" src="/images/ui/lab-mail-160.webp" alt="" width={96} height={96} priority />
                    <p className="hidden su-kicker">CHECK YOUR EMAIL</p>
                    <h1 className="su-title text-2xl font-black tracking-tight text-neutral-950">{labelText("회원가입 이메일 확인")}</h1>
                    <p className="mt-2 text-sm font-bold leading-6 text-neutral-600">
                        {/* 웹은 해요체 안내, 앱은 기존 글 그대로 */}
                        {labelText(webScreen
                            ? "가입한 이메일로 보낸 인증번호 6자리를 넣으면 계정이 열려요. 확인 전에는 로그인 정보나 프로필을 저장하지 않아요."
                            : "이메일 확인을 마쳐야 계정 이용이 시작됩니다. 확인 전에는 로그인 정보나 회원 프로필을 저장하지 않습니다.")}
                    </p>
                    <div className="mt-5">
                        <SignupEmailVerification
                            accessToken={pendingVerification.activationToken}
                            accountEmail={pendingVerification.email}
                            accountActivationRequired
                            onComplete={completeEmailVerification}
                        />
                    </div>
                </main>
            );
        }

        return (
            <main className="mx-auto max-w-lg px-4 py-10 sm:py-16" data-signup-web="verify">
                <h1 className="su-title text-2xl font-black tracking-tight text-neutral-950">{labelText("회원가입 이메일 인증")}</h1>
                <p className="mt-2 text-sm font-bold leading-6 text-neutral-600">
                    {labelText("계정 가입은 완료되었습니다. 가입 이메일로 자동 발송된 6자리 인증번호를 확인하면 신규 가입 혜택 20C를 받을 수 있어요.")}
                </p>
                <div className="mt-5">
                    <SignupEmailVerification
                        accessToken={pendingVerification.member.apiAccessToken}
                        accountEmail={pendingVerification.member.email}
                        onComplete={completeEmailVerification}
                        onContinueWithoutBonus={() => finishBonusSignup()}
                    />
                </div>
            </main>
        );
    }

    return (
        <main className="mx-auto max-w-2xl px-4 py-10" data-signup-web="form">
            {/* 웹 전용 머리(2026-10-24 크레파스 결, 꾸밈은 app/auth-web.css) — 무지개 고리 댕다방 강아지 · 영문 손글씨 · 아래 제목 · 한 줄 설명 */}
            <span className="hidden su-ring dw-rring" aria-hidden="true">
                <span><NextImage src="/images/ui/logo-poodle-384.webp" alt="" width={120} height={120} priority /></span>
            </span>
            <p className="hidden su-kicker">JOIN 댕다방</p>
            <h1 className="su-title text-3xl font-black tracking-tight text-neutral-950">{labelText("회원가입")}</h1>
            <p className="hidden su-lead">{labelText("우리 아이 정보를 함께 등록하면 꼭 맞는 상품과 돌봄을 추천해 드려요.")}</p>
            <section
                className="mt-4 rounded-2xl border border-indigo-100 bg-gradient-to-r from-cyan-50 via-rose-50 to-amber-50 px-4 py-3"
                aria-labelledby="signup-daenglab-bonus-title"
                data-signup-daenglab-bonus
            >
                <div className="flex flex-wrap items-center gap-2">
                    <DaengLabCoinMark compact />
                    <p id="signup-daenglab-bonus-title" className="text-sm font-black text-neutral-950">
                        {labelText("신규 가입 혜택 · 20C")}
                    </p>
                    <span className="rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-black text-indigo-700 shadow-sm">
                        {labelText("행동·소리 분석 2회")}
                    </span>
                </div>
                <p className="mt-2 text-[11px] font-bold leading-5 text-neutral-600">
                    {labelText("가입 이메일 인증 완료 후 자동 지급됩니다. 반복 가입 등 부정 수령이 확인되면 코인이 회수되거나 이용이 제한될 수 있습니다.")}
                </p>
            </section>
            <section
                className="mt-6 grid gap-4 rounded-lg border border-neutral-200 bg-white p-4"
                data-signup-required-agreements
            >
                <div>
                    <h2 className="text-sm font-black text-neutral-950">{labelText("약관 및 개인정보 동의")}</h2>
                    <p className="mt-1 text-xs font-bold leading-5 text-neutral-500">
                        {labelText("두 가지 필수 동의와 보안 확인 후 가입 방법을 선택해 주세요.")}
                    </p>
                </div>

                <div className="grid gap-3 rounded-md border border-neutral-200 bg-neutral-50 p-3" data-signup-terms-agreement>
                    <label className="flex items-start gap-3 text-sm font-bold leading-6 text-neutral-700">
                        <input
                            type="checkbox"
                            checked={agreeTerms}
                            onChange={(event) => setAgreeTerms(event.target.checked)}
                            className="mt-1 h-4 w-4 accent-indigo-600"
                        />
                        <span>
                            <b className="font-black text-neutral-950">{SIGNUP_TERMS_AGREEMENT.title}</b>{" "}
                            <Link href={SIGNUP_TERMS_AGREEMENT.href} className="font-black text-indigo-700">
                                {labelText("전체보기")}
                            </Link>
                        </span>
                    </label>
                    <details className="pl-7 text-xs font-bold text-neutral-600">
                        <summary className="cursor-pointer">{labelText("주요 내용 보기")}</summary>
                        <ul className="mt-2 grid gap-1 leading-5">
                            {SIGNUP_TERMS_AGREEMENT.summary.map((item) => (
                                <li key={item} className="list-disc">
                                    {item}
                                </li>
                            ))}
                        </ul>
                    </details>
                </div>

                <div className="grid gap-3 rounded-md border border-neutral-200 bg-neutral-50 p-3" data-signup-privacy-consent>
                    <label className="flex items-start gap-3 text-sm font-bold leading-6 text-neutral-700">
                        <input
                            type="checkbox"
                            checked={agreePrivacy}
                            onChange={(event) => setAgreePrivacy(event.target.checked)}
                            className="mt-1 h-4 w-4 accent-indigo-600"
                        />
                        <span>
                            <b className="font-black text-neutral-950">{SIGNUP_REQUIRED_PRIVACY_CONSENT.title}</b>{" "}
                            <Link href={SIGNUP_REQUIRED_PRIVACY_CONSENT.href} className="font-black text-indigo-700">
                                {labelText("처리방침 보기")}
                            </Link>
                        </span>
                    </label>
                    <details className="text-xs font-bold text-neutral-600">
                        <summary className="ml-7 cursor-pointer">{labelText("수집 항목·이용 목적·보유기간 보기")}</summary>
                        <p className="pl-7 text-xs font-bold leading-5 text-neutral-600">
                            {SIGNUP_REQUIRED_PRIVACY_CONSENT.intro}
                        </p>
                        <div className="ml-7 overflow-hidden rounded-md border border-neutral-200 bg-white text-xs font-bold text-neutral-600">
                            <div className="grid grid-cols-[1fr_1.2fr_1.3fr] bg-neutral-100 text-[11px] font-black text-neutral-500">
                                <span className="border-r border-neutral-200 px-2 py-2">{labelText("수집 항목")}</span>
                                <span className="border-r border-neutral-200 px-2 py-2">{labelText("이용 목적")}</span>
                                <span className="px-2 py-2">{labelText("보유 및 이용기간")}</span>
                            </div>
                            {SIGNUP_REQUIRED_PRIVACY_CONSENT.rows.map((row) => (
                                <div key={row.item} className="grid grid-cols-[1fr_1.2fr_1.3fr] border-t border-neutral-100">
                                    <span className="border-r border-neutral-100 px-2 py-2">{row.item}</span>
                                    <span className="border-r border-neutral-100 px-2 py-2">{row.purpose}</span>
                                    <span className="px-2 py-2">{row.retention}</span>
                                </div>
                            ))}
                        </div>
                        <p className="pl-7 text-[11px] font-bold leading-5 text-neutral-500">
                            {SIGNUP_REQUIRED_PRIVACY_CONSENT.refusalNotice}
                        </p>
                    </details>
                </div>

                <SignupBotChallenge onTokenChange={setBotToken} resetKey={botResetKey} />
            </section>
            <div data-pet-guide-target="signup-provider">
                <SocialAuthButtons
                    mode="signup"
                    returnTo={redirect || "/mypage"}
                    signupSecurity={{
                        botToken,
                        requiredConsentsAccepted,
                        termsVersion: SIGNUP_TERMS_VERSION,
                        privacyVersion: SIGNUP_PRIVACY_VERSION,
                    }}
                />
            </div>
            <form onSubmit={submit} className="surface mt-6 grid gap-4 p-5">
                {apiReady === false && (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-sm font-bold leading-6 text-amber-800">
                        {labelText("지금은 회원가입 준비 중입니다. 잠시 후 다시 이용해 주세요.")}
                    </p>
                )}
                {error && (
                    <p className="rounded-md bg-rose-50 px-3 py-2 text-sm font-bold leading-6 text-rose-700">
                        {error}
                    </p>
                )}
                <div className="grid gap-4 md:grid-cols-2" data-pet-guide-target="signup-account">
                    <label>
                        <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("이름")}</span>
                        <input value={name} onChange={(event) => setName(event.target.value)} className="input" required autoComplete="name" />
                    </label>
                    <label>
                        <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("이메일")}</span>
                        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="input" required autoComplete="email" />
                    </label>
                </div>
                <label>
                    <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("비밀번호")}</span>
                    <input
                        type="password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        className="input"
                        minLength={8}
                        maxLength={72}
                        autoComplete="new-password"
                        placeholder={labelText("8자 이상·최대 72바이트")}
                    />
                </label>
                <div className="su-pet grid gap-4 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
                    <div className="grid gap-4 md:grid-cols-[260px_1fr]">
                        <div className="block" data-pet-guide-target="signup-pet-photo" data-petlens-multiview-upload>
                            <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("사진")}</span>
                            <div className="grid grid-cols-2 gap-2">
                                {PET_PHOTO_VIEWS.map((view) => {
                                    const photo = petPhotoViews[view.id];
                                    return (
                                        <label key={view.id} className="block" data-petlens-photo-view={view.id}>
                                            <span className="mb-1 block text-[11px] font-black text-neutral-500">{view.label}</span>
                                            <span className="grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-md border border-dashed border-neutral-300 bg-white text-neutral-400 hover:border-indigo-300">
                                                {photo ? (
                                                    <img src={photo.dataUrl} alt={`${view.label} 반려견 사진`} className="h-full w-full object-cover" />
                                                ) : (
                                                    <i className="fa-solid fa-camera text-xl" />
                                                )}
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    capture="environment"
                                                    className="hidden"
                                                    data-petlens-mobile-camera-capture
                                                    disabled={photoLoading || loading}
                                                    onChange={(event) => {
                                                        void handlePetPhotoView(view.id, event.target.files?.[0]);
                                                        event.currentTarget.value = "";
                                                    }}
                                                />
                                            </span>
                                            <span className="mt-1 block text-[10px] font-bold leading-4 text-neutral-500">
                                                {photo ? "다시 선택" : view.helper}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                            <span className="mt-2 block text-[11px] font-bold leading-5 text-neutral-500">
                                {labelText("모바일에서는 카메라가 바로 열립니다. 정면은 대표 사진으로 쓰고, 좌·우·뒷면까지 찍으면 네 방향 사진을 함께 비교해 견종·체형·털색 후보를 더 꼼꼼히 확인합니다.")}
                            </span>
                            {photoLoading && <span className="mt-2 block text-xs font-black text-indigo-700">{labelText("사진 분석 중")}</span>}
                            {photoError && <span className="mt-2 block text-xs font-black text-rose-600">{photoError}</span>}
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("반려견 이름")}</span>
                                <input value={petName} onChange={(event) => setPetName(event.target.value)} className="input" />
                            </label>
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("나이")}</span>
                                <input value={petAge} onChange={(event) => setPetAge(event.target.value)} className="input" />
                                <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">{labelText("사진으로 나이를 확정하지 않습니다. 직접 입력해 주세요.")}</span>
                            </label>
                            <label className="md:col-span-2" data-pet-guide-target="signup-breed">
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("견종 캐릭터")}</span>
                                <select
                                    value={petBreedId}
                                    onChange={(event) => selectBreed(event.target.value)}
                                    className="input"
                                >
                                    <option value="">{labelText("사진 분석 결과 확인 또는 직접 선택")}</option>
                                    <option value={CUSTOM_BREED_OPTION}>{labelText("목록 외 견종 · 믹스견 직접 입력")}</option>
                                    {PET_BREEDS.map((breed) => (
                                        <option key={breed.id} value={breed.id}>
                                            {breed.ko} · {breed.en}
                                        </option>
                                    ))}
                                </select>
                                <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">
                                    {petBreedMessage || "사진 분석 결과는 후보입니다. 120종 캐릭터 또는 목록 외 견종으로 확인해 주세요."}
                                </span>
                            </label>
                            {petBreedId === CUSTOM_BREED_OPTION && (
                                <label className="md:col-span-2">
                                    <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("실제 견종 또는 믹스견")}</span>
                                    <input
                                        value={petBreedCustom}
                                        onChange={(event) => {
                                            setPetBreedCustom(event.target.value);
                                            setPetBreedSource("manual");
                                        }}
                                        className="input"
                                        maxLength={100}
                                        placeholder={labelText("예: 시바견, 골든두들, 믹스견")}
                                        required
                                        data-petlens-custom-breed
                                    />
                                    <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">
                                        {labelText("캐릭터 120종에 없어도 회원 프로필에는 실제 견종명을 그대로 저장하며, 나중에 마이페이지에서 수정할 수 있습니다.")}
                                    </span>
                                </label>
                            )}
                            {petAnalysisMessage && (
                                <p
                                    className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold leading-5 text-indigo-800 md:col-span-2"
                                    data-petlens-signup-draft-restored
                                    aria-live="polite"
                                >
                                    {petAnalysisMessage}
                                </p>
                            )}
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("크기")}</span>
                                <select value={petSize} onChange={(event) => setPetSize(event.target.value as PetProfile["size"])} className="input">
                                    <option value="small">{labelText("소형")}</option>
                                    <option value="medium">{labelText("중형")}</option>
                                    <option value="large">{labelText("대형")}</option>
                                </select>
                                <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">{labelText("사진 후보가 반영될 수 있으니 실제 크기로 확인해 주세요.")}</span>
                            </label>
                            <label data-pet-guide-target="signup-weight">
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("현재 체중 (kg)")}</span>
                                <input
                                    type="number"
                                    min="0.1"
                                    max="120"
                                    step="0.1"
                                    inputMode="decimal"
                                    value={petWeightKg}
                                    onChange={(event) => setPetWeightKg(event.target.value)}
                                    className="input"
                                    placeholder={labelText("직접 확인한 체중")}
                                />
                                {petWeightEstimate ? (
                                    <span className="mt-1 block text-[11px] font-black leading-5 text-amber-700">
                                        {labelText("예상")} {petWeightEstimate.minKg}~{petWeightEstimate.maxKg}{labelText("kg · 확인 필요")}
                                    </span>
                                ) : (
                                    <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">{labelText("사진으로 실제 체중을 측정하지 않습니다.")}</span>
                                )}
                            </label>
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("모질 길이")}</span>
                                <select value={petCoat} onChange={(event) => setPetCoat(event.target.value as PetProfile["coat"])} className="input">
                                    <option value="short">{labelText("단모")}</option>
                                    <option value="medium">{labelText("중모")}</option>
                                    <option value="long">{labelText("장모")}</option>
                                </select>
                            </label>
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("털 색상")}</span>
                                <input
                                    value={petCoatColor}
                                    onChange={(event) => {
                                        setPetCoatColor(event.target.value);
                                        setPetCoatColorSource(event.target.value ? "manual" : "");
                                    }}
                                    className="input"
                                    maxLength={80}
                                    placeholder={labelText("예: 크림, 검정·갈색")}
                                />
                                {petCoatColorSource === "ai" && (
                                    <span className="mt-1 block text-[11px] font-black leading-5 text-amber-700">{labelText("사진 분석 후보 · 확인 필요")}</span>
                                )}
                            </label>
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("성별")}</span>
                                <select value={petSex} onChange={(event) => setPetSex(event.target.value as NonNullable<PetProfile["sex"]>)} className="input">
                                    <option value="unknown">{labelText("선택 안 함")}</option>
                                    <option value="female">{labelText("암컷")}</option>
                                    <option value="male">{labelText("수컷")}</option>
                                </select>
                                <span className="mt-1 block text-[11px] font-bold leading-5 text-neutral-500">{labelText("사진으로 성별을 추정하지 않습니다.")}</span>
                            </label>
                            <label>
                                <span className="mb-1 block text-xs font-black text-neutral-500">{labelText("활동량")}</span>
                                <select value={petActivity} onChange={(event) => setPetActivity(event.target.value as PetProfile["activity"])} className="input">
                                    <option value="low">{labelText("차분한 편")}</option>
                                    <option value="normal">{labelText("보통 활동량")}</option>
                                    <option value="high">{labelText("활동량 많음")}</option>
                                </select>
                            </label>
                        </div>
                    </div>
                    <div>
                        <span className="mb-2 block text-xs font-black text-neutral-500">{labelText("관심 케어")}</span>
                        <div className="flex flex-wrap gap-2">
                            {CONCERN_OPTIONS.map((concern) => {
                                const checked = petConcerns.includes(concern);
                                return (
                                    <label
                                        key={concern}
                                        className={[
                                            "inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-xs font-black",
                                            checked
                                                ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                                                : "border-neutral-200 bg-white text-neutral-700",
                                        ].join(" ")}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleConcern(concern)}
                                            className="h-3.5 w-3.5 accent-indigo-600"
                                        />
                                        {concern}
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                </div>
                <div className="grid gap-3 rounded-md border border-indigo-100 bg-indigo-50/50 p-3" data-signup-petlens-optional-consent>
                    <label className="flex items-start gap-3 text-sm font-bold leading-6 text-neutral-700">
                        <input
                            type="checkbox"
                            checked={agreePetLensPrivacy}
                            onChange={(event) => setAgreePetLensPrivacy(event.target.checked)}
                            className="mt-1 h-4 w-4 accent-indigo-600"
                        />
                        <span>
                            <b className="font-black text-neutral-950">{SIGNUP_PETLENS_PRIVACY_CONSENT.title}</b>
                        </span>
                    </label>
                    <p className="pl-7 text-xs font-bold leading-5 text-neutral-600">
                        {SIGNUP_PETLENS_PRIVACY_CONSENT.intro}
                    </p>
                    <div className="ml-7 overflow-hidden rounded-md border border-indigo-100 bg-white text-xs font-bold text-neutral-600">
                        {SIGNUP_PETLENS_PRIVACY_CONSENT.rows.map((row) => (
                            <div key={row.item} className="grid gap-1 p-3">
                                <p>
                                    <b className="text-neutral-950">{labelText("수집 항목:")}</b> {row.item}
                                </p>
                                <p>
                                    <b className="text-neutral-950">{labelText("이용 목적:")}</b> {row.purpose}
                                </p>
                                <p>
                                    <b className="text-neutral-950">{labelText("보유기간:")}</b> {row.retention}
                                </p>
                            </div>
                        ))}
                    </div>
                    <p className="pl-7 text-[11px] font-bold leading-5 text-neutral-500">
                        {SIGNUP_PETLENS_PRIVACY_CONSENT.refusalNotice}
                    </p>
                </div>
                <button
                    type="submit"
                    data-pet-guide-target="signup-submit"
                    className="su-submit btn btn-primary w-full"
                    disabled={photoLoading || loading || apiReady !== true || !signupSecurityReady}
                >
                    <i className="fa-solid fa-user-plus text-xs" />
                    {labelText(loading ? "가입 처리 중" : "가입하고 이메일 인증")}
                </button>
            </form>
            <p className="su-login mt-5 text-center text-sm font-bold text-neutral-600">
                {labelText("이미 계정이 있다면")}{" "}
                <Link href="/auth/login" className="font-black text-indigo-700">
                    {labelText("로그인")}
                </Link>
            </p>
        </main>
    );
}
