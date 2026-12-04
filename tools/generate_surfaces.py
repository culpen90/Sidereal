"""Bake the original albedo and ring maps used by the observatory.

Usage: python tools/generate_surfaces.py PATH_TO_ne_110m_land.geojson
Requires NumPy, SciPy and Pillow. The Earth coastlines come from the public
domain Natural Earth 1:110m land layer (naturalearthdata.com).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates, gaussian_filter

OUT = Path(__file__).resolve().parents[1] / 'app/src/main/assets/surfaces'
OUT.mkdir(parents=True, exist_ok=True)
W, H = 1536, 768
rng = np.random.default_rng(49207)
y, x = np.mgrid[0:H, 0:W]
u, v = x / W, y / H
latitude = (0.5 - v) * np.pi
longitude = (u - 0.5) * 2 * np.pi


def noise(nx, ny, uu=u, vv=v):
    """Bicubic, longitudinally periodic noise with mirrored polar caps."""
    source = rng.normal(size=(ny + 3, nx))
    return map_coordinates(source, (np.clip(vv, 0, 1) * ny + 1, uu * nx), order=3, mode='grid-wrap')


def rgb(values, stops, colors):
    return np.stack([np.interp(values, stops, np.array(colors)[:, c]) for c in range(3)], axis=-1)


def save(name, image):
    Image.fromarray(np.uint8(np.clip(image, 0, 255))).save(OUT / (name + '.jpg'), quality=91, subsampling=0, optimize=True)


def bands(name, stops, colors, turbulence, strength):
    warp = noise(10, 21) * turbulence + noise(32, 35) * turbulence * .27
    phi = latitude + warp
    swirls = noise(55, 240, u + noise(8, 11) * .016, v + warp * .5)
    grain = (noise(28, 180) * 1.4 + noise(66, 380) + rng.normal(size=u.shape) * .7)
    fine = (np.sin(phi * 133 + .38 * np.sin(phi * 19)) * 1.4 + np.sin(phi * 241) * .72)
    albedo = rgb(phi, stops, colors)
    albedo += (swirls * 1.3 + fine + grain)[:, :, None] * strength
    if name == 'jupiter':
        # An anticyclone embedded within the southern cloud belts.
        dx = np.angle(np.exp(1j * (longitude - .05))) / .24
        dy = (latitude + .365) / .075
        radius = np.hypot(dx, dy)
        spiral = np.sin(radius * 24 - 1.8 * np.arctan2(dy, dx) + noise(101, 81) * .44)
        alpha = np.clip((1.2 - radius) * 4.3, 0, 1)
        storm = np.array([188, 108, 78]) + spiral[:, :, None] * 9 + np.minimum(radius, 1.3)[:, :, None] * 23
        albedo = albedo * (1 - alpha[:, :, None]) + storm * alpha[:, :, None]
    save(name, albedo)


bands('saturn',
      [-1.58, -1.19, -.93, -.81, -.68, -.57, -.46, -.39, -.26, -.13, -.04, .07, .20, .28, .34, .45, .58, .67, .77, .85, .99, 1.2, 1.58],
      [[131,133,121],[158,151,126],[176,160,134],[158,143,119],[181,159,122],[190,165,131],[180,155,123],[202,180,143],[215,189,151],[219,199,165],[229,211,173],[236,218,183],[228,209,169],[213,189,150],[183,161,133],[192,167,131],[204,182,146],[183,163,132],[168,155,132],[192,178,149],[176,169,145],[171,164,138],[132,139,124]],
      .0021, .79)
bands('jupiter',
      [-1.58,-1.12,-.90,-.68,-.58,-.48,-.37,-.31,-.24,-.16,-.11,.02,.12,.20,.28,.36,.44,.54,.65,.78,1.03,1.58],
      [[104,99,94],[160,146,132],[185,170,150],[168,148,128],[213,194,162],[166,136,111],[193,166,139],[165,122,100],[174,126,100],[211,185,149],[233,214,176],[231,213,185],[220,193,159],[156,105,84],[183,136,112],[203,175,146],[220,201,172],[166,141,121],[199,186,159],[161,147,131],[160,149,139],[106,103,102]], .018, 2.5)

bands('neptune', [-1.6,-.7,-.36,-.2,.05,.17,.31,.72,1.6],
      [[36,64,135],[45,91,177],[65,111,193],[53,84,169],[76,126,202],[68,112,188],[78,122,198],[53,94,178],[49,75,137]],.014,1.1)
bands('uranus', [-1.6,-.74,-.25,.10,.66,1.6], [[132,184,184],[148,202,206],[167,219,218],[168,220,219],[155,213,211],[176,219,220]],.012,.50)

warp = noise(9, 13) * .017
coarse = noise(14, 20, u + .07 * np.sin(3.6 * latitude), v + warp)
streaks = noise(39, 97, u + noise(8, 14) * .025, v + warp + .045 * np.sin(2 * longitude + 3 * latitude))
save('venus', rgb(coarse * .51 + streaks * .27 + noise(95, 180) * .08, [-2,-.5,.15,1.7],
                  [[152,112,65],[208,164,104],[231,198,139],[246,224,177]]))

# Airless bodies use a diffuse height field with crater bowls, ejecta and raised rims.
def rocky(name, dark, bright, craters, variation):
    terrain = noise(10, 7) * .46 + noise(28, 22) * .24 + noise(75, 55) * .14
    height = noise(48, 33) * .25 + noise(122, 79) * .16 + noise(270, 184) * .1
    for _ in range(craters):
        cy = rng.integers(H)
        cx = rng.integers(W)
        ry = min(55, 2.4 + rng.pareto(1.32) * 2.8)
        rx = ry / max(.24, np.cos(latitude[cy, 0]))
        ys = np.arange(max(0, int(cy - 1.65 * ry)), min(H, int(cy + 1.65 * ry + 1)))
        xs = np.arange(int(cx - 1.65 * rx), int(cx + 1.65 * rx + 1))
        radius = np.hypot((ys[:, None] - cy) / ry, (xs[None, :] - cx) / rx)
        patch = np.ix_(ys, xs % W)
        height[patch] += (np.exp(-((radius - 1) / .14)**2) * .52 - np.maximum(1 - radius**2, 0)) * np.sqrt(ry)
        terrain[patch] += np.exp(-((radius - 1) / .21)**2) * .19 - np.maximum(1 - radius, 0) * .12
    shaded = np.gradient(height, axis=1) * -.52 - np.gradient(height, axis=0) * .35
    result = rgb(terrain, [-1.5, 1.5], [dark, bright]) + (shaded * variation + rng.normal(size=u.shape) * 2.2)[:, :, None]
    if name == 'mars':
        caps = np.clip((np.abs(latitude) - 1.31 + noise(22, 29) * .023) * 14, 0, 1)
        result = result * (1 - caps[:, :, None]) + np.array([226, 216, 205]) * caps[:, :, None]
    save(name, result)


rocky('mercury', [74,69,64], [181,174,155], 2600, 32)
rocky('moon', [63,64,65], [192,189,177], 3200, 38)
rocky('mars', [119,70,51], [212,143,95], 1100, 20)
rocky('stone', [70,67,65], [176,169,153], 1700, 35)

granule = noise(400, 200) * .49 + noise(160, 85) * .29 + noise(48, 26) * .22
save('star', rgb(granule, [-1.6,-.7,.2,1.7], [[205,128,46],[237,161,64],[255,191,88],[255,216,126]]))

land = Image.new('L', (W, H))
draw = ImageDraw.Draw(land)
with open(sys.argv[1]) as source:
    for feature in json.load(source)['features']:
        geom = feature['geometry']
        polygons = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
        for polygon in polygons:
            for i, ring in enumerate(polygon):
                draw.polygon([((lon + 180) / 360 * W, (90 - lat) / 180 * H) for lon, lat in ring], fill=255 if i == 0 else 0)
mask = np.array(land) / 255
moisture = noise(32, 16) * .23 + noise(86, 49) * .12
desert = np.clip(np.cos((np.abs(latitude) - .44) * 7.6) * .68 + .05 + moisture, 0, 1)
# Sahara, Arabian Peninsula, central Australia and Central Asia.
def desert_basin(lon, lat, length, breadth):
    return np.exp(-(((longitude-lon)/length)**4 + ((latitude-lat)/breadth)**4))

sahara = desert_basin(.23, .43, .53, .18)
arabia = desert_basin(.78, .42, .20, .17)
australia = desert_basin(2.34, -.44, .18, .16)
desert = np.maximum(desert * .74, np.maximum.reduce([sahara, arabia, australia]) * (.86 + moisture*.17))
land_rgb = rgb(desert, [0,.35,.72,1], [[64,89,63],[96,110,78],[166,148,102],[199,173,126]])
land_rgb += (noise(112, 96) * 8 + noise(290, 160) * 4)[:, :, None]
ocean_rgb = rgb(noise(26, 18) * .24 + gaussian_filter(mask, 5) * 1.65, [-1, 0,.52, 1],
                [[17,43,76],[26,60,95],[29,84,114],[54,119,137]])
earth = ocean_rgb * (1-mask[:, :, None]) + land_rgb * mask[:, :, None]
ice = np.clip((np.abs(latitude) - 1.20 + noise(19, 13) * .027) * 4.9 + mask * .22, 0, 1)
ice = np.where(latitude > 1.24, ice * .82, ice)
earth = earth * (1 - ice[:, :, None]) + np.array([214,225,219]) * ice[:, :, None]
cloud_warp = noise(15, 10) * .03
cloud = noise(25, 29, u + .051 * np.sin(latitude * 9), v + cloud_warp)
cloud += noise(79, 90, u + noise(18, 20) * .009, v + cloud_warp) * .44 + noise(160, 125) * .22
cloud = np.clip((cloud - .20) * .64, 0, .9)
earth = earth * (1-cloud[:, :, None]) + np.array([236,242,239]) * cloud[:, :, None]
save('earth', earth)

# Radial transmittance structure: C, B, Cassini division and A ring.
r = np.linspace(1.23, 2.30, 2048)
stops = [1.23,1.24,1.29,1.39,1.49,1.52,1.53,1.61,1.69,1.80,1.90,1.949,1.955,1.99,2.025,2.03,2.10,2.17,2.21,2.216,2.222,2.27,2.28,2.30]
opacity = np.interp(r, stops, [0,.10,.18,.28,.32,.33,.76,.87,.91,.96,.99,.98,.065,.12,.18,.84,.83,.80,.66,.23,.76,.76,.68,0])
lightness = np.interp(r,stops,[.44,.55,.46,.50,.55,.53,.83,.84,.91,.99,.98,1,.50,.44,.55,.82,.83,.78,.71,.60,.77,.76,.60,.48])
phase = np.cumsum(1 + .35 * np.sin(r * 104) + .31 * np.sin(r * 29))
ribs = .029*np.sin(phase*.52) + .032*np.sin(phase*.125) + .026*np.sin(phase*.255) + .017*np.cos(r*71)
lightness += ribs + rng.normal(0,.009,len(r))
opacity = np.clip(opacity + ribs*.65, 0, 1)
ring = np.concatenate([lightness[:,None]*np.array([[218,202,173]]), (opacity*255)[:,None]], axis=1)
Image.fromarray(np.uint8(np.clip(np.tile(ring[None,:,:], (4,1,1)),0,255))).save(OUT/'rings.png')


# Large-scale original terrain types for the Galilean satellites.
fault_warp = .043*noise(9, 9) + .013*noise(30, 20)
faults = np.zeros_like(u)
for i in range(8):
    line = longitude * (1 + i % 3) + latitude * (3.7 + .88*i)
    line += .74 * np.sin(longitude*2 - latitude*i*.52 + 3*i) + fault_warp*i + i*2.04
    faults = np.maximum(faults, np.exp(-(np.sin(line)/(.011+i*.001))**2))
ice_texture = noise(21, 14)*.35 + noise(67, 44)*.22 + noise(160, 90)*.14
europa = rgb(ice_texture, [-1.6, -.41, .33, 1.54], [[127,98,78],[174,148,119],[200,186,157],[221,211,186]])
europa -= faults[:,:,None] * np.array([35,47,44])
save('europa', europa)

sulfur = noise(25, 17)*.64 + noise(64, 52)*.21 + noise(140, 80)*.14
io = rgb(sulfur, [-2, -.9, -.3, .17, .76, 2], [[128,113,66],[176,144,70],[201,173,96],[222,194,116],[235,215,151],[218,202,156]])
pits = np.clip((noise(81, 42) - 1.36)*2.4, 0, 1)
io *= (1 - .64*pits[:,:,None])
save('io', io)
rocky('ganymede', [67,61,55], [190,180,155], 2100, 24)
rocky('callisto', [59,53,49], [151,139,127], 4700, 43)

# Raster portraits let a long catalog scroll without keeping every full map in GPU memory.
thumb_dir = OUT / 'portraits'
thumb_dir.mkdir(exist_ok=True)
size = 256
yy, xx = np.mgrid[0:size, 0:size]
sun = np.array([-.761,.425,.491])
for file in OUT.glob('*.jpg'):
    planet = file.stem
    ringed = planet == 'saturn'
    radius = size*(.226 if ringed else .445)
    px, py = (xx+.5-size*.5)/radius, (size*.5-yy-.5)/radius
    tilt = .305 if ringed else .18
    roll = .26 if ringed else -.28 if planet == 'earth' else 1.24 if planet == 'uranus' else .10
    flat = .902 if ringed else .935 if planet=='jupiter' else .972 if planet in ['uranus','neptune'] else 1
    ct, st, cr, sr = np.cos(tilt), np.sin(tilt), np.cos(roll), np.sin(roll)
    X, Y = cr*px+sr*py, -sr*px+cr*py
    fy = 1/flat**2
    a, b = st**2*fy+ct**2, Y*ct*st*(fy-1)
    disc = b*b - a*(X**2+Y**2*(ct**2*fy+st**2)-1)
    z_hit = (-b+np.sqrt(np.maximum(disc,0)))/a
    ly0 = -sr*sun[0]+cr*sun[1]
    lx, ly, lz = cr*sun[0]+sr*sun[1], ct*ly0+st*sun[2], -st*ly0+ct*sun[2]
    sy, sz = ct*Y+st*z_hit, -st*Y+ct*z_hit
    normal = np.sqrt(X**2+(sy*fy)**2+sz**2)
    cosine = (X*lx+sy*fy*ly+sz*lz)/normal
    facing = np.maximum(0,(sy*fy*st+sz*ct)/normal)
    shade = (.72+.34*facing**.52 if planet=='star' else .081+.959*np.maximum(cosine,0)**.70+.025*facing**.65)
    tex = np.array(Image.open(file))
    coords_x = (.5+np.arctan2(X,sz)/(2*np.pi)) % 1
    coords_y = (.5-np.arcsin(np.clip(sy/flat,-1,1))/np.pi)
    alpha = (disc>=0).astype(float)
    if ringed:
        dist = -sy/ly
        crossing = np.hypot(X+dist*lx,sz+dist*lz)
        shadow = np.interp(crossing,r,ring[:,3],left=0,right=0) / 255 * (dist>0)
        shade *= 1-.84*shadow
    color = tex[np.minimum(tex.shape[0]-1,(coords_y*tex.shape[0]).astype(int)),(coords_x*tex.shape[1]).astype(int)]*shade[:,:,None]*alpha[:,:,None]
    if ringed:
        plane_z = -ct*Y/st
        ring_z = -st*Y+ct*plane_z
        radius_at_plane = np.hypot(X,ring_z)
        ring_alpha = np.interp(radius_at_plane,r,ring[:,3],left=0,right=0)/255
        ring_alpha *= (disc<0) | (plane_z>z_hit)
        shadow_b = X*lx+ring_z*lz
        is_shadowed = (shadow_b<0) & (shadow_b**2 > (lx*lx+ly*ly*fy+lz*lz)*(radius_at_plane**2-1))
        illumination = (.79+.15*abs(ly))*(1-.84*is_shadowed)
        ring_rgb = np.stack([np.interp(radius_at_plane,r,ring[:,i]) for i in range(3)],axis=-1)
        color = color*(1-ring_alpha[:,:,None]) + ring_rgb*illumination[:,:,None]*ring_alpha[:,:,None]
        alpha = ring_alpha + alpha*(1-ring_alpha)
    rgb = np.divide(color,np.maximum(1e-12,alpha)[:,:,None])
    rgba = np.concatenate([rgb,alpha[:,:,None]*255],axis=-1)
    Image.fromarray(np.uint8(np.clip(rgba,0,255))).resize((112,112), Image.Resampling.LANCZOS).save(thumb_dir/(planet+'.png'), optimize=True)
