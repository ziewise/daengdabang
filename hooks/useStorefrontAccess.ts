"use client";

import { useEffect, useState } from "react";
import { ddbApiBase } from "@/lib/ddb-api-base";

type Access = "loading" | "members" | "public" | "error";
type AccessState = { signup: Access; guest: Access };

// Only a fresh, validated read may determine storefront permissions. If the
// first network stream stalls, issue at most one independent GET. No cached
// permissive state, mutations or retry of a negative policy decision.
type AccessPolicy = { signupOpen: boolean; guestCheckoutOpen: boolean };

class AccessRejected extends Error {}

async function readAccessPolicy(url: string, signal: AbortSignal): Promise<AccessPolicy> {
    const response = await fetch(url, { cache: "no-store", signal, redirect: "error" });
    if (response.status < 500 && !response.ok) throw new AccessRejected();
    if (!response.ok) throw new Error("Access policy unavailable");
    const policy = await response.json();
    if (typeof policy?.signupOpen !== "boolean" || typeof policy.guestCheckoutOpen !== "boolean") {
        throw new AccessRejected();
    }
    return policy;
}

function freshAccessPolicy(url: string, signal: AbortSignal): Promise<AccessPolicy> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let startedBackup = false;
        let failed = 0;
        const requests = new AbortController();
        const cancel = () => finish(null);
        const finish = (policy: AccessPolicy | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            requests.abort();
            if (policy) resolve(policy);
            else reject(new Error("Access policy unavailable"));
        };
        const start = (target: string) => {
            void readAccessPolicy(target, requests.signal).then(finish, (error) => {
                if (settled) return;
                if (error instanceof AccessRejected || error instanceof SyntaxError || ++failed >= 2) finish(null);
                else backup();
            });
        };
        const backup = () => {
            if (settled || startedBackup) return;
            startedBackup = true;
            start(url + "&check=2");
        };
        const timer = window.setTimeout(backup, 950);
        if (signal.aborted) { cancel(); return; }
        signal.addEventListener("abort", cancel, { once: true });
        start(url);
    });
}

export function useStorefrontAccess() {
    const [access, setAccess] = useState<AccessState>({ signup: "loading", guest: "loading" });
    useEffect(() => {
        let active: AbortController | undefined;
        async function load() {
            if (document.visibilityState === "hidden" || active) return;
            const controller = new AbortController();
            active = controller;
            const timeout = window.setTimeout(() => controller.abort(), 5500);
            try {
                const base = ddbApiBase();
                if (!base) throw new Error("Missing API base");
                const policy = await freshAccessPolicy(
                    `${base.replace(/\/$/, "")}/api/v1/auth/storefront-access?v=2`, controller.signal,
                );
                if (active === controller) setAccess({
                    signup: policy.signupOpen ? "public" : "members",
                    guest: policy.guestCheckoutOpen ? "public" : "members",
                });
            } catch {
                if (active === controller) setAccess({ signup: "error", guest: "error" });
            } finally {
                window.clearTimeout(timeout);
                if (active === controller) active = undefined;
            }
        }
        void load();
        const timer = window.setInterval(load, 60000);
        document.addEventListener("visibilitychange", load);
        window.addEventListener("pageshow", load);
        return () => {
            const pending = active;
            active = undefined;
            pending?.abort();
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", load);
            window.removeEventListener("pageshow", load);
        };
    }, []);
    return access;
}
