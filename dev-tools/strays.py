import json, math, sys
L = json.load(open(sys.argv[1])); c = L['coords']
P = [c[i:i + 3] for i in range(0, len(c), 3)]
cm = float(sys.argv[2]) if len(sys.argv) > 2 else 30
MAXRUN = 6
for a, n in L['strings']:
    d = [math.dist(P[i], P[i + 1]) for i in range(a, a + n - 1)]
    u = sorted(d)[len(d) // 2]
    T = cm / 8 * u
    runs, start = [], 0
    for k in range(n - 1):
        if d[k] > u + T:
            runs.append((start, k)); start = k + 1
    runs.append((start, n - 1))
    for ri, (s, e) in enumerate(runs):
        ln = e - s + 1
        prev = runs[ri - 1] if ri > 0 else None
        nxt = runs[ri + 1] if ri + 1 < len(runs) else None
        if len(runs) == 1 or ln > MAXRUN: continue
        if (prev and prev[1] - prev[0] + 1 <= ln) or (nxt and nxt[1] - nxt[0] + 1 <= ln):
            print('  string', a, 'run', a + s, a + e, 'ambiguous'); continue
        if prev and nxt:
            A, B = a + prev[1], a + nxt[0]
            ok = math.dist(P[A], P[B]) <= (B - A) * u + T
        else:
            ok = True
        far = max(min(math.dist(P[a + i], P[a + prev[1]]) if prev else 9e9, math.dist(P[a + i], P[a + nxt[0]]) if nxt else 9e9) for i in range(s, e + 1))
        print('  string', a, 'leds', a + s, '-', a + e, 'len', ln, 'fixable' if ok else 'NOT consistent', 'out by ~%d cm' % (far / u * 8), [round(v, 2) for v in P[a + s]])
