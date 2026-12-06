"""把冬子给的立绘抠成透明背景，输出 assets/mascot.png（512×512，内容居中留白）。

思路：只从四边和四边中点做「洪水填充」，把连到画面边缘的白染成一个哨兵色；
围裙、蕾丝、眼睛里的白被黑边围着，填不到，所以会保留。
"""
import os
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

SRC = r"C:\Users\24426\.dsh\attachments\v1\objects\1a\1a5418ccd29f8a2987b9d361dd0b326e3db70c1a45ed0cf04a384162946bf60a"
OUT_DIR = r"D:\5_程序\5.4_自开发软件\冬墨\assets"
OUT = os.path.join(OUT_DIR, "mascot.png")

im = Image.open(SRC).convert("RGB")
w, h = im.size
sentinel = (255, 0, 255)

work = im.copy()
seeds = [
    (0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1),
    (w // 2, 0), (w // 2, h - 1), (0, h // 2), (w - 1, h // 2),
]
for xy in seeds:
    try:
        ImageDraw.floodfill(work, xy, sentinel, thresh=30)
    except Exception as e:
        print("洪填充失败", xy, e)

arr = np.array(work)
hole = (arr[:, :, 0] == 255) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 255)
print("被抠掉的像素占比: %.1f%%" % (hole.mean() * 100))

alpha = np.where(hole, 0, 255).astype(np.uint8)
alpha_img = Image.fromarray(alpha, "L")
# 边缘轻微羽化，去掉锯齿
alpha_img = alpha_img.filter(ImageFilter.GaussianBlur(0.7))
# 羽化会让主体边缘半透明一点，重新把「实心区」拉回不透明
solid = Image.fromarray(np.where(hole, 0, 255).astype(np.uint8), "L")
alpha_img = Image.composite(solid, alpha_img, solid.point(lambda v: 255 if v > 200 else 0))

rgba = im.convert("RGBA")
rgba.putalpha(alpha_img)

bbox = rgba.getbbox()
print("内容范围", bbox)
if bbox:
    rgba = rgba.crop(bbox)

# 塞进 512×512 画布，四周留 3% 边距
side = 512
inner = int(side * 0.94)
ratio = min(inner / rgba.width, inner / rgba.height)
new = rgba.resize((max(1, round(rgba.width * ratio)), max(1, round(rgba.height * ratio))), Image.LANCZOS)
canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
canvas.paste(new, ((side - new.width) // 2, (side - new.height) // 2), new)

os.makedirs(OUT_DIR, exist_ok=True)
canvas.save(OUT, optimize=True)
print("已保存", OUT, os.path.getsize(OUT) // 1024, "KB")

# 预览：贴在米白底和深色底上，缩到实际显示尺寸
for name, bg in [("preview-light.png", (244, 241, 232, 255)), ("preview-dark.png", (27, 30, 38, 255))]:
    tile = Image.new("RGBA", (300, 300), bg)
    small = canvas.resize((260, 260), Image.LANCZOS)
    tile.paste(small, (20, 20), small)
    tile.convert("RGB").save(os.path.join(r"D:\5_程序\5.4_自开发软件\冬墨\build", name) if os.path.isdir(r"D:\5_程序\5.4_自开发软件\冬墨\build") else os.path.join(os.environ["TEMP"], name))
print("预览已生成")
