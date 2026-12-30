#!/usr/bin/env python3
"""Build a native screenshot-permission switch into the current server-fix2 APK variant.

The build is deliberately unsigned. Signing with a different key would make Android
reject an update over the installed app and could put local diary data at risk.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "release" / "Tayna-mysley-0.95-server-fix2.apk"
ASSETS = ROOT / "apk-unpacked" / "assets"
WORK = ROOT / "build" / "screenshot-toggle-apktool"
ASSEMBLED_DEX = ROOT / "build" / "screenshot-toggle-classes.dex"
OUTPUT = ROOT / "build" / "unsigned-screenshot-toggle.apk"
RUNNABLE_TEMPLATE = ROOT / "tools" / "smali" / "MainActivity$ScreenshotFlagRunnable.smali"
PREFS = "veda_prefs"
PREF_KEY = "allow_screenshots"
FLAG = "0x2000"


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(1)


def run(*args: str) -> None:
    print("+", " ".join(args))
    subprocess.run(args, cwd=ROOT, check=True)


def patch_main_activity(path: Path) -> None:
    source = path.read_text(encoding="utf-8")
    if "allow_screenshots" in source:
        fail("MainActivity already contains the screenshot preference hook")

    anchor = "    invoke-virtual {p1, v0}, Landroid/view/Window;->addFlags(I)V"
    if source.count(anchor) != 1:
        fail(f"Expected one original FLAG_SECURE addFlags site; found {source.count(anchor)}")

    addition = f"""{anchor}

    invoke-virtual {{p0}}, Lcom/myslei/diary/MainActivity;->getScreenshotAllowedSafely()Z
    move-result v0
    if-eqz v0, :ss_allow_screenshot_flag_done

    invoke-virtual {{p0}}, Lcom/myslei/diary/MainActivity;->getWindow()Landroid/view/Window;
    move-result-object v0
    const/16 v1, {FLAG}
    invoke-virtual {{v0, v1}}, Landroid/view/Window;->clearFlags(I)V

    :ss_allow_screenshot_flag_done"""

    helper = f"""

.method public getScreenshotAllowedSafely()Z
    .locals 3

    :ss_pref_read_start
    const-string v0, "{PREFS}"
    const/4 v1, 0x0
    invoke-virtual {{p0, v0, v1}}, Lcom/myslei/diary/MainActivity;->getSharedPreferences(Ljava/lang/String;I)Landroid/content/SharedPreferences;
    move-result-object v0

    const-string v1, "{PREF_KEY}"
    const/4 v2, 0x0
    invoke-interface {{v0, v1, v2}}, Landroid/content/SharedPreferences;->getBoolean(Ljava/lang/String;Z)Z
    move-result v0
    :ss_pref_read_end
    return v0

    :ss_pref_read_error
    move-exception v0
    const/4 v0, 0x0
    return v0

    .catch Ljava/lang/RuntimeException; {{:ss_pref_read_start .. :ss_pref_read_end}} :ss_pref_read_error
.end method
"""
    source = source.replace(anchor, addition)
    path.write_text(source.rstrip() + helper + "\n", encoding="utf-8")

def patch_bridge(path: Path) -> None:
    source = path.read_text(encoding="utf-8")
    if "getScreenshotAllowed" in source or "setScreenshotAllowed" in source:
        fail("Screenshot bridge methods already exist; refusing to duplicate them")

    methods = f"""

.method public getScreenshotAllowed()Z
    .locals 1
    .annotation runtime Landroid/webkit/JavascriptInterface;
    .end annotation

    iget-object v0, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    invoke-virtual {{v0}}, Lcom/myslei/diary/MainActivity;->getScreenshotAllowedSafely()Z
    move-result v0
    return v0
.end method


.method public setScreenshotAllowed(Z)Z
    .locals 5
    .annotation runtime Landroid/webkit/JavascriptInterface;
    .end annotation

    :ss_set_try_start
    iget-object v0, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    const-string v1, "{PREFS}"
    const/4 v2, 0x0
    invoke-virtual {{v0, v1, v2}}, Lcom/myslei/diary/MainActivity;->getSharedPreferences(Ljava/lang/String;I)Landroid/content/SharedPreferences;
    move-result-object v1

    invoke-interface {{v1}}, Landroid/content/SharedPreferences;->edit()Landroid/content/SharedPreferences$Editor;
    move-result-object v2
    const-string v3, "{PREF_KEY}"
    invoke-interface {{v2, v3, p1}}, Landroid/content/SharedPreferences$Editor;->putBoolean(Ljava/lang/String;Z)Landroid/content/SharedPreferences$Editor;
    move-result-object v2
    invoke-interface {{v2}}, Landroid/content/SharedPreferences$Editor;->commit()Z
    move-result v2
    if-eqz v2, :ss_set_force_deny

    iget-object v0, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->handler:Landroid/os/Handler;
    new-instance v1, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;
    iget-object v3, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    invoke-direct {{v1, v3, p1}}, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;-><init>(Lcom/myslei/diary/MainActivity;Z)V
    invoke-virtual {{v0, v1}}, Landroid/os/Handler;->post(Ljava/lang/Runnable;)Z
    move-result v0
    if-eqz v0, :ss_set_force_deny

    const/4 v0, 0x1
    return v0

    :ss_set_force_deny
    # Any failed ALLOW/DENY operation falls back to DENY.
    iget-object v0, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    const-string v1, "{PREFS}"
    const/4 v2, 0x0
    invoke-virtual {{v0, v1, v2}}, Lcom/myslei/diary/MainActivity;->getSharedPreferences(Ljava/lang/String;I)Landroid/content/SharedPreferences;
    move-result-object v1
    invoke-interface {{v1}}, Landroid/content/SharedPreferences;->edit()Landroid/content/SharedPreferences$Editor;
    move-result-object v2
    const-string v3, "{PREF_KEY}"
    const/4 v4, 0x0
    invoke-interface {{v2, v3, v4}}, Landroid/content/SharedPreferences$Editor;->putBoolean(Ljava/lang/String;Z)Landroid/content/SharedPreferences$Editor;
    move-result-object v2
    invoke-interface {{v2}}, Landroid/content/SharedPreferences$Editor;->commit()Z
    move-result v2

    # Also attempt to apply DENY on the main thread.
    iget-object v0, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->handler:Landroid/os/Handler;
    new-instance v1, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;
    iget-object v3, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    invoke-direct {{v1, v3, v4}}, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;-><init>(Lcom/myslei/diary/MainActivity;Z)V
    invoke-virtual {{v0, v1}}, Landroid/os/Handler;->post(Ljava/lang/Runnable;)Z
    move-result v0

    :ss_set_failed
    const/4 v0, 0x0
    return v0

    :ss_set_try_end
    .catch Ljava/lang/RuntimeException; {{:ss_set_try_start .. :ss_set_try_end}} :ss_set_exception

    :ss_set_exception
    move-exception v0

    :ss_exception_pref_start
    iget-object v1, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    const-string v2, "{PREFS}"
    const/4 v3, 0x0
    invoke-virtual {{v1, v2, v3}}, Lcom/myslei/diary/MainActivity;->getSharedPreferences(Ljava/lang/String;I)Landroid/content/SharedPreferences;
    move-result-object v1
    invoke-interface {{v1}}, Landroid/content/SharedPreferences;->edit()Landroid/content/SharedPreferences$Editor;
    move-result-object v1
    const-string v2, "{PREF_KEY}"
    invoke-interface {{v1, v2, v3}}, Landroid/content/SharedPreferences$Editor;->putBoolean(Ljava/lang/String;Z)Landroid/content/SharedPreferences$Editor;
    move-result-object v1
    invoke-interface {{v1}}, Landroid/content/SharedPreferences$Editor;->commit()Z
    move-result v1
    :ss_exception_pref_end
    goto :ss_exception_pref_done

    :ss_exception_pref_failed
    move-exception v1

    :ss_exception_pref_done
    :ss_exception_post_start
    iget-object v1, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->handler:Landroid/os/Handler;
    new-instance v2, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;
    iget-object v3, p0, Lcom/myslei/diary/MainActivity$VedaBridge;->activity:Lcom/myslei/diary/MainActivity;
    const/4 v4, 0x0
    invoke-direct {{v2, v3, v4}}, Lcom/myslei/diary/MainActivity$ScreenshotFlagRunnable;-><init>(Lcom/myslei/diary/MainActivity;Z)V
    invoke-virtual {{v1, v2}}, Landroid/os/Handler;->post(Ljava/lang/Runnable;)Z
    move-result v1
    :ss_exception_post_end
    goto :ss_exception_post_done

    :ss_exception_post_failed
    move-exception v1

    :ss_exception_post_done
    const/4 v0, 0x0
    return v0

    .catch Ljava/lang/RuntimeException; {{:ss_exception_pref_start .. :ss_exception_pref_end}} :ss_exception_pref_failed
    .catch Ljava/lang/RuntimeException; {{:ss_exception_post_start .. :ss_exception_post_end}} :ss_exception_post_failed
.end method
"""
    path.write_text(source.rstrip() + methods + "\n", encoding="utf-8")

def main() -> None:
    if not SOURCE.is_file():
        fail(f"Current server-fix2 APK missing: {SOURCE}")
    if not ASSETS.is_dir() or not (ASSETS / "index.html").is_file():
        fail(f"WebView assets are incomplete: {ASSETS}")
    if not RUNNABLE_TEMPLATE.is_file():
        fail(f"Runnable smali template missing: {RUNNABLE_TEMPLATE}")
    for command in ("apktool",):
        if shutil.which(command) is None:
            fail(f"Required command not found: {command}")

    if WORK.exists():
        shutil.rmtree(WORK)
    WORK.parent.mkdir(parents=True, exist_ok=True)
    run("apktool", "d", "-f", str(SOURCE), "-o", str(WORK))

    main_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity.smali"
    bridge_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity$VedaBridge.smali"
    runnable_smali = WORK / "smali" / "com" / "myslei" / "diary" / "MainActivity$ScreenshotFlagRunnable.smali"
    if not main_smali.is_file() or not bridge_smali.is_file():
        fail("Expected MainActivity or VedaBridge smali class is missing")
    if runnable_smali.exists():
        fail("Screenshot runnable class already exists; refusing to overwrite it")

    patch_main_activity(main_smali)
    patch_bridge(bridge_smali)
    runnable_smali.write_text(RUNNABLE_TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")

    decoded_assets = WORK / "assets"
    if decoded_assets.exists():
        shutil.rmtree(decoded_assets)
    shutil.copytree(ASSETS, decoded_assets)

    # Assemble only DEX. Rebuilding Android resources with the distro's old aapt
    # can corrupt modern resource tables; all original manifest/resources remain byte-identical.
    run("java", "-cp", "/usr/share/java/*", "org.jf.smali.Main",
        "assemble", "-o", str(ASSEMBLED_DEX), str(WORK / "smali"))
    if not ASSEMBLED_DEX.is_file():
        fail("smali assembler did not produce classes.dex")

    # Preserve the existing, independently verified native file-chooser fix.
    sys.path.insert(0, str(ROOT / "tools"))
    from patch_native_file_chooser import patch_dex
    dex, chooser_info = patch_dex(ASSEMBLED_DEX.read_bytes())

    with zipfile.ZipFile(SOURCE, "r") as original:
        if original.testzip():
            fail("Original APK ZIP failed integrity validation")
        if "classes.dex" not in original.namelist():
            fail("Original APK has no classes.dex")
        with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED) as final:
            for info in original.infolist():
                if (info.filename == "classes.dex"
                        or info.filename.startswith("assets/")
                        or info.filename.upper().startswith("META-INF/")):
                    continue
                final.writestr(info, original.read(info.filename))
            for path in sorted(p for p in ASSETS.rglob("*") if p.is_file()):
                relative = path.relative_to(ASSETS).as_posix()
                final.write(path, "assets/" + relative)
            final.writestr("classes.dex", dex)

    with zipfile.ZipFile(OUTPUT, "r") as final:
        bad = final.testzip()
        if bad:
            fail(f"Final APK ZIP integrity error at {bad}")
        names = set(final.namelist())
        required = {"classes.dex", "AndroidManifest.xml", "assets/index.html", "assets/js/app.js"}
        missing = sorted(required - names)
        if missing:
            fail("Final APK is missing: " + ", ".join(missing))
        dex = final.read("classes.dex")
        if b"getScreenshotAllowed" not in dex or b"setScreenshotAllowed" not in dex:
            fail("Native screenshot bridge methods were not assembled into DEX")
        if b"allow_screenshots" not in dex:
            fail("Screenshot preference key is missing from DEX")
        app_js = final.read("assets/js/app.js").decode("utf-8")
        index_html = final.read("assets/index.html").decode("utf-8")
        if "set-screenshots-allow" not in app_js or "getScreenshotAllowed" not in app_js:
            fail("WebView settings do not call the native screenshot bridge")
        if "set-screenshots-allow" not in index_html:
            fail("Screenshot switch UI is missing from settings HTML")

    print(f"Unsigned APK: {OUTPUT}")
    print(f"Bytes: {OUTPUT.stat().st_size}")
    print(f"SHA-256: {hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}")
    print(f"Native file-chooser patch: {chooser_info['old_string']} -> {chooser_info['new_string']}")
    print("Screenshot policy: default DENY; persisted ALLOW clears FLAG_SECURE on main thread")


if __name__ == "__main__":
    main()
