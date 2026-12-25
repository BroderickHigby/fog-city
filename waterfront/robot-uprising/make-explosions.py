"""Makes the pictures of an explosion: a small simulation of burning gas (hot fuel that burns, swells, rises, cools to
smoke), drawn from the side frame by frame into one sheet. Run once by hand; the game only shows the sheet (explosions.js).
  python make-explosions.py KIND OUT_DIR [CELLS]     KIND: ball, tower or burst
Needs numpy, scipy, numba, pillow. Each pixel holds, all multiplied by the cover: red the heat (0 smoke, 1 white hot),
green the light of the sky on it, blue the cover itself."""
import sys, os, time, numpy as np
from numba import njit, prange, set_num_threads
from scipy.fft import dctn, idctn
from scipy.ndimage import gaussian_filter, zoom
from PIL import Image

KIND, OUT = sys.argv[1], sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 144
K = {  # lobes: how many, how fast, how steep; fuel: the ball's radius (m); rise
  'ball':  dict(seed=5,  lobes=9,  fast=7.5, low=-.15, high=1.3, r=.53, tall=1.25, buoy=11.),
  'tower': dict(seed=12, lobes=6,  fast=8.5, low=.7,   high=1.5, r=.50, tall=1.25, buoy=15.),
  'burst': dict(seed=31, lobes=14, fast=11., low=-.05, high=.8,  r=.50, tall=1.25, buoy=9., wide=9.6),
}[KIND]
WIDE = K.get('wide', 7.0)                # m across (the sheet's cell); as high as TALL. As in explosions.js, ROOM: nothing may reach the box's side, or the fire ends in a straight line
N = round(N * WIDE / 7.0)                # (the same fineness in a wider box)
dx = WIDE / N; NX = NY = N; NZ = int(N * K['tall']); f32 = np.float32
CONF, SWELL = .26, 3.0
STEP = 1 / 60; TIME = 2.7; FRAMES = 48; CELL = 256; ACROSS = 8
rng = np.random.default_rng(K['seed'])

@njit(parallel=True, fastmath=True, cache=True)
def sample(q, px, py, pz, out):
    nx, ny, nz = q.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x = min(max(px[i, j, k], 0.), nx - 1.001); y = min(max(py[i, j, k], 0.), ny - 1.001); z = min(max(pz[i, j, k], 0.), nz - 1.001)
                a = int(x); b = int(y); c = int(z); u = x - a; v = y - b; w = z - c
                out[i, j, k] = ((q[a,b,c]*(1-w)+q[a,b,c+1]*w)*(1-v)+(q[a,b+1,c]*(1-w)+q[a,b+1,c+1]*w)*v)*(1-u)+((q[a+1,b,c]*(1-w)+q[a+1,b,c+1]*w)*(1-v)+(q[a+1,b+1,c]*(1-w)+q[a+1,b+1,c+1]*w)*v)*u
@njit(parallel=True, fastmath=True, cache=True)
def limit(out, q, px, py, pz):
    """(no new highs or lows: the sharpened step stays inside its neighbors)"""
    nx, ny, nz = q.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                a = int(min(max(px[i, j, k], 0.), nx - 1.001)); b = int(min(max(py[i, j, k], 0.), ny - 1.001)); c = int(min(max(pz[i, j, k], 0.), nz - 1.001))
                lo = 1e9; hi = -1e9
                for s in range(2):
                    for t in range(2):
                        for r in range(2):
                            e = q[a+s, b+t, c+r]; lo = min(lo, e); hi = max(hi, e)
                out[i, j, k] = min(max(out[i, j, k], lo), hi)
@njit(parallel=True, fastmath=True, cache=True)
def back(u, v, w, h, px, py, pz):
    for i in prange(u.shape[0]):
        for j in range(u.shape[1]):
            for k in range(u.shape[2]):
                px[i,j,k] = i - h*u[i,j,k]; py[i,j,k] = j - h*v[i,j,k]; pz[i,j,k] = k - h*w[i,j,k]
def grad(q, ax): return np.gradient(q, dx, axis=ax).astype(f32)

shape = (NX, NY, NZ); new = lambda: np.zeros(shape, f32)
X, Y, Z = np.meshgrid((np.arange(NX) - NX/2 + .5)*dx, (np.arange(NY) - NY/2 + .5)*dx, (np.arange(NZ) + .5)*dx, indexing='ij'); X, Y, Z = X.astype(f32), Y.astype(f32), Z.astype(f32)
def noise(scale, seed):
    r = np.random.default_rng(seed); c = [max(3, int(n*dx/scale) + 2) for n in shape]
    g = zoom(r.standard_normal(c).astype(f32), [n/m for n, m in zip(shape, c)], order=3, mode='nearest')[:NX, :NY, :NZ]
    return g / g.std()
rough = noise(.5, 1) * .5 + noise(.22, 2) * .3 + noise(.11, 3) * .2
MID = 1.05
R = np.sqrt(X*X + Y*Y + (Z - MID)**2) + 1e-3
F = np.clip((K['r'] * (1 + .22*rough) - R) / .08, 0, 1).astype(f32) * (1 + .25*rough); T = F * .9; S = new()
# the first throw: out from the middle, much faster along a few lines
U, V, W = [c / R * 3.2 * np.clip(1.5 - R/K['r'], 0, 1) for c in (X, Y, Z - MID)]
for i in range(K['lobes']):
    a = i*2.39996 + rng.uniform(0, .9); e = rng.uniform(K['low'], K['high']); s = K['fast'] * rng.uniform(.55, 1.15)
    d = np.array([np.cos(a)*np.cos(e), np.sin(a)*np.cos(e), np.sin(e)], f32)
    along = X*d[0] + Y*d[1] + (Z-MID)*d[2]; off = np.sqrt(np.maximum(0, R*R - along*along)); m = (np.exp(-(off/.20)**2) * np.clip(along/.25, 0, 1) * (along < 1.05)).astype(f32)
    U += d[0]*s*m; V += d[1]*s*m; W += d[2]*s*m; F = np.maximum(F, m * (along < .95) * rng.uniform(.5, 1.)); T = np.maximum(T, F*.9)
# (never smooth: the gas starts in a tumble, large and small)
for scale, much in ((.9, 1.5), (.42, 1.9), (.2, 1.5)):
    a, b, c = [noise(scale, K['seed']*10 + n + int(scale*100)) for n in range(3)]; m = np.clip(1.5 - R, 0, 1) * much * scale
    U += m*(np.gradient(c, dx, axis=1) - np.gradient(b, dx, axis=2)) * .32; V += m*(np.gradient(a, dx, axis=2) - np.gradient(c, dx, axis=0)) * .32; W += m*(np.gradient(b, dx, axis=0) - np.gradient(a, dx, axis=1)) * .32
F = F.astype(f32); T = T.astype(f32); U, V, W = U.astype(f32), V.astype(f32), W.astype(f32)
wave = sum((2 - 2*np.cos(np.pi*np.arange(n)/n)).reshape([-1 if a == b else 1 for b in range(3)]) / dx**2 for a, n in enumerate(shape)).astype(f32); wave[0,0,0] = 1
px, py, pz, t1, t2 = new(), new(), new(), new(), new()
def carry(q, sharp):
    out = np.empty_like(q); sample(q, px, py, pz, out)
    if not sharp: return out
    sample(out, 2*GI - px, 2*GJ - py, 2*GK - pz, t2)         # MacCormack: there and back, and half of the error taken off
    out += .5*(q - t2); limit(out, q, px, py, pz); return out
GI, GJ, GK = [g.astype(f32) for g in np.meshgrid(np.arange(NX), np.arange(NY), np.arange(NZ), indexing='ij')]
edge = np.clip(np.minimum(np.minimum(WIDE/2 - abs(X), WIDE/2 - abs(Y)), NZ*dx - Z) / .4, 0, 1).astype(f32)

GUST = [noise(.55, 70+n)*.6 + noise(.26, 80+n)*.4 for n in range(3)]
def step(t):
    global U, V, W, T, S, F
    back(U, V, W, STEP/dx, px, py, pz); u, v, w = carry(U, True), carry(V, True), carry(W, True); T, S, F = carry(T, True), carry(S, True), carry(F, True)
    burn = np.minimum(F, STEP * (5.5 + 5*T) * (F > .002) * np.clip(F*3, .25, 1)); F -= burn
    T += burn * 2.0; S += burn * 1.9
    T -= STEP * (.55*T + 1.05*T**3) ; np.clip(T, 0, 2.2, T); S *= 1 - STEP*(.22 + .25*max(0, t - 1.2))
    # swirls kept alive (vorticity confinement), and heat that lifts
    ox, oy, oz = grad(w,1)-grad(v,2), grad(u,2)-grad(w,0), grad(v,0)-grad(u,1); o = np.sqrt(ox*ox+oy*oy+oz*oz); gx, gy, gz = grad(o,0), grad(o,1), grad(o,2); l = np.sqrt(gx*gx+gy*gy+gz*gz) + 1e-3
    gx/=l; gy/=l; gz/=l; c = CONF*dx * np.clip(T*2 + S, 0, 1) * 1.0
    u += c*(gy*oz-gz*oy); v += c*(gz*ox-gx*oz); w += c*(gx*oy-gy*ox)
    w += STEP * (K['buoy']*np.minimum(T, 1.3) - .5*S + .8*np.minimum(S, 1.))
    drag = 1 - STEP*.35; u *= drag*edge; v *= drag*edge; w *= drag*edge
    n = int(t*7) % 3; g = np.clip(T*1.6, 0, 1) * STEP * 9  # (and it is torn as it burns)
    u += g*GUST[n]; v += g*GUST[(n+1) % 3]; w += g*GUST[(n+2) % 3]*.6
    u += STEP * .5 * np.clip(Z/3, 0, 1) * np.clip(S, 0, 1)
    div = grad(u,0)+grad(v,1)+grad(w,2) - burn*SWELL/STEP
    p = idctn(dctn(div, type=2, workers=4, overwrite_x=True) / -wave, type=2, workers=4, overwrite_x=True).astype(f32)
    u -= grad(p,0); v -= grad(p,1); w -= grad(p,2); 
    u, v, w = [.94*q + .06*gaussian_filter(q, .8, truncate=2.) for q in (u, v, w)]; w[:,:,0] = np.maximum(0, w[:,:,0]); U, V, W = u, v, w
    fade = 1 - (1-edge)*.2; T *= fade; S *= fade; F *= fade

def picture():
    """From the side (along y): heat, sky light and cover, each times the cover."""
    dens = np.maximum(0, S)*3.4 + np.clip(T - .12, 0, 1)*3.0
    light = np.ones((NX, NY), f32); lit = np.empty(shape, f32)
    for k in range(NZ - 1, -1, -1):   # (the sun from above, a little from the left)
        lit[:, :, k] = light; light = light * np.exp(-dens[:, :, k]*dx*1.5); light = .62*light + .38*np.roll(light, 1, 0); light = light*.985 + .015
    tau = dens*dx; through = np.exp(-np.cumsum(tau, 1) + tau); a = (1 - np.exp(-tau))*through
    cover = a.sum(1); heat = (a*np.clip(T, 0, 1.6)/1.6).sum(1); sky = (a*lit).sum(1)
    out = np.stack([heat, sky, cover], -1)[:, ::-1].transpose(1, 0, 2)
    im = np.stack([zoom(out[..., c], (CELL/out.shape[0], CELL/out.shape[1]), order=3) for c in range(3)], -1)
    im = np.clip(im, 0, 1); im[:2] = im[:, :2] = im[:, -2:] = 0; return im   # (a clear rim: no cell runs into the next)

# (more pictures at the start, when all happens at once)
when = [TIME * (i/(FRAMES-1))**1.75 + .017 for i in range(FRAMES)]
sheet = np.zeros((CELL*(FRAMES//ACROSS), CELL*ACROSS, 3), f32); t = 0.; i = 0; t0 = time.time(); os.makedirs(OUT, exist_ok=True)
while i < FRAMES:
    step(t); t += STEP
    while i < FRAMES and when[i] <= t + 1e-6:
        r, c = divmod(i, ACROSS); sheet[r*CELL:(r+1)*CELL, c*CELL:(c+1)*CELL] = picture(); i += 1
        print(i, round(t, 3), 'T', round(float(T.max()), 2), 'S', round(float(S.max()), 2), 'cover', round(float(sheet[r*CELL:(r+1)*CELL, c*CELL:(c+1)*CELL, 2].mean()), 3), round(time.time()-t0), 's', flush=True)
        np.save(f'{OUT}/{KIND}.npy', sheet)
Image.fromarray((sheet**(1/1.0)*255 + .5).astype(np.uint8)).save(f'{OUT}/{KIND}.png')
# (nothing may touch a side of the box while it burns: the game would show a straight line there. The smoke of the last
# second may: explosions.js lets it end in its own billows)
sides = max(float(sheet[i//ACROSS*CELL:(i//ACROSS+1)*CELL, i%ACROSS*CELL + x, 2].max()) for i in range(36) for x in (6, CELL-7))
print('most cover at the sides', round(sides, 3)); assert sides < .06, 'make the box wider: wide in K, and ROOM in explosions.js'
