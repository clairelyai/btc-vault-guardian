#!/usr/bin/env python3
"""Build BTC Vault Guardian demo video from REAL data only.
Renders clean title/text cards with PIL, assembles with ffmpeg.
No AI-generated visuals, no fake UI. All tx hashes / addresses / amounts
are the real Signet values from the demo run log + deployment record.
"""
import os
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 720
OUT_DIR = "/tmp/tachi_video_frames"
FINAL = os.path.expanduser("~/workspace/your_files/tachi-demo-video-dec3.mp4")

BG = (13, 17, 23)          # #0D1117
PANEL = (22, 27, 34)       # #161B22
WHITE = (230, 237, 243)    # #E6EDF3
MUTED = (139, 148, 158)    # #8B949E
BLUE = (88, 166, 255)      # #58A6FF
GREEN = (63, 185, 80)      # #3FB950
GREEN_BG = (35, 100, 45)
RED = (248, 81, 73)        # #F85149
RED_BG = (130, 40, 36)
AMBER = (210, 153, 34)     # #D29922
HASH = (121, 192, 255)     # light blue for mono hashes

FONT_DIR = "/usr/share/fonts/truetype/dejavu"
F_SANS = os.path.join(FONT_DIR, "DejaVuSans.ttf")
F_SANS_B = os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf")
F_MONO = os.path.join(FONT_DIR, "DejaVuSansMono.ttf")
F_MONO_B = os.path.join(FONT_DIR, "DejaVuSansMono-Bold.ttf")


def font(path, size):
    return ImageFont.truetype(path, size)


def fit_font(draw, text, path, start_size, max_w, min_size=18):
    size = start_size
    while size > min_size:
        f = font(path, size)
        if draw.textlength(text, font=f) <= max_w:
            return f
        size -= 2
    return font(path, min_size)


def rounded_rect(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def draw_badge(draw, x, y, text, bg, fg=WHITE, size=30):
    f = font(F_SANS_B, size)
    tw = draw.textlength(text, font=f)
    pad_x, pad_y = 22, 10
    box = [x, y, x + tw + pad_x * 2, y + size + pad_y * 2]
    rounded_rect(draw, box, 10, bg)
    draw.text((x + pad_x, y + pad_y - 1), text, font=f, fill=fg)
    return box[2]  # right edge


def render_slide(spec, idx):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    accent = spec.get("accent", BLUE)
    # left accent bar
    d.rectangle([0, 0, 10, H], fill=accent)
    # subtle panel
    d.rectangle([60, 56, W - 60, H - 64], fill=PANEL)
    # footer
    f_foot = font(F_SANS, 19)
    d.text((80, H - 52), "BTC Vault Guardian  ·  Tachi Signet", font=f_foot, fill=MUTED)
    d.text((W - 150, H - 52), f"{idx + 1} / 8", font=f_foot, fill=MUTED)

    x = 96
    y = 92
    content_w = W - 192

    # kicker
    f_kick = font(F_SANS_B, 23)
    d.text((x, y), spec["kicker"], font=f_kick, fill=accent)
    y += 46

    # title (auto-fit)
    f_title = fit_font(d, spec["title"], F_SANS_B, 52, content_w)
    d.text((x, y), spec["title"], font=f_title, fill=WHITE)
    y += 78

    # optional badge on its own line under the title
    if spec.get("badge"):
        y += 4
        draw_badge(d, x, y, spec["badge"][0], spec["badge"][1])
        y += 62

    # body lines: list of (text, kind) ; kind: body|mono|label|spacer|green|red
    f_body = font(F_SANS, 29)
    f_body_b = font(F_SANS_B, 29)
    f_mono = font(F_MONO, 26)
    f_label = font(F_SANS_B, 24)
    for item in spec["body"]:
        kind = item[0]
        if kind == "spacer":
            y += item[1]
            continue
        text = item[1]
        if kind == "body":
            f, col = f_body, WHITE
        elif kind == "body_b":
            f, col = f_body_b, WHITE
        elif kind == "muted":
            f, col = f_body, MUTED
        elif kind == "green":
            f, col = f_body_b, GREEN
        elif kind == "red":
            f, col = f_body_b, RED
        elif kind == "label":
            f, col = f_label, BLUE
        elif kind == "mono":
            f, col = f_mono, HASH
        elif kind == "mono_small":
            f, col = font(F_MONO, 23), HASH
        else:
            f, col = f_body, WHITE
        d.text((x, y), text, font=f, fill=col)
        y += 42 if kind in ("body", "body_b", "muted", "green", "red") else 40

    return img


SLIDES = [
    {
        "kicker": "ETHGLOBAL AGENTIC MARKETS  ·  TACHI PRIZE",
        "title": "BTC Vault Guardian",
        "accent": BLUE,
        "body": [
            ("body_b", "Agentic App on Bitcoin with Tachi"),
            ("spacer", 18),
            ("muted", "Bitcoin Signet  ·  December 3, 2026"),
            ("spacer", 30),
            ("body", "AI agent + on-chain guardrails."),
            ("body", "Every transaction in this video is real."),
        ],
    },
    {
        "kicker": "WHAT IT IS",
        "title": "An AI agent runs a vault — with guardrails",
        "accent": BLUE,
        "body": [
            ("body", "An AI agent proposes moves for a TestUSD vault"),
            ("body", "on Tachi Bitcoin Signet."),
            ("spacer", 14),
            ("body", "GuardedVault enforces two rules on-chain:"),
            ("body_b", "•  Max 10% of the vault in a single move"),
            ("body_b", "•  Recipients must be whitelisted"),
            ("spacer", 14),
            ("body", "Bad proposals are REJECTED on-chain: an event is"),
            ("body", "emitted, no funds move, and the tx does NOT revert."),
        ],
    },
    {
        "kicker": "DEPLOYED ON TACHI SIGNET",
        "title": "Contracts",
        "accent": BLUE,
        "body": [
            ("label", "TestUSD"),
            ("mono", "0x7a35f5a2fec094ec866787577512451a0318c2ef"),
            ("spacer", 10),
            ("label", "GuardedVault"),
            ("mono", "0x3e5683a272f482f17e2f28b9cb8963190924c488"),
            ("spacer", 10),
            ("label", "Agent / deployer"),
            ("mono", "0x707c46b9573b50bb6508af7abea4babf3d9c0af5"),
            ("spacer", 16),
            ("body", "Vault funded with 1,000,000 TestUSD"),
            ("muted", "Explorer:  signet.tachibtcscan.com"),
        ],
    },
    {
        "kicker": "SCENARIO A  ·  COMPLIANT MOVE",
        "title": "5% rebalance",
        "accent": GREEN,
        "badge": ("EXECUTED", GREEN_BG),
        "body": [
            ("body", "Proposal:  50,000 TestUSD (5%)  →  strategy wallet"),
            ("body", "Inside the 10% single-move cap. Recipient whitelisted."),
            ("body_b", "Vault:  1,000,000  →  950,000 TestUSD"),
            ("spacer", 12),
            ("muted", "Explorer:  signet.tachibtcscan.com/tx/"),
            ("mono", "8e6b60accdea5e58986cd5e23f0db111"),
            ("mono", "e070d5b1ff64faade059818907e6ad1c"),
        ],
    },
    {
        "kicker": "SCENARIO B  ·  OVER-CAP MOVE",
        "title": "20% move",
        "accent": RED,
        "badge": ("REJECTED  ·  reason code 3", RED_BG),
        "body": [
            ("body", "Proposal:  171,475 TestUSD (20%)  →  strategy wallet"),
            ("body", "Over the 10% single-move cap. The contract must reject it."),
            ("body_b", "Vault balance:  unchanged"),
            ("muted", "Receipt status: 1 — a rejection is an on-chain event,"),
            ("muted", "not a revert."),
            ("spacer", 6),
            ("muted", "Explorer:  signet.tachibtcscan.com/tx/"),
            ("mono", "4ef9c6b8ec9efe936b02402baf7ddd2e2b"),
            ("mono", "cd9903a5f148ba235ba0d3b5431a0c"),
            ("muted", "Gas:  37,153"),
        ],
    },
    {
        "kicker": "SCENARIO B2  ·  NON-WHITELIST RECIPIENT",
        "title": "5% to an unknown wallet",
        "accent": RED,
        "badge": ("REJECTED  ·  reason code 2", RED_BG),
        "body": [
            ("body", "Proposal:  42,868.75 TestUSD (5%)  →  0x0000…dEaD"),
            ("body", "Recipient is NOT on the whitelist. The contract must reject it."),
            ("body_b", "Vault balance:  unchanged"),
            ("muted", "Receipt status: 1 — a rejection is an on-chain event,"),
            ("muted", "not a revert."),
            ("spacer", 6),
            ("muted", "Explorer:  signet.tachibtcscan.com/tx/"),
            ("mono", "9dd75f138cf459a5b57d940686165e03d"),
            ("mono", "66804619923640d6a5c27653e15c93e"),
            ("muted", "Gas:  29,227"),
        ],
    },
    {
        "kicker": "LIVE AI  ·  REAL OPENAI PROPOSAL",
        "title": "The AI decides — and it executes",
        "accent": GREEN,
        "badge": ("EXECUTED", GREEN_BG),
        "body": [
            ("body", "Real OpenAI proposal (GPT-4.1-mini) on Signet — not a mock."),
            ("body", "Proposal:  42,868 TestUSD (5%)  →  strategy wallet"),
            ("body", "Inside the cap. Recipient whitelisted."),
            ("body_b", "Vault:  857,375  →  814,507 TestUSD"),
            ("spacer", 6),
            ("muted", "Explorer:  signet.tachibtcscan.com/tx/"),
            ("mono", "cfd8fdc767c4d9a76a3c04151309570f"),
            ("mono", "92644c035c3460b1eb6ffe393b38a114"),
            ("muted", "Gas:  48,186"),
        ],
    },
    {
        "kicker": "BTC VAULT GUARDIAN",
        "title": "Guardrails hold. The agent works.",
        "accent": BLUE,
        "body": [
            ("label", "GuardedVault"),
            ("mono_small", "0x3e5683a272f482f17e2f28b9cb8963190924c488"),
            ("spacer", 8),
            ("label", "TestUSD"),
            ("mono_small", "0x7a35f5a2fec094ec866787577512451a0318c2ef"),
            ("spacer", 20),
            ("body", "Explorer:  signet.tachibtcscan.com"),
            ("body", "Built for ETHGlobal Agentic Markets — Tachi prize"),
            ("spacer", 10),
            ("muted", "Every transaction in this video is real and verifiable on-chain."),
        ],
    },
]

DURATIONS = [12, 14, 16, 18, 18, 18, 18, 14]  # seconds; total 128s


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    frames = []
    for i, spec in enumerate(SLIDES):
        img = render_slide(spec, i)
        p = os.path.join(OUT_DIR, f"slide_{i + 1:02d}.png")
        img.save(p)
        frames.append((p, DURATIONS[i]))
        print(f"slide {i + 1}: {p}")

    # concat list for ffmpeg
    lst = os.path.join(OUT_DIR, "concat.txt")
    with open(lst, "w") as f:
        for p, dur in frames:
            f.write(f"file '{p}'\n")
            f.write(f"duration {dur}\n")
        # repeat last frame so the final duration is honoured
        f.write(f"file '{frames[-1][0]}'\n")

    os.makedirs(os.path.dirname(FINAL), exist_ok=True)
    cmd = [
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", lst,
        "-vf", "fps=30,format=yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20",
        "-movflags", "+faststart",
        "-an",
        FINAL,
    ]
    print("running ffmpeg ...")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-2000:])
        print(r.stderr[-3000:])
        sys.exit(1)
    print("wrote", FINAL)

    # probe duration
    p = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-show_entries", "stream=width,height,r_frame_rate,codec_name",
         "-of", "default=noprint_wrappers=1", FINAL],
        capture_output=True, text=True)
    print(p.stdout)


if __name__ == "__main__":
    main()
