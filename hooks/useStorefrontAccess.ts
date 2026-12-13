"use client";

import { useEffect, useState } from "react";
import { ddbApiBase } from "@/lib/ddb-api-base";

type Access = "loading" | "members" | "public" | "error";
type AccessState = { signup: Access; guest: Access };

export function useStorefrontAccess() {
    const [access, setAccess] = useState<AccessState>({ signup: "loading", guest: "loading" });
    useEffect(() => {
        let active: AbortController | undefined;
        async function load() {
            if (document.visibilityState === "hidden" || active) return;
            const controller = new AbortController();
            active = controller;
            const timeout = window.setTimeout(() => controller.abort(), 10000);
            try {
                const base = ddbApiBase();
                if (!base) throw new Error("Missing API base");
                const response = await fetch(`${base.replace(/\/$/, "")}/api/v1/auth/storefront-access?v=2`, {
                    cache: "no-store", signal: controller.signal,
                });
                if (!response.ok) throw new Error("Access policy unavailable");
                const policy = await response.json();
                if (typeof policy?.signupOpen !== "boolean" || typeof policy.guestCheckoutOpen !== "boolean") {
                    throw new Error("Invalid access policy");
                }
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
