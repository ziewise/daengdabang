import { spawnSync } from "node:child_process";
import { delimiter, resolve } from "node:path";

if (process.env.CF_PAGES_COMMIT_SHA || process.env.NEXT_PUBLIC_DESKTOP_HOVER_PREVIEWS === "1") {
    const python = process.platform === "win32" ? "python" : "python3";
    const libraries = resolve(".cache/desktop-hover-encoder");
    const env = { ...process.env, PYTHONPATH: [libraries, process.env.PYTHONPATH].filter(Boolean).join(delimiter) };
    for (const args of [
        ["-m", "pip", "install", "--disable-pip-version-check", "--target", libraries, "imageio-ffmpeg==0.6.0"],
        ["tools/build_desktop_hover.py"],
    ]) {
        const result = spawnSync(python, args, { env, stdio: "inherit" });
        if (result.error) throw result.error;
        if (result.status !== 0) process.exit(result.status ?? 1);
    }
}
