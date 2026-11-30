import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
    return readFile(new URL(path, root), "utf8");
}

test("versioned Try-On manifest pins the private local-only hybrid runtime", async () => {
    const [manifestText, model] = await Promise.all([
        source("public/ai/tryon/model-manifest.json"),
        readFile(new URL("public/ai/tryon/ddb-lite-tryon-compositor-v2.onnx", root)),
    ]);
    const manifest = JSON.parse(manifestText);

    assert.equal(manifest.schemaVersion, "ddb.tryon-model-manifest/v2");
    assert.equal(manifest.pipelineVersion, "ddb-hybrid-tryon-v2-20260830");
    assert.equal(manifest.privacyDefault, "local_only");
    assert.equal(manifest.fallbackPolicy, "explicit_user_action_only");
    assert.equal(manifest.customerPreview.enabled, false);
    assert.equal(manifest.customerPreview.status, "blocked_quality_review");
    assert.equal(manifest.customerPreview.reason, "dog_geometry_validation_failed");
    assert.equal(manifest.customerPreview.qualityReview.decision, "rejected");
    assert.equal(manifest.customerPreview.qualityReview.modelSha256, manifest.model.sha256);
    assert.equal(manifest.customerPreview.qualityReview.pipelineVersion, manifest.pipelineVersion);
    assert.ok(manifest.customerPreview.qualityReview.goldenSet.minimumRequired >= 12);
    assert.ok(manifest.customerPreview.qualityReview.failedCriteria.includes("anatomical_fit"));
    assert.equal(manifest.webRuntime.package, "onnxruntime-web");
    assert.equal(manifest.webRuntime.version, "1.29.0");
    assert.equal(manifest.webRuntime.baseUrl, "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.29.0/dist/");
    assert.equal(manifest.webRuntime.dataPolicy, "runtime_files_only_no_customer_data");
    assert.equal(manifest.model.bytes, model.byteLength);
    assert.equal(manifest.model.sha256, createHash("sha256").update(model).digest("hex"));
    assert.deepEqual(manifest.model.executionProviders, ["webgpu", "wasm", "coreml", "nnapi"]);
    assert.ok(manifest.model.estimatedPeakMemoryMb > 0);
    assert.ok(manifest.model.maximumInferenceMs > 0);
});

test("PC browser runtime verifies the model before WebGPU or WASM inference", async () => {
    const [runtime, base, modal, client] = await Promise.all([
        source("lib/on-device-tryon.ts"),
        source("lib/on-device-ai.ts"),
        source("components/products/detail/PetTryOnPreview.tsx"),
        source("lib/pet-tryon.ts"),
    ]);

    assert.match(base, /ON_DEVICE_PIPELINE_VERSION = "ddb-hybrid-tryon-v2-20260830"/);
    assert.match(runtime, /crypto\.subtle\.digest\("SHA-256", bytes\)/);
    assert.match(runtime, /bytes\.byteLength !== manifest\.model\.bytes/);
    assert.match(runtime, /import\("onnxruntime-web\/webgpu"\)/);
    assert.match(runtime, /provider === "webgpu" \? \["webgpu", "wasm"\] : \["wasm"\]/);
    assert.doesNotMatch(runtime, /import\("onnxruntime-web\/wasm"\)/);
    assert.match(runtime, /cdn\.jsdelivr\.net\/npm\/onnxruntime-web@1\.29\.0\/dist/);
    assert.match(runtime, /runtime_files_only_no_customer_data/);
    assert.match(runtime, /estimatedPeakMemoryMb/);
    assert.match(runtime, /maximumInferenceMs/);
    assert.match(runtime, /MAX_DATA_URL_CHARACTERS = 14_000_000/);
    assert.match(runtime, /document\.visibilityState !== "visible"/);
    assert.match(runtime, /device\.connection\?\.saveData/);
    assert.match(runtime, /batteryState === "low"/);
    assert.match(runtime, /thermal_pressure/);
    assert.match(runtime, /reason: "quality_gate_failed"/);
    assert.match(runtime, /review\.goldenSet\.passed === review\.goldenSet\.total/);
    assert.match(runtime, /review\.modelSha256 === manifest\.model\.sha256/);

    assert.match(modal, /runOnDeviceTryOn\(tryOnProduct, petReferenceImage\)/);
    assert.doesNotMatch(modal, /useEffect\(\(\) => \{[\s\S]{0,300}void generate\(/);
    assert.match(modal, /localTryOn\?\.status === "ready"/);
    assert.doesNotMatch(modal, /GPU(?: server| 서버)|GPU-server/);
    assert.match(modal, /우리 아이 착용 모습 만들기/);
    assert.match(client, /localInferenceStatus === "ready" \? "hybrid" : "server"/);
    assert.match(client, /client_profile: serverClientProfile/);
});

test("local photo/result cache stays device-private, versioned, bounded, and ready-only", async () => {
    const [base, runtime, client] = await Promise.all([
        source("lib/on-device-ai.ts"),
        source("lib/on-device-tryon.ts"),
        source("lib/pet-tryon.ts"),
    ]);

    assert.match(base, /CACHE_TTL_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
    assert.match(base, /CACHE_MAX_ENTRIES = 12/);
    assert.match(base, /cached\.pipelineVersion === ON_DEVICE_PIPELINE_VERSION/);
    assert.match(base, /crypto\.subtle\.digest\("SHA-256"/);
    assert.match(runtime, /CACHE_SCHEMA = "ddb\.local-tryon-result\/v2"/);
    assert.match(runtime, /privacy: "local_only"/);
    assert.match(runtime, /cached\?\.status === "ready" && cached\.imageDataUrl/);
    assert.match(runtime, /writeOnDeviceCache/);
    assert.match(client, /privateCacheKey\(\["pet-tryon-image-v1", base, authorization, jobId\]\)/);
    assert.match(client, /if \(result\.status !== "ready"\) return success\(\{ \.\.\.result, imageDataUrl: undefined \}\)/);

    const profileStart = base.indexOf("export function serverClientProfile");
    const profileEnd = base.indexOf("function dataUrlToBlob", profileStart);
    const profile = base.slice(profileStart, profileEnd);
    assert.match(profile, /local_inference:/);
    assert.match(profile, /local_provider:/);
    assert.match(profile, /fallback_reason:/);
    assert.doesNotMatch(profile, /logicalProcessors|deviceMemory|batteryState|thermalState/);
});

test("native projects bind the same digest to NNAPI and Core ML providers", async () => {
    const [android, androidActivity, androidBuild, ios, project, iosRuntime, bridge, nativePrepare] = await Promise.all([
        source("android/app/src/main/java/com/daengdabang/app/OnDeviceTryOnPlugin.java"),
        source("android/app/src/main/java/com/daengdabang/app/MainActivity.java"),
        source("android/app/build.gradle"),
        source("ios/App/App/OnDeviceTryOnPlugin.swift"),
        source("ios/App/App.xcodeproj/project.pbxproj"),
        source("ios/App/OnnxRuntime/Package.swift"),
        source("lib/on-device-tryon-native.ts"),
        source("scripts/prepare-native-web.mjs"),
    ]);

    assert.match(androidBuild, /onnxruntime-android:1\.29\.0/);
    assert.match(android, /options\.addNnapi\(\)/);
    assert.match(android, /OrtEnvironment\.getEnvironment\(\)\.getVersion\(\)/);
    assert.match(android, /PowerManager\.THERMAL_STATUS_SEVERE/);
    assert.match(android, /PowerManager\.THERMAL_STATUS_MODERATE/);
    assert.doesNotMatch(android, /THERMAL_STATUS_(?:SERIOUS|FAIR)/);
    assert.match(android, /MODEL_SHA256/);
    assert.match(android, /MAX_SOURCE_EDGE = 2048/);
    assert.ok(
        androidActivity.indexOf("super.onCreate(savedInstanceState)")
            < androidActivity.indexOf("getBridge().registerPlugin(OnDeviceTryOnPlugin.class)"),
        "the optional ONNX plugin must register only after the app shell starts",
    );
    assert.match(androidActivity, /catch \(RuntimeException \| LinkageError pluginError\)/);
    assert.match(androidActivity, /https:\/\/www\.daengdabang\.com\/app\//);
    assert.match(ios, /appendCoreMLExecutionProvider/);
    assert.match(ios, /modelDigest/);
    assert.match(ios, /CGImageSourceCreateThumbnailAtIndex/);
    assert.match(project, /relativePath = OnnxRuntime/);
    assert.match(iosRuntime, /Artifacts\/onnxruntime\.xcframework\.zip/);
    const iosPrepare = await source("scripts/prepare-ios-onnxruntime.py");
    assert.match(nativePrepare, /prepare-ios-onnxruntime\.py/);
    assert.match(iosPrepare, /microsoft\.ml\.onnxruntime\.1\.24\.2\.nupkg/);
    assert.match(iosPrepare, /a161fe8628ed3bf8d97915bd34063fe115f58a1b9b0f4f0baec78c62487ac3ee/);
    assert.match(bridge, /registerPlugin<OnDeviceTryOnPlugin>/);
    assert.match(nativePrepare, /"ai\/tryon"/);
});

test("native validation publishes an installable Android test APK", async () => {
    const [workflow, startupCheck, webviewCheck] = await Promise.all([
        source(".github/workflows/native-package-validation.yml"),
        source("scripts/verify-android-apk-startup.sh"),
        source("scripts/verify-android-webview.mjs"),
    ]);
    const launchStepStart = workflow.indexOf("Verify the installed app opens and stays alive");
    const launchStepEnd = workflow.indexOf("- uses: actions/upload-artifact", launchStepStart);
    const launchStep = workflow.slice(launchStepStart, launchStepEnd);

    assert.match(workflow, /:app:bundleDebug :app:assembleDebug --stacktrace/);
    assert.match(workflow, /apksigner" verify --verbose --print-certs/);
    assert.match(workflow, /zipalign" -c -P 16 -v 4/);
    assert.match(workflow, /aapt" dump badging/);
    assert.match(workflow, /Enable KVM for the Android emulator/);
    assert.match(workflow, /udevadm trigger --name-match=kvm/);
    assert.match(workflow, /Verify the installed app opens and stays alive/);
    assert.match(launchStep, /script: sh scripts\/verify-android-apk-startup\.sh/);
    assert.doesNotMatch(launchStep, /set -euo pipefail/);
    assert.match(startupCheck, /set -eu/);
    assert.doesNotMatch(startupCheck, /set -euo pipefail/);
    assert.match(startupCheck, /adb install -r "\$apk_path"/);
    assert.match(startupCheck, /adb shell am start -W -n "\$package_name\/\.MainActivity"/);
    assert.match(startupCheck, /adb shell pidof "\$package_name"/);
    assert.match(startupCheck, /webview_devtools_remote/);
    assert.match(startupCheck, /node scripts\/verify-android-webview\.mjs/);
    assert.ok(
        startupCheck.indexOf("node scripts/verify-android-webview.mjs")
            < startupCheck.lastIndexOf("adb exec-out screencap -p"),
        "the final screenshot must be captured after the rendered DOM check",
    );
    // 2026-10-18: 앱 시작(/app/index.html) 뒤 새 앱 홈(/app/home-1/)으로 가므로 확인 기준도 새 앱 홈
    assert.match(webviewCheck, /ko: "댕다방에 오신 걸 환영해요", en: "Welcome to 댕다방"/);
    assert.match(webviewCheck, /lastState\.text\.includes\(homeGreetings\[lastState\.locale\]\)/);
    assert.match(webviewCheck, /expectedPath = "\/app\/home-1\/"/);
    assert.match(webviewCheck, /locale: document\.documentElement\.lang/);
    assert.match(startupCheck, /adb exec-out screencap -p/);
    assert.match(startupCheck, /adb logcat -d -v threadtime --pid="\$app_pid"/);
    assert.match(startupCheck, /FATAL EXCEPTION/);
    assert.match(workflow, /name: daengdabang-android-debug-apk/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug-badging\.txt/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug-launch\.txt/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug-logcat\.txt/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug-launch\.png/);
    assert.match(workflow, /android\/app\/build\/outputs\/apk\/debug\/app-debug-webview\.json/);
    assert.match(workflow, /if-no-files-found: error/);
});

test("server generation remains an explicit action after local protection or failure", async () => {
    const [modal, client] = await Promise.all([
        source("components/products/detail/PetTryOnPreview.tsx"),
        source("lib/pet-tryon.ts"),
    ]);

    assert.match(modal, /이 미리보기에서 추가 사진 전송은 없었어요/);
    assert.match(modal, /이 기기에서 사진 준비 완료/);
    assert.match(modal, /온라인 착용 이미지를 만들려면 아래 버튼/);
    assert.match(modal, /!resultImage && !loading && !result && !localTryOnPending/);
    assert.match(modal, /우리 아이 착용 모습 만들기/);
    assert.match(modal, /onClick=\{\(\) => void generate\(/);
    assert.match(client, /if \(options\.confirmPreciseGeneration !== true\) return failure/);
    assert.doesNotMatch(modal, /localTryOnPending[\s\S]{0,220}void generate\(/);
});

test("an approved fit master is recolored locally before an explicitly requested photo-free server comparison", async () => {
    const [localPreview, modal, client] = await Promise.all([
        source("lib/on-device-color-preview.ts"),
        source("components/products/detail/PetTryOnPreview.tsx"),
        source("lib/pet-tryon.ts"),
    ]);

    assert.match(localPreview, /onDeviceCacheBudget\(\)\.colorEdge/);
    assert.match(localPreview, /await yieldLocalWork\(signal\)/);
    assert.match(localPreview, /imageSmoothingQuality = "high"/);
    assert.match(localPreview, /canvas\.toBlob/);
    assert.match(localPreview, /"image\/webp", 0\.93/);
    assert.match(localPreview, /MIN_CONFIDENCE = 0\.76/);
    assert.match(localPreview, /changedRatio < 0\.018 \|\| changedRatio > 0\.52/);
    assert.match(localPreview, /processing: "on_device"/);
    assert.match(localPreview, /probeOnDeviceCapabilities\(\)/);
    assert.match(localPreview, /capabilities\.saveData/);
    assert.match(localPreview, /writeOnDeviceCache\(cacheKey, value\)/);

    const previewEffect = modal.slice(
        modal.indexOf("void createOnDeviceColorPreview"),
        modal.indexOf("const requestServerColorPreview", modal.indexOf("void createOnDeviceColorPreview")),
    );
    assert.match(previewEffect, /sourceImageDataUrl: sourceFit\.imageDataUrl/);
    assert.match(previewEffect, /if \(localOutcome\.status === "ready"\)/);
    assert.match(previewEffect, /setFastPreviewUnavailableKey\(selectedFastKey\)/);
    assert.doesNotMatch(previewEffect, /requestPetTryOnColorPreview/);
    const serverAction = modal.slice(modal.indexOf("const requestServerColorPreview"), modal.indexOf("const generate = useCallback"));
    assert.match(serverAction, /sourceFit\.geometryVerified !== true/);
    assert.match(serverAction, /await requestPetTryOnColorPreview/);
    assert.match(modal, /onClick=\{\(\) => void requestServerColorPreview\(\)\}/);

    const serverFallback = client.slice(
        client.indexOf("export async function requestPetTryOnColorPreview"),
        client.indexOf("async function wait", client.indexOf("export async function requestPetTryOnColorPreview")),
    );
    assert.match(serverFallback, /body: JSON\.stringify\(\{ product_image: productImage \}\)/);
    const requestBody = serverFallback.slice(
        serverFallback.indexOf("body: JSON.stringify"),
        serverFallback.indexOf("}),", serverFallback.indexOf("body: JSON.stringify")),
    );
    assert.doesNotMatch(requestBody, /pet|photo|sourceImage|imageDataUrl/);
    assert.match(serverFallback, /processing: "server_verified"/);
});
