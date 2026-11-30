import test from "node:test";
import assert from "node:assert/strict";
import { createProductVideoViewport } from "../lib/product-video-viewport.ts";

function setup(t, touch = true, native = false) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const media = Object.assign(new EventTarget(), { matches: touch });
    const win = Object.assign(new EventTarget(), { innerWidth: 390, innerHeight: 844, matchMedia: () => media });
    const doc = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset: { ddbNativeApp: String(native) } }, querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 80 }) }) });
    let observed;
    const oldObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
        constructor(callback) { observed = callback; }
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    t.after(() => { globalThis.IntersectionObserver = oldObserver; });
    const controller = createProductVideoViewport(win, doc);
    const card = (top) => {
        const rect = { top, bottom: top + 180, left: 10, right: 190, width: 180, height: 180 };
        const events = [];
        const element = { getBoundingClientRect: () => rect };
        const control = controller.register(element, action => events.push(action));
        t.after(() => control.unregister());
        return { rect, events, control };
    };
    const video = (top = 100, src = "/preview.mp4") => {
        const rect = { top, bottom: top + 180, left: 10, right: 190, width: 180, height: 180 };
        const element = Object.assign(new EventTarget(), { preload: "none", readyState: 0, paused: true, loads: 0,
            getAttribute: () => src, load() { this.loads++; },
            getBoundingClientRect: () => rect,
        });
        const events = [];
        const control = controller.register(element, action => events.push(action));
        t.after(() => control.unregister());
        return { element, rect, events, control, intersection: ratio => ({
            target: element, isIntersecting: ratio > 0, intersectionRatio: ratio,
        }) };
    };
    return { win, doc, media, card, video, observe: (changes = []) => observed(changes), settle: () => t.mock.timers.tick(160), scroll: () => doc.dispatchEvent(new Event("scroll")) };
}

test("all visible mobile cards autoplay without a tap; offscreen cards stay stopped", t => {
    const s = setup(t);
    const a = s.card(100), b = s.card(350), outside = s.card(900), underHeader = s.card(-90);
    s.settle();
    assert.deepEqual(a.events, ["play"]);
    assert.deepEqual(b.events, ["play"]);
    assert.deepEqual(outside.events, []);
    assert.deepEqual(underHeader.events, []);
});

test("scrolling pauses, resets cards leaving view, then starts newly visible cards after settling", t => {
    const s = setup(t);
    const a = s.card(100), b = s.card(900);
    s.settle(); s.scroll();
    assert.deepEqual(a.events, ["play", "pause"]);
    a.rect.top = -300; a.rect.bottom = -120;
    b.rect.top = 300; b.rect.bottom = 480;
    s.observe();
    assert.deepEqual(a.events, ["play", "pause", "reset"]);
    assert.deepEqual(b.events, []);
    t.mock.timers.tick(159);
    assert.deepEqual(b.events, []);
    t.mock.timers.tick(1);
    assert.deepEqual(b.events, ["play"]);
});

test("a held touch delays playback until release, without requiring a product tap", t => {
    const s = setup(t), a = s.card(100);
    s.settle();
    s.doc.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: "touch" }));
    s.scroll(); s.settle();
    assert.deepEqual(a.events, ["play", "pause"]);
    s.doc.dispatchEvent(new Event("pointerup")); s.settle();
    assert.deepEqual(a.events, ["play", "pause", "play"]);
});

test("color preview remains visible until the next scroll and then automatically resumes", t => {
    const s = setup(t), a = s.card(100);
    s.settle(); a.control.preview(); s.observe(); s.settle();
    assert.deepEqual(a.events, ["play", "reset"]);
    s.scroll(); s.settle();
    assert.deepEqual(a.events, ["play", "reset", "play"]);
});

test("hidden pages stop playback and restore visible cards when returning", t => {
    const s = setup(t), a = s.card(100);
    s.settle();
    s.doc.hidden = true; s.doc.dispatchEvent(new Event("visibilitychange"));
    s.doc.hidden = false; s.doc.dispatchEvent(new Event("visibilitychange"));
    assert.deepEqual(a.events, ["play", "reset", "play"]);
});

test("desktop cards never autoplay; changing input mode stops mobile playback", t => {
    const s = setup(t, false), a = s.card(100);
    s.settle(); s.scroll(); s.settle(); s.observe();
    assert.deepEqual(a.events, []);
    s.media.matches = true; s.media.dispatchEvent(new Event("change"));
    s.media.matches = false; s.media.dispatchEvent(new Event("change"));
    assert.deepEqual(a.events, ["play", "reset"]);
});

test("unmount cancels pending playback and supports a fresh list after navigation", t => {
    const s = setup(t), a = s.card(100);
    a.control.unregister(); s.settle();
    assert.deepEqual(a.events, []);
    const b = s.card(100); s.settle();
    assert.deepEqual(b.events, ["play"]);
});

test("Android touch screens still autoplay when a browser reports hover or fine pointer", t => {
    const s = setup(t, false);
    s.win.navigator = { maxTouchPoints: 5 };
    const a = s.card(100); s.settle();
    assert.deepEqual(a.events, ["play"]);
});

test("touch release retries an interrupted initial play without overriding color previews", t => {
    const s = setup(t), a = s.card(100), b = s.card(350);
    s.settle(); b.control.preview();
    s.doc.dispatchEvent(new Event("pointerup"));
    assert.deepEqual(a.events, ["play", "play"]);
    assert.deepEqual(b.events, ["play", "reset"]);
});

test("restoring a mobile browser page retries a decoder paused by the back-forward cache", t => {
    const s = setup(t), a = s.card(100);
    s.settle(); s.win.dispatchEvent(new Event("pageshow"));
    assert.deepEqual(a.events, ["play", "play"]);
});

test("native grids play only one visible preview, including after touch and page restoration", t => {
    const s = setup(t, true, true), a = s.card(100), b = s.card(350), c = s.card(550);
    s.settle(); s.doc.dispatchEvent(new Event("pointerup")); s.win.dispatchEvent(new Event("pageshow"));
    assert.deepEqual(a.events, ["play", "play", "play"]);
    assert.deepEqual(b.events, []); assert.deepEqual(c.events, []);
    a.rect.top = -300; a.rect.bottom = -120; s.observe();
    assert.equal(a.events.at(-1), "reset"); assert.deepEqual(b.events, ["play"]);
    assert.deepEqual(c.events, []);
});

test("native scrolling pauses previews without measuring each product on every event", t => {
    const s = setup(t, true, true), a = s.card(100);
    s.settle();
    let reads = 0;
    const offscreen = { getBoundingClientRect: () => { reads++; return { top:900,bottom:1080,left:0,right:180,width:180,height:180 }; } };
    const entry = createProductVideoViewport(s.win, s.doc).register(offscreen, () => {});
    s.settle(); reads = 0;
    for (let i=0;i<30;i++) s.scroll();
    assert.equal(reads, 0);
    assert.deepEqual(a.events, ["play", "pause"]);
    entry.unregister();
});

test("native previews covered by the tabbar remain stopped", t => {
    const s = setup(t, true, true);
    s.doc.querySelector = selector => ({ getBoundingClientRect: () => selector === '.app-tabbar' ? {top:700} : {bottom:80} });
    const covered = s.card(680); s.settle();
    assert.deepEqual(covered.events, []);
});

test("desktop drains every visible column before preparing approaching rows, without autoplay", t => {
    const s = setup(t, false);
    const cards = [...Array.from({ length: 6 }, () => s.video()), s.video(1050), s.video(2600)];
    s.observe(cards.map(c => c.intersection(1)));
    t.mock.timers.tick(80);
    assert.deepEqual(cards.map(c => c.element.preload), ["metadata","metadata","none","none","none","none","none","none"]);
    for (const pair of [cards.slice(0, 2), cards.slice(2, 4), cards.slice(4, 6)]) {
        for (const card of pair) card.element.dispatchEvent(new Event("loadeddata"));
        t.mock.timers.tick(80);
    }
    assert.equal(cards[5].element.preload, "metadata");
    assert.equal(cards[6].element.preload, "metadata");
    assert.equal(cards[7].element.preload, "none");
    assert.ok(cards.every(c => !c.events.length));
});

test("compact videos reach the far column of the next row while large originals stay bounded", t => {
    const s = setup(t, false);
    const originals = Array.from({ length: 4 }, () => s.video());
    const compact = Array.from({ length: 10 }, () => s.video(950, "/media/desktop-hover-v1/test.mp4"));
    const outside = s.video(2500, "/media/desktop-hover-v1/far.mp4");
    s.observe([...originals, ...compact, outside].map(c => c.intersection(1)));
    t.mock.timers.tick(80);
    assert.equal(originals.filter(c => c.element.preload === "metadata").length, 2);
    assert.equal(compact.filter(c => c.element.preload === "metadata").length, 8);
    for (const card of compact.slice(0, 2)) card.element.dispatchEvent(new Event("loadeddata"));
    t.mock.timers.tick(80);
    assert.ok(compact.every(c => c.element.preload === "metadata"));
    assert.equal(outside.element.preload, "none");
    assert.ok([...originals, ...compact].every(c => !c.events.length));
});

test("wheel activity cannot starve the queue and reversing direction releases obsolete reads", t => {
    const s = setup(t, false), below = s.video(1750), above = s.video(-800), hovered = s.video(1800);
    s.win.scrollY = 450; s.scroll();
    const changes = [below, above, hovered].map(c => c.intersection(1));
    for (let i=0; i<5; i++) { s.observe(changes); t.mock.timers.tick(4); }
    assert.equal(below.element.preload, "metadata");
    assert.equal(above.element.preload, "none");
    hovered.element.preload = "auto";
    s.win.scrollY = 150; s.scroll(); t.mock.timers.tick(20);
    assert.equal(below.element.loads, 1);
    assert.equal(hovered.element.loads, 0);
    assert.equal(above.element.preload, "metadata");
});

test("warmup skips fleeting and unmounted tiles, touch devices, background tabs and metered networks", t => {
    const s = setup(t, false);
    const gone = s.video(), brief = s.video(), candidate = s.video();
    s.observe([gone.intersection(1), brief.intersection(1)]);
    gone.control.unregister();
    s.observe([brief.intersection(0), gone.intersection(1)]);
    s.settle();
    assert.equal(gone.element.preload, "none");
    assert.equal(brief.element.preload, "none");
    s.doc.hidden = true;
    s.observe([candidate.intersection(1)]);
    s.settle();
    assert.equal(candidate.element.preload, "none");
    s.doc.hidden = false;
    s.win.navigator = { connection: { saveData: true } };
    s.doc.dispatchEvent(new Event("visibilitychange"));
    s.settle();
    assert.equal(candidate.element.preload, "none");
    s.win.navigator.connection = { effectiveType: "3g" };
    s.observe([candidate.intersection(1)]); s.settle();
    assert.equal(candidate.element.preload, "none");
    s.win.navigator.connection = {};
    s.media.matches = true;
    s.observe([candidate.intersection(1)]); s.settle();
    assert.equal(candidate.element.preload, "none");
    s.media.matches = false;
    s.doc.documentElement.dataset.ddbNativeApp = "true";
    s.observe([candidate.intersection(1)]); s.settle();
    assert.equal(candidate.element.preload, "none");
});
