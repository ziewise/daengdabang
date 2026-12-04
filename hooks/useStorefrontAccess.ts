"use client";

import { useEffect, useState } from "react";
import { ddbApiBase } from "@/lib/ddb-api-base";

export function useStorefrontAccess() {
    const [access, setAccess] = useState<"loading" | "members" | "public" | "error">("loading");
    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            const base = ddbApiBase();
            if (!base) throw new Error("Missing API base");
            const response = await fetch(`${base.replace(/\/$/, "")}/api/v1/auth/storefront-access`, {
                cache: "no-store", signal: controller.signal,
            });
            if (!response.ok) throw new Error("Access policy unavailable");
            const policy = await response.json();
            if (typeof policy?.membersOnly !== "boolean") throw new Error("Invalid access policy");
            if (!controller.signal.aborted) setAccess(policy.membersOnly ? "members" : "public");
        }
        void load().catch(() => { if (!controller.signal.aborted) setAccess("error"); });
        return () => controller.abort();
    }, []);
    return access;
}
