#!/usr/bin/env python3
"""Crossover magnitude-response figures for the manufacturer documentation.

Curves: computed from the same RBJ biquad equations the firmware uses
(firmware/dsp/biquad.hpp, firmware/crossover/crossover.hpp).
Markers: MEASURED by running the real firmware through the offline host
(firmware/build/infono_sim_cli) with sine tones and reading the music-left
low/mid/high driver WAV outputs.

Usage: python3 tools/plot_crossover.py [outdir]
"""
import json, math, os, struct, subprocess, sys, tempfile
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "manufacturer/documentation/figures")
CLI = os.path.join(ROOT, "firmware/build/infono_sim_cli")
FS = 48000.0

def rbj(kind, f, q, fs=FS):
    w = 2 * math.pi * min(max(f, 1.0), 0.49 * fs) / fs
    s, c = math.sin(w), math.cos(w); al = s / (2 * q)
    if kind == "lp": b, a = [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + al, -2 * c, 1 - al]
    elif kind == "hp": b, a = [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]
    elif kind == "ap": b, a = [1 - al, -2 * c, 1 + al], [1 + al, -2 * c, 1 - al]
    elif kind == "ap1":
        t = math.tan(math.pi * f / fs); k = (t - 1) / (t + 1); b, a = [k, 1, 0], [1, k, 0]
    return np.array(b) / a[0], np.array(a) / a[0]

def H(coeffs, f):
    z = np.exp(-1j * 2 * np.pi * f / FS)
    b, a = coeffs
    return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)

def bands(f1, f2, slope, comp=True, f=None):
    if slope == 1: q, n, sign, ap = 1 / math.sqrt(2), 2, (1, 1, 1), rbj("ap", f2, 1 / math.sqrt(2))
    else: q, n, sign, ap = 0.5, 1, (1, -1, 1), rbj("ap1", f2, 1)
    lp1, hp1, lp2, hp2 = rbj("lp", f1, q), rbj("hp", f1, q), rbj("lp", f2, q), rbj("hp", f2, q)
    low = sign[0] * H(lp1, f) ** n * (H(ap, f) if comp else 1)
    mid = sign[1] * H(hp1, f) ** n * H(lp2, f) ** n
    high = sign[2] * H(hp1, f) ** n * H(hp2, f) ** n
    return low, mid, high

def read_f32_wav(p):
    d = open(p, "rb").read()
    i = d.index(b"data"); n = struct.unpack("<I", d[i + 4:i + 8])[0]
    return np.frombuffer(d[i + 8:i + 8 + n], dtype="<f4")

def measure(freqs):
    if not os.path.exists(CLI): return None
    res = []
    with tempfile.TemporaryDirectory() as td:
        for fr in freqs:
            subprocess.run([CLI, "--tone", f"music:{fr}:0.1", "--seconds", "0.6", "--set", "MUS_VOLUME=100", "--out", td],
                           check=True, stdout=subprocess.DEVNULL)
            rin = 0.1 / math.sqrt(2)
            row = []
            for d, name in ((6, "mus_L_low"), (7, "mus_L_mid"), (8, "mus_L_high")):
                x = read_f32_wav(os.path.join(td, f"driver_{d}_{name}.wav"))[int(0.3 * FS):]
                row.append(20 * math.log10(max(np.sqrt(np.mean(x.astype(np.float64) ** 2)), 1e-12) / rin))
            x = sum(read_f32_wav(os.path.join(td, f"driver_{d}_{n}.wav"))[int(0.3 * FS):].astype(np.float64)
                    for d, n in ((6, "mus_L_low"), (7, "mus_L_mid"), (8, "mus_L_high")))
            row.append(20 * math.log10(np.sqrt(np.mean(x ** 2)) / rin))
            res.append(row)
    return np.array(res)

def main():
    os.makedirs(OUT, exist_ok=True)
    f = np.logspace(math.log10(20), math.log10(20000), 600)
    mf = [40, 80, 150, 300, 600, 1200, 3000, 6000, 12000, 18000]
    meas = measure(mf)
    summary = {}
    for slope, tag in ((1, "lr4"), (0, "lr2")):
        low, mid, high = bands(300, 3000, slope, True, f)
        s = low + mid + high
        fig, ax = plt.subplots(figsize=(8, 4.2), dpi=100)
        for y, lab, col in ((low, "Low driver", "#1f6f8b"), (mid, "Mid driver", "#2a9d8f"), (high, "High driver", "#e9c46a")):
            ax.semilogx(f, 20 * np.log10(np.abs(y) + 1e-12), color=col, lw=2, label=lab)
        ax.semilogx(f, 20 * np.log10(np.abs(s)), color="#222", lw=1.4, ls="--", label="Electrical sum (low + mid + high)")
        if tag == "lr4" and meas is not None:
            ax.plot(mf, meas[:, 0], "o", color="#1f6f8b", ms=5)
            ax.plot(mf, meas[:, 1], "o", color="#2a9d8f", ms=5)
            ax.plot(mf, meas[:, 2], "o", color="#c9a227", ms=5)
            ax.plot(mf, meas[:, 3], "k^", ms=5, label="Measured (firmware, sim CLI)")
        ax.set_ylim(-60, 6); ax.set_xlim(20, 20000); ax.grid(True, which="both", alpha=0.25)
        ax.set_xlabel("Frequency (Hz)"); ax.set_ylabel("Magnitude (dB)")
        ax.set_title(f"Infono 3-way crossover, {'LR4 24 dB/oct' if slope else 'LR2 12 dB/oct'}, 300 Hz / 3 kHz (defaults, configurable)")
        ax.legend(loc="lower left", fontsize=8)
        fig.tight_layout(); fig.savefig(os.path.join(OUT, f"crossover_{tag}.svg")); plt.close(fig)
        summary[tag] = float(np.max(np.abs(20 * np.log10(np.abs(s)))))
    if meas is not None:
        summary["measured_sum_max_dev_db"] = float(np.max(np.abs(meas[:, 3])))
        summary["measured"] = {str(fr): [round(v, 3) for v in row] for fr, row in zip(mf, meas.tolist())}
    json.dump(summary, open(os.path.join(OUT, "crossover_summary.json"), "w"), indent=2)
    print(json.dumps(summary, indent=2))

if __name__ == "__main__":
    main()
