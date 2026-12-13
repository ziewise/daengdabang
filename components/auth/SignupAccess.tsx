"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useStorefrontAccess } from "@/hooks/useStorefrontAccess";
import { useI18n } from "@/lib/i18n";

export default function SignupAccess({ children, loginHref }: { children: ReactNode; loginHref: string }) {
    const { signup: access } = useStorefrontAccess();
    const { menuLabel: labelText } = useI18n();
    if (access === "public") return children;
    return (
        <main className="mx-auto max-w-lg px-5 py-16 text-center" data-signup-access>
            <h1 className="text-2xl font-black">{labelText("회원가입")}</h1>
            <p role="status" className="my-5">{labelText(access === "loading" ? "가입 가능 여부를 확인하고 있어요."
                : access === "members" ? "신규 회원가입은 정식 오픈 후 이용할 수 있어요."
                : "가입 가능 여부를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.")}</p>
            <Link className="btn btn-primary" href={loginHref}>{labelText("기존 회원 로그인")}</Link>
            {access === "error" && <button type="button" className="btn ml-2" onClick={() => window.location.reload()}>{labelText("다시 시도")}</button>}
        </main>
    );
}
