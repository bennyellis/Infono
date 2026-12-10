#!/usr/bin/env python3
"""Export Engineering Package — builds a manufacturer-ready reference package.

  python3 tools/export_package.py [--include-source] [--skip-tests] [--no-pdf] [--out DIR]

Output: manufacturer/exports/Infono-Engineering-Package-<fw>-<YYYYMMDD>.zip

By default the package contains documentation, specifications, fresh test results and
benchmarks, reference images, diagrams, the public C interface + porting template, and
(if present) the conceptual 3D model and the standalone simulator demo build.
Proprietary firmware/app source code is included ONLY with --include-source.
Python standard library only. Optional tools used when available: cmake, pandoc + wkhtmltopdf (PDFs).
"""
import argparse, datetime, hashlib, json, os, re, shutil, subprocess, sys, tempfile, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "manufacturer/documentation")

CATEGORIES = {
    "tested": "Implemented & tested",
    "simulated": "Simulated hardware behaviour",
    "conceptual": "Conceptual physical design",
    "assumption": "Unverified hardware assumption",
    "physical": "Requires physical validation",
    "reference": "Reference / packaging",
}

# (path regex inside the package, category) — first match wins.
CLASSIFY = [
    (r"^MANIFEST\.md$", "reference"),
    (r"^test-results/", "tested"),
    (r"^documentation/(README|01_)", "reference"),
    (r"^documentation/(02_|03_|04_|05_|06_|08_|12_|generated/)", "tested"),
    (r"^documentation/figures/crossover", "tested"),
    (r"^documentation/figures/", "reference"),
    (r"^documentation/(07_|09_)", "assumption"),
    (r"^documentation/10_", "physical"),
    (r"^documentation/11_", "reference"),
    (r"^documentation/pdf/(02_|03_|04_|05_|06_|08_|12_)", "tested"),
    (r"^documentation/pdf/(07_|09_)", "assumption"),
    (r"^documentation/pdf/10_", "physical"),
    (r"^documentation/pdf/", "reference"),
    (r"^specifications/", "tested"),
    (r"^diagrams/", "reference"),
    (r"^reference-images/", "conceptual"),
    (r"^3d-model/", "conceptual"),
    (r"^demo/", "simulated"),
    (r"^interface/", "tested"),
    (r"^embedded-port/", "assumption"),
    (r"^source/", "tested"),
]

FEATURE_STATUS = [
    ("Dual independent channels, all DSP effects, 3-way crossovers, 12 driver signals", "tested"),
    ("Safety processing (limiters, volume caps, sudden-sound limiter, feedback protection, emergency mute)", "tested"),
    ("Dial logic, presets, settings persistence, control protocol with HMAC authentication", "tested"),
    ("Dial input, battery, Bluetooth link, storage in the virtual device / simulator", "simulated"),
    ("ANC (conceptual model reported as telemetry only)", "simulated"),
    ("Stereo monitoring downmix used to listen on ordinary headphones", "simulated"),
    ("3D model, X-ray / exploded views, internal component placement", "conceptual"),
    ("Industrial design reference images", "conceptual"),
    ("12-path DAC/amp topology, compute/RAM budget on a headphone chipset, BLE GATT mapping, OTA scheme", "assumption"),
    ("Acoustic response, ANC performance, latency on chip, battery, thermal, wireless, fit, manufacturing", "physical"),
]


def run(cmd, **kw):
    print("$", " ".join(cmd), flush=True)
    return subprocess.run(cmd, cwd=ROOT, check=True, **kw)


def fw_version():
    s = open(os.path.join(ROOT, "firmware/core/fw_base.hpp")).read()
    return re.search(r'INFONO_FW_VERSION_STRING "([^"]+)"', s).group(1)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy2(src, dst)


def copytree(src, dst, skip=("build", "node_modules", ".DS_Store", "__pycache__")):
    for base, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in skip]
        for f in files:
            if f in skip:
                continue
            p = os.path.join(base, f)
            copy(p, os.path.join(dst, os.path.relpath(p, src)))


def make_pdfs(stage):
    if not (shutil.which("pandoc") and shutil.which("wkhtmltopdf")):
        print("note: pandoc/wkhtmltopdf not available — skipping PDFs")
        return 0
    docdir = os.path.join(stage, "documentation")
    css = os.path.join(tempfile.mkdtemp(), "pdf.css")
    open(css, "w").write(
        'body{font-family:"DejaVu Sans",Arial,sans-serif;font-size:10.5pt;line-height:1.4;margin:0 8mm;color:#111}'
        "h1{font-size:18pt;border-bottom:2px solid #222;padding-bottom:4px}h2{font-size:14pt;margin-top:18px}h3,h4{font-size:11.5pt}"
        "table{border-collapse:collapse;width:100%;font-size:8.5pt;margin:8px 0}th,td{border:1px solid #bbb;padding:3px 5px;vertical-align:top}"
        "th{background:#eee}code,pre{font-family:'DejaVu Sans Mono',monospace;font-size:8pt}pre{background:#f4f4f4;padding:6px;white-space:pre-wrap}"
        "img{max-width:100%}")
    n = 0
    for md in sorted(f for f in os.listdir(docdir) if f.endswith(".md")):
        html = os.path.join(tempfile.mkdtemp(), md[:-3] + ".html")
        pdf = os.path.join(docdir, "pdf", md[:-3] + ".pdf")
        os.makedirs(os.path.dirname(pdf), exist_ok=True)
        try:
            subprocess.run(["pandoc", md, "-s", "--embed-resources", "--css", css, "--metadata",
                            f"pagetitle=Infono {md[:-3]}", "-o", html], cwd=docdir, check=True, timeout=180,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            subprocess.run(["wkhtmltopdf", "-q", "--enable-local-file-access", "--footer-center", "Infono — [page]/[topage]",
                            "--footer-font-size", "7", html, pdf], check=False, timeout=180,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if os.path.exists(pdf) and os.path.getsize(pdf) > 1000:
                n += 1
            elif os.path.exists(pdf):
                os.remove(pdf)
        except (subprocess.SubprocessError, OSError) as e:
            print(f"note: PDF for {md} skipped ({e})")
    return n


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--include-source", action="store_true", help="include proprietary firmware/protocol/platform source")
    ap.add_argument("--skip-tests", action="store_true", help="do not rebuild or rerun the native test suite")
    ap.add_argument("--no-pdf", action="store_true", help="do not render PDF copies of the documents")
    ap.add_argument("--out", default=os.path.join(ROOT, "manufacturer/exports"))
    a = ap.parse_args()

    ver = fw_version()
    date = datetime.date.today().strftime("%Y%m%d")
    name = f"Infono-Engineering-Package-{ver}-{date}" + ("-with-source" if a.include_source else "")
    stage_root = tempfile.mkdtemp(prefix="infono-export-")
    stage = os.path.join(stage_root, name)
    os.makedirs(stage)
    notes = []

    # 1. Fresh measurements.
    results_json = None
    if not a.skip_tests:
        build = os.path.join(ROOT, "firmware/build")
        run(["cmake", "-S", "firmware", "-B", "firmware/build", "-DCMAKE_BUILD_TYPE=Release"], stdout=subprocess.DEVNULL)
        run(["cmake", "--build", "firmware/build"], stdout=subprocess.DEVNULL)
        results_json = os.path.join(stage, "test-results/test-results.json")
        os.makedirs(os.path.dirname(results_json), exist_ok=True)
        out = subprocess.run([os.path.join(build, "infono_tests"), results_json], cwd=ROOT, capture_output=True, text=True)
        open(os.path.join(stage, "test-results/test-output.txt"), "w").write(out.stdout + out.stderr)
        if out.returncode != 0:
            notes.append("WARNING: the automated test suite reported failures — see test-results/test-output.txt.")
        run([sys.executable, "tools/gen_manufacturer_tables.py", results_json])
        try:
            run([sys.executable, "tools/plot_crossover.py"], stdout=subprocess.DEVNULL)
        except subprocess.CalledProcessError:
            notes.append("Crossover figures were not regenerated (matplotlib/numpy unavailable); existing figures used.")
        cli = os.path.join(build, "infono_sim_cli")
        if os.path.exists(cli):
            with tempfile.TemporaryDirectory() as td:
                r = subprocess.run([cli, "--tone", "music:440:0.2", "--tone", "env:150:0.05", "--seconds", "30", "--out", td],
                                   capture_output=True, text=True)
                open(os.path.join(stage, "test-results/offline-host-benchmark.txt"), "w").write(
                    "infono_sim_cli, default settings, 30 s of tones at 48 kHz (host machine, not the headphone chipset)\n" + r.stdout)
        cs = os.path.join(DOCS, "figures/crossover_summary.json")
        if os.path.exists(cs):
            copy(cs, os.path.join(stage, "test-results/crossover_summary.json"))
    else:
        notes.append("Tests were not rerun for this export (--skip-tests); 12_Test_Report.md reflects the last recorded run.")

    # 2. Documentation, specifications, diagrams.
    copytree(DOCS, os.path.join(stage, "documentation"), skip=("pdf", ".DS_Store"))
    copy(os.path.join(ROOT, "protocol/schemas/params.json"), os.path.join(stage, "specifications/params.json"))
    if os.path.isdir(os.path.join(ROOT, "manufacturer/specifications")):
        copytree(os.path.join(ROOT, "manufacturer/specifications"), os.path.join(stage, "specifications"))
    if os.path.isdir(os.path.join(ROOT, "visualization/diagrams")):
        copytree(os.path.join(ROOT, "visualization/diagrams"), os.path.join(stage, "diagrams"))
    for extra in ("docs/FIRMWARE_ARCHITECTURE.md", "docs/ROADMAP_HARDWARE.md"):
        if os.path.exists(os.path.join(ROOT, extra)):
            copy(os.path.join(ROOT, extra), os.path.join(stage, "documentation/supplementary", os.path.basename(extra)))

    # 3. Reference images (conceptual design).
    for p in ["assets/images/headphones.png", "assets/images/logo.png"]:
        if os.path.exists(os.path.join(ROOT, p)):
            copy(os.path.join(ROOT, p), os.path.join(stage, "reference-images", os.path.basename(p)))
    cdir = os.path.join(ROOT, "assets/concepts")
    if os.path.isdir(cdir):
        for f in sorted(os.listdir(cdir)):
            copy(os.path.join(cdir, f), os.path.join(stage, "reference-images/app-concepts", f))

    # 4. Conceptual 3D model (produced by the simulator workstream), if present.
    mdir = os.path.join(ROOT, "visualization/models")
    model_files = 0
    if os.path.isdir(mdir):
        for base, _, files in os.walk(mdir):
            for f in files:
                if f.lower().endswith((".gltf", ".glb", ".bin", ".png", ".jpg", ".md", ".txt", ".json", ".obj", ".mtl")):
                    p = os.path.join(base, f)
                    copy(p, os.path.join(stage, "3d-model", os.path.relpath(p, mdir)))
                    model_files += 1
    if not model_files:
        notes.append("No conceptual 3D model files were found in visualization/models/ at export time.")

    # 5. Standalone demonstration build, if present.
    demo = os.path.join(ROOT, "simulator/web/dist")
    if os.path.isdir(demo):
        copytree(demo, os.path.join(stage, "demo"))
    else:
        notes.append("No standalone simulator build (simulator/web/dist) was present at export time.")

    # 6. Public interface + porting template (integration contract, not the implementation).
    copy(os.path.join(ROOT, "firmware/include/infono/infono.h"), os.path.join(stage, "interface/infono.h"))
    for f in ("README.md", "infono_port_template.c"):
        copy(os.path.join(ROOT, "platforms/embedded", f), os.path.join(stage, "embedded-port", f))

    # 7. Proprietary source — only on explicit request.
    if a.include_source:
        for d in ("firmware", "protocol", "platforms", "tools", "tests/firmware", "tests/protocol", "simulator/cli"):
            if os.path.isdir(os.path.join(ROOT, d)):
                copytree(os.path.join(ROOT, d), os.path.join(stage, "source", d))

    # 8. PDFs.
    if not a.no_pdf:
        n = make_pdfs(stage)
        print(f"rendered {n} PDFs")

    # 9. Manifest.
    files = []
    for base, _, fs in os.walk(stage):
        for f in fs:
            p = os.path.join(base, f)
            rel = os.path.relpath(p, stage).replace(os.sep, "/")
            cat = next((c for rx, c in CLASSIFY if re.search(rx, rel)), "reference")
            files.append((rel, cat, os.path.getsize(p), sha256(p)))
    files.sort()
    tests_line = ""
    if results_json and os.path.exists(results_json):
        r = json.load(open(results_json))["results"]
        tests_line = f"Automated measurements in this package: **{sum(x['passed'] for x in r)} of {len(r)} passed**.\n"
    m = [f"# {name}", "",
         f"Infono firmware core {ver} · protocol v1 · exported {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}", "",
         tests_line,
         "**Source code included:** " + ("YES — confidential, under the agreed terms only." if a.include_source else
                                          "no. Only the public C interface (`interface/infono.h`) and a porting template are included."), ""]
    if notes:
        m += ["## Notes", ""] + [f"- {n}" for n in notes] + [""]
    m += ["## Status of Infono features", "", "| Feature | Status |", "|---|---|"]
    m += [f"| {f} | {CATEGORIES[c]} |" for f, c in FEATURE_STATUS]
    m += ["", "No part of this package claims hearing protection, medical benefit or acoustic performance.", "",
          "## Contents", "", "| File | Classification | Bytes | SHA-256 |", "|---|---|---|---|"]
    m += [f"| `{rel}` | {CATEGORIES[c]} | {sz} | `{h}` |" for rel, c, sz, h in files]
    open(os.path.join(stage, "MANIFEST.md"), "w").write("\n".join(m) + "\n")

    # 10. Zip.
    os.makedirs(a.out, exist_ok=True)
    zpath = os.path.join(a.out, name + ".zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for base, _, fs in os.walk(stage):
            for f in sorted(fs):
                p = os.path.join(base, f)
                z.write(p, os.path.join(name, os.path.relpath(p, stage)))
    shutil.rmtree(stage_root)
    print(f"\nwrote {os.path.relpath(zpath, ROOT)} ({os.path.getsize(zpath) / 1e6:.2f} MB, {len(files) + 1} files)")
    for n in notes:
        print("note:", n)


if __name__ == "__main__":
    main()
