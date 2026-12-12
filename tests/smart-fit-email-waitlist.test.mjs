import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = (file) => readFile(new URL("../lib/" + file, import.meta.url), "utf8");

test("only the capacity response can ask for a second, explicitly authorized request", async () => {
    const api = await source("pet-tryon.ts");
    const block = api.slice(api.indexOf("export async function startPetTryOn("), api.indexOf("export async function getLatestPetTryOnMaster("));
    assert.match(block, /joinEmailWaitlist \? \{ join_email_waitlist: true \} : \{\}/);
    assert.match(block, /submit\(false\)[\s\S]*response.status === 429[\s\S]*smart_fit_email_waitlist_available[\s\S]*!await confirmEmailWaitlist\(\) \|\| signal\?\.aborted[\s\S]*submit\(true\)/);
    assert.equal(block.match(/submit\(true\)/g)?.length, 1);
});

test("request mail for an admitted job only, using the normal account-bound flow", async () => {
    const ui = await source("pet-tryon-background.tsx");
    assert.match(ui, /완성되면 이메일로 보내드릴까요/);
    assert.match(ui, /대기 신청하고 이메일 인증하기/);
    assert.match(ui, /다음에 할게요/);
    assert.match(ui, /emailRequested = accepted && !signal.aborted && accountKeyRef.current === accountKey/);
    assert.match(ui, /first.error.code === "aborted"[\s\S]*removeTask\(key\)/);
    assert.match(ui, /replaceTask\(started\);\s*if \(emailRequested && firstResult.status !== "failed"\) \{\s*void scheduleAfterAdmission.current\?\.\(started\)/);
    assert.match(ui, /scheduleAfterAdmission.current = scheduleResultEmail/);
});
