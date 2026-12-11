# يولّد نموذجًا ثلاثي الأبعاد توضيحيًا (GLB) لحذاء نَسَق الكلاسيكي — من إنتاج المشروع.
import sys, numpy as np, trimesh
from shapely.geometry import Polygon

def bez(p0, p1, p2, n=10):
    t = np.linspace(0, 1, n)[:, None]
    return ((1-t)**2*np.array(p0) + 2*(1-t)*t*np.array(p1) + t**2*np.array(p2)).tolist()

def flipy(pts):  # إحداثيات SVG -> نظام Y للأعلى، وتصغير
    return [((x-520)/400.0, (600-y)/400.0) for x, y in pts]

upper = [(140,514),(136,404)] + bez((136,404),(138,352),(178,334)) + [(250,320)] + bez((250,320),(300,318),(334,300)) \
      + [(352,244)] + bez((352,244),(384,230),(412,250)) + [(440,274)] + bez((440,274),(520,304),(600,350)) \
      + bez((600,350),(700,400),(800,418)) + bez((800,418),(882,434),(898,482)) + [(896,514)]
sole = [(126,574),(862,574)] + bez((862,574),(904,574),(902,540)) + [(898,512),(134,512)] + bez((134,512),(104,516),(108,546)) + [(126,574)]

def extrude(pts, depth, taper, color):
    poly = Polygon(flipy(pts)).buffer(0)
    m = trimesh.creation.extrude_polygon(poly, depth)
    m.apply_translation([0, 0, -depth/2])
    v = m.vertices.copy(); ymin, ymax = v[:,1].min(), v[:,1].max()
    v[:,2] *= 1 - taper*((v[:,1]-ymin)/(ymax-ymin+1e-9))**1.4
    # تدوير مقدمة الحذاء: تضييق طرفي X
    xn = (v[:,0]-v[:,0].min())/(np.ptp(v[:,0])+1e-9)
    v[:,2] *= 0.72 + 0.28*np.sin(np.clip(xn,0,1)*np.pi)**0.5
    m.vertices = v
    m.visual = trimesh.visual.ColorVisuals(m, face_colors=np.tile(color, (len(m.faces),1)))
    return m

scene = trimesh.Scene()
scene.add_geometry(extrude(sole, 0.40, 0.0, [233,225,211,255]), node_name='sole')
scene.add_geometry(extrude(upper, 0.36, 0.55, [244,239,231,255]), node_name='upper')
heel = [(140,514),(136,404)] + bez((136,404),(138,352),(178,334)) + [(214,328),(236,514)]
h = extrude(heel, 0.375, 0.5, [105,50,62,255]); scene.add_geometry(h, node_name='heel')
out = sys.argv[1]
scene.export(out)
print('written', out)
