# Writes the presets that are built from Effect Wizard layers into led-studio/studio/my-effects, and adds them to
# the suggested categories. Each one is an ordinary wizard effect, so it opens in the Effect Wizard to be changed.
#   python make_presets.py
# Running it again rewrites these presets as they are described here (changes made to them in the wizard are lost).
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
STUDIO = os.path.join(HERE, "..", "led-studio", "studio")


def L(kind, colors=None, p=None, **more):
    """One layer: its kind, colours, settings, and anything else (blend, opacity, start, end)."""
    layer = {"type": kind, "start": 0, "end": 1, "fade": 0.04, "opacity": 1, "blend": "normal", "colors": colors or {}, "p": p or {}}
    layer.update(more)
    return layer


def sparkle(a="#ffffff", b="#ffe9b0", amount=3, **p):
    return L("sparkle", {"a": a, "b": b}, dict({"amount": amount}, **p), blend="add")


CHRISTMAS = [
    ("Peppermint Twist", 12, "#000000", [L("stripes", {"a": "#ff0018", "b": "#ffffff"}, {"count": 6, "twist": 2, "soft": 2, "speed": 5}), sparkle(amount=3)]),
    ("Elf Stripes", 14, "#000000", [L("zigzag", {"a": "#00b33c", "b": "#d40000"}, {"count": 5, "teeth": 8, "depth": 6, "speed": 3}), sparkle("#ffd76a", "#ffffff", 3)]),
    ("Midnight Mass", 20, "#05021a", [L("gradient", {"a": "#0a0640", "b": "#3a0a5c"}), L("shimmer", {"a": "#ffb060"}, {"depth": 6, "speed": 3}, blend="add", opacity=0.4),
                                      L("sweep", {"a": "#fff2cc"}, {"way": 0, "width": 5, "speed": 2}, blend="add", opacity=0.5)]),
    ("Wrapping Paper", 16, "#000000", [L("diamonds", {"a": "#ffc21a", "b": "#b3001b"}, {"count": 8, "rows": 6, "soft": 2, "speed": 2}), sparkle(amount=2)]),
    ("Reindeer Games", 14, "#1a0a00", [L("gradient", {"a": "#2b1200", "b": "#6b3a12"}), L("orbit", {"a": "#ff1a1a", "b": "#ffb060"}, {"count": 6, "size": 6, "speed": 5}, blend="add"), sparkle(amount=1)]),
    ("Nutcracker", 16, "#100008", [L("plaid", {"a": "#c8001e", "b": "#0a2a8c"}, {"count": 4, "width": 5, "speed": 2}),
                                   L("rings", {"a": "#ffc21a"}, {"count": 3, "thick": 2, "speed": 3}, blend="add", opacity=0.8)]),
    ("Mistletoe", 16, "#012a0c", [L("gradient", {"a": "#014d18", "b": "#0a7a2a"}), L("bulbs", {"a": "#ffffff", "b": "#ff1a1a", "c": "#ffffff", "d": "#ff1a1a"}, {"every": 6, "twinkle": 5}),
                                  sparkle("#eaffea", "#ffffff", 1)]),
    ("Christmas Eve Sky", 20, "#020418", [L("gradient", {"a": "#04082e", "b": "#12268a"}),
                                          L("confetti", {"a": "#ffffff", "b": "#ffe9a8", "c": "#cfe3ff", "d": "#ffffff"}, {"amount": 4, "speed": 2, "sharp": 7}, blend="add"),
                                          L("comets", {"a": "#ffffff", "b": "#9cc4ff"}, {"count": 1, "path": 0, "turns": 1, "tail": 7, "speed": 3}, blend="add")]),
    ("Advent Candles", 18, "#120014", [L("gradient", {"a": "#3a0a4a", "b": "#7a1a6a"}), L("fill", {"a": "#ffb347"}, {"way": 0, "times": 2, "soft": 6}),
                                       L("sparkle", {"a": "#fff0c8", "b": "#ff8c2a"}, {"amount": 5, "speed": 6, "sharp": 2}, blend="add", opacity=0.6)]),
    ("Sleigh Bells", 12, "#3a0008", [L("gradient", {"a": "#5c0010", "b": "#a00018"}), L("rings", {"a": "#ffd76a"}, {"count": 5, "thick": 3, "way": 0, "speed": 5}),
                                     sparkle("#ffffff", "#ffd76a", 4, sharp=8)]),
    ("Ice Palace", 18, "#000a1e", [L("plasma", {"a": "#bfefff", "b": "#1a5cff"}, {"scale": 3, "speed": 3, "contrast": 4}),
                                   L("helix", {"a": "#ffffff", "b": "#dff6ff"}, {"turns": 3, "width": 3, "speed": 3, "cross": True}, blend="add", opacity=0.8), sparkle("#ffffff", "#ffffff", 3, sharp=8)]),
    ("Gingerbread House", 16, "#2a1206", [L("tricolor", {"a": "#7a4a1c", "b": "#fff4e6", "c": "#a8642a"}, {"way": 0, "repeat": 2, "soft": 1, "speed": 1}),
                                          L("bulbs", {"a": "#ff3a5c", "b": "#3ae07a", "c": "#ffd21a", "d": "#3aa0ff"}, {"every": 7, "twinkle": 2, "march": True})]),
    ("Holly and Ivy", 16, "#02240c", [L("checker", {"a": "#0b7a2a", "b": "#04451a"}, {"count": 8, "rows": 7, "speed": 1}), L("spots", {"a": "#ff1024"}, {"count": 6, "size": 3, "speed": 2}), sparkle(amount=1)]),
    ("Angel Wings", 16, "#0a0a14", [L("wave", {"a": "#fff7e0"}, {"waves": 2, "height": 6, "level": 5, "thick": 6, "speed": 3, "fill": True}, opacity=0.85),
                                    L("sweep", {"a": "#ffd98a"}, {"way": 0, "width": 6, "speed": 3}, blend="add"), sparkle(amount=3)]),
    ("New Year Countdown", 16, "#03031a", [L("gradient", {"a": "#0a0a4a", "b": "#2a0a4a"}), L("fireworks", {"a": "#ffd21a", "b": "#e6e6ff"}, {"bursts": 12, "size": 8, "glitter": 7}, blend="add"),
                                           sparkle("#ffe9a8", "#ffffff", 4),
                                           L("rings", {"a": "#ffd21a"}, {"count": 2, "thick": 3, "speed": 2}, blend="add", opacity=0.7)]),
]

ANY_TIME = [
    ("Ocean Tide", 16, "#01122e", [L("plasma", {"a": "#0a4aa0", "b": "#06d0c0"}, {"scale": 2, "speed": 2, "contrast": 3}),
                                   L("wave", {"a": "#7af0ff"}, {"waves": 2, "height": 5, "level": 6, "thick": 5, "speed": 4}, blend="add")]),
    ("Sunset Boulevard", 20, "#1a0020", [L("gradient", {"a": "#ff5a00", "b": "#5a0aa0"}), L("plasma", {"a": "#ffb000", "b": "#ff2a6a"}, {"scale": 2, "speed": 2, "contrast": 3}, opacity=0.45),
                                         sparkle("#ffe9b0", "#ffffff", 1)]),
    ("Neon Arcade", 12, "#12002a", [L("checker", {"a": "#ff2ad4", "b": "#12002a"}, {"count": 8, "rows": 6, "speed": 4}), L("scanner", {"a": "#2affff"}, {"way": 0, "width": 5, "speed": 6}, blend="add"),
                                    L("rings", {"a": "#ffff2a"}, {"count": 2, "thick": 2, "way": 1, "speed": 5}, blend="add", opacity=0.7)]),
    ("Thunderhead", 20, "#02040c", [L("plasma", {"a": "#0e1a48", "b": "#3a4470"}, {"scale": 2, "speed": 2}), L("rain", {"a": "#6f9cff"}, {"amount": 6, "speed": 7, "length": 5}, blend="add", opacity=0.8),
                                    L("lightning", {"a": "#dfe8ff"}, {"strikes": 3, "reach": 7}, blend="add")]),
    ("Summer Rain", 16, "#062a2a", [L("gradient", {"a": "#0a3a3a", "b": "#0f6a6a"}), L("rain", {"a": "#b8f0ff"}, {"amount": 7, "speed": 6, "length": 6}, blend="add"),
                                    L("ripples", {"a": "#9af0ff"}, {"count": 6, "reach": 4}, blend="add", opacity=0.6)]),
    ("Bonfire Night", 16, "#03020c", [L("gradient", {"a": "#1a0a2a", "b": "#04031a"}), L("fire", {"a": "#ffd27a", "b": "#ff4a00"}, {"height": 3, "speed": 5}),
                                      L("fireworks", {"a": "#ff5a2a", "b": "#3ad0ff"}, {"bursts": 12, "size": 7, "glitter": 6}, blend="add"),
                                      L("fireworks", {"a": "#b6ff3a", "b": "#ffffff"}, {"bursts": 9, "size": 8, "glitter": 5}, blend="add"), sparkle(amount=2)]),
    ("Steady Heart", 12, "#1a0006", [L("heartbeat", {"a": "#ff1a3c"}, {"rate": 5, "low": 2, "spread": 4})]),
    ("Sweetheart", 16, "#2a0010", [L("plasma", {"a": "#ff5c9a", "b": "#b3003c"}, {"scale": 2, "speed": 3}), L("heartbeat", {"a": "#ffffff"}, {"rate": 4, "low": 0, "spread": 5}, blend="add", opacity=0.35),
                                   L("confetti", {"a": "#ffffff", "b": "#ffb3d1", "c": "#ff6aa8", "d": "#ffd9e8"}, {"amount": 3}, blend="add")]),
    ("Pumpkin Patch", 16, "#12041a", [L("zigzag", {"a": "#ff7a00", "b": "#2a0a3a"}, {"count": 4, "teeth": 7, "depth": 7, "speed": 2}),
                                      L("lightning", {"a": "#b46aff"}, {"strikes": 2, "reach": 5}, blend="add", opacity=0.6), sparkle("#ffb000", "#ffe08a", 2)]),
    ("Witching Hour", 18, "#0a0214", [L("plasma", {"a": "#5a0aa0", "b": "#0a6a2a"}, {"scale": 3, "speed": 3, "contrast": 6}),
                                      L("confetti", {"a": "#7aff3a", "b": "#b46aff", "c": "#ff7a00", "d": "#7aff3a"}, {"amount": 2, "speed": 3}, blend="add"),
                                      L("lightning", {"a": "#d9c8ff"}, {"strikes": 1, "reach": 9}, blend="add", opacity=0.5)]),
    ("Birthday Party", 12, "#0a0a1a", [L("bulbs", {}, {"every": 2, "twinkle": 2, "speed": 6, "march": True}), L("confetti", {}, {"amount": 7, "speed": 6}, blend="add"),
                                       L("rings", {"a": "#ffffff"}, {"count": 3, "thick": 2, "speed": 4}, blend="add", opacity=0.4)]),
    ("Disco Floor", 12, "#000000", [L("checker", {"a": "#ffffff", "b": "#000000"}, {"count": 8, "rows": 6, "speed": 3}), L("colorcycle", {}, {"mode": 1, "speed": 5, "spread": 2}, blend="multiply"),
                                    L("spots", {"a": "#ffffff"}, {"count": 8, "size": 4, "speed": 5}, blend="add", opacity=0.5)]),
    ("Gene Splice", 14, "#020a14", [L("helix", {"a": "#00e0ff", "b": "#ff2aa0"}, {"turns": 3, "width": 4, "speed": 4, "cross": True}), sparkle("#ffffff", "#ffffff", 1)]),
    ("Lighthouse", 16, "#020a1e", [L("gradient", {"a": "#020a1e", "b": "#061a3c"}), L("wave", {"a": "#1a6aa0"}, {"waves": 3, "height": 3, "level": 1, "thick": 4, "speed": 3, "fill": True}, opacity=0.8),
                                   L("sweep", {"a": "#fff6d0"}, {"way": 2, "width": 6, "speed": 3}, blend="add")]),
    ("Radar Sweep", 12, "#000a02", [L("gradient", {"a": "#013a10", "b": "#01240a"}), L("rings", {"a": "#12a030"}, {"count": 5, "thick": 3, "way": 2, "speed": 0}),
                                    L("scanner", {"a": "#5aff7a"}, {"way": 1, "width": 5, "speed": 4}, blend="add"),
                                    L("confetti", {"a": "#3aff6a", "b": "#3aff6a", "c": "#b6ffb6", "d": "#3aff6a"}, {"amount": 3, "speed": 3}, blend="add")]),
    ("Molten", 14, "#1a0500", [L("fire", {"a": "#ffe9a0", "b": "#ff3a00"}, {"height": 8, "speed": 4}), L("blobs", {"a": "#ffd21a", "b": "#ff5a00"}, {"count": 6, "size": 5, "speed": 3}, blend="add", opacity=0.6)]),
    ("Deep Sea", 20, "#000a2a", [L("gradient", {"a": "#000a2a", "b": "#005a6a"}), L("blobs", {"a": "#3affd0", "b": "#0a6aa0"}, {"count": 5, "size": 6, "speed": 2}, opacity=0.7),
                                 L("snow", {"a": "#c8fff4"}, {"amount": 3, "speed": 2, "tail": 2, "dir": 1}, blend="add")]),
    ("Wildflower Meadow", 18, "#0a3a0a", [L("gradient", {"a": "#0a5c14", "b": "#6ad03a"}), L("confetti", {"a": "#ff5cb0", "b": "#ffe03a", "c": "#ffffff", "d": "#b06aff"}, {"amount": 6, "speed": 2, "sharp": 2}),
                                          L("wave", {"a": "#d8ff8a"}, {"waves": 3, "height": 2, "level": 8, "thick": 3, "speed": 2}, blend="add", opacity=0.4)]),
    ("Tropical Punch", 14, "#000000", [L("tricolor", {"a": "#ff7a00", "b": "#ff2a7a", "c": "#ffe03a"}, {"way": 0, "repeat": 1, "soft": 8, "speed": 3}), sparkle(amount=2)]),
    ("Polar Lights", 24, "#00030a", [L("plasma", {"a": "#00ff9a", "b": "#5a2aff"}, {"scale": 2, "speed": 2, "contrast": 3}), L("gradient", {"a": "#000000", "b": "#ffffff"}, {"way": 0}, blend="multiply"),
                                     sparkle("#ffffff", "#aaffe0", 1)]),
    ("Carnival", 12, "#000000", [L("stripes", {"a": "#ffd21a", "b": "#b3001b"}, {"count": 5, "twist": 1, "soft": 2, "speed": 3}),
                                 L("bulbs", {"a": "#ffffff", "b": "#2ad4ff", "c": "#ffffff", "d": "#ff2aa0"}, {"every": 4, "twinkle": 4, "speed": 6, "march": True})]),
    ("Honeycomb", 18, "#1a0e00", [L("diamonds", {"a": "#ffb000", "b": "#1a0e00"}, {"count": 7, "rows": 6, "soft": 1, "speed": 1}),
                                  L("sparkle", {"a": "#ffe08a", "b": "#ffffff"}, {"amount": 3, "speed": 3, "sharp": 2}, blend="add", opacity=0.5)]),
    ("Electric Storm", 12, "#02020a", [L("helix", {"a": "#6ab8ff", "b": "#b06aff"}, {"turns": 2, "width": 3, "speed": 7}),
                                       L("chase", {"a": "#ffffff", "b": "#000000"}, {"count": 10, "fill": 2, "speed": 8, "clear": True}, blend="add", opacity=0.7),
                                       L("lightning", {"a": "#dfe8ff"}, {"strikes": 4, "reach": 8}, blend="add")]),
    ("Daybreak", 24, "#0a0a3a", [L("gradient", {"a": "#0a0a3a", "b": "#1a0a4a"}), sparkle("#ffffff", "#cfe0ff", 2), L("fill", {"a": "#ff8a2a"}, {"way": 0, "times": 1, "soft": 9}),
                                 L("fill", {"a": "#ffe9a0"}, {"way": 0, "times": 1, "soft": 9}, opacity=0.6, start=0.18, end=0.82, fade=0.2)]),
    ("Starfield", 24, "#01020c", [L("plasma", {"a": "#04082e", "b": "#1a1260"}, {"scale": 2, "speed": 1}),
                                  L("confetti", {"a": "#ffffff", "b": "#cfe0ff", "c": "#fff1c8", "d": "#ffffff"}, {"amount": 9, "speed": 2, "sharp": 4}),
                                  L("comets", {"a": "#ffffff", "b": "#6a9cff"}, {"count": 1, "path": 0, "turns": 1, "tail": 5, "speed": 2}, blend="add")]),
    ("Rainbow Rings", 12, "#000000", [L("rainbow", {}, {"spread": 1, "tilt": 1, "speed": 3}), L("rings", {"a": "#ffffff"}, {"count": 4, "thick": 2, "way": 0, "speed": 5}, blend="add", opacity=0.8)]),
    ("Red White and Blue", 14, "#000000", [L("tricolor", {"a": "#c8001e", "b": "#ffffff", "c": "#0a2aa0"}, {"way": 0, "repeat": 1, "soft": 2, "speed": 2}), sparkle(amount=2)]),
    ("Emerald Isle", 18, "#011a08", [L("plasma", {"a": "#00a03a", "b": "#0a5c1a"}, {"scale": 3, "speed": 2}), sparkle("#ffd76a", "#ffffff", 4, speed=4),
                                     L("rings", {"a": "#b6ff9a"}, {"count": 2, "thick": 3, "speed": 2}, blend="add", opacity=0.35)]),
    ("Easter Pastels", 16, "#101010", [L("bands", {"a": "#ffd1e8", "b": "#c8f0ff"}, {"count": 3, "way": 0, "soft": 8, "speed": 2}),
                                       L("confetti", {"a": "#fff3a0", "b": "#c8ffd4", "c": "#e0c8ff", "d": "#ffffff"}, {"amount": 5, "speed": 3, "sharp": 3})]),
    ("Autumn Leaves", 18, "#1a0a00", [L("gradient", {"a": "#3a1400", "b": "#8a3a00"}), L("snow", {"a": "#ff9a2a"}, {"amount": 6, "speed": 3, "tail": 4, "dir": 0}),
                                      L("snow", {"a": "#d43a0a"}, {"amount": 4, "speed": 2, "tail": 5, "dir": 0}), sparkle("#ffd27a", "#ffffff", 1)]),
]


def write(name, seconds, base, layers):
    composition = {"name": name, "shape": "cone", "seconds": seconds, "base": base, "layers": layers}
    script = ("// %s\n// Made with the Effect Wizard in LED Studio. Open it there to change it.\n"
              "var composition = %s;\nvar settings = Compose.settings(composition);\n"
              "var createAnimation = function (settings) { return Compose.animation(composition, settings); };\n"
              % (name, json.dumps(composition, separators=(",", ":"))))
    with open(os.path.join(STUDIO, "my-effects", name + ".js"), "w", encoding="utf-8", newline="\n") as f:
        f.write(script)


assert len(CHRISTMAS) == 15 and len(ANY_TIME) == 30
existing = {n[:-3].lower() for n in os.listdir(os.path.join(STUDIO, "my-effects")) if n.endswith(".js")}
with open(os.path.join(STUDIO, "categories-default.json"), encoding="utf-8") as f:
    suggested = json.load(f)
made = 0
for group, category in ((CHRISTMAS, "Christmas"), (ANY_TIME, "Any time")):
    for name, seconds, base, layers in group:
        write(name, seconds, base, layers)
        suggested["effects"][name] = [category]
        made += name.lower() not in existing
# "later": presets that came after the first version. A server that already has its own categories file puts each
# of these into its suggested category once (see categories() in server.py).
suggested["later"] = sorted(set(suggested.get("later", [])) | {name for name, _, _, _ in CHRISTMAS + ANY_TIME}, key=str.lower)
suggested["effects"] = dict(sorted(suggested["effects"].items(), key=lambda kv: kv[0].lower()))
with open(os.path.join(STUDIO, "categories-default.json"), "w", encoding="utf-8", newline="\n") as f:
    json.dump(suggested, f, indent=1)
    f.write("\n")
print("presets written: %d (%d new)" % (len(CHRISTMAS) + len(ANY_TIME), made))
