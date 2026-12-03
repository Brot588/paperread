from PIL import Image, ImageDraw

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角底板：暖棕
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=228, fill=(122, 100, 72, 255))

# 纸张
left, top, right, bottom = 300, 196, 724, 828
fold = 96
paper = (247, 241, 228, 255)
d.rounded_rectangle([left, top, right, bottom], radius=18, fill=paper)

# 右上折角
d.polygon([(right - fold, top), (right, top), (right, top + fold)], fill=(228, 215, 190, 255))
d.polygon(
    [(right - fold, top), (right - fold, top + fold), (right, top + fold)],
    fill=(205, 190, 163, 255),
)

# 文字行
line_color = (176, 158, 128, 255)
for i, y in enumerate((486, 582, 678)):
    w = 268 if i != 2 else 186
    d.rounded_rectangle([left + 84, y, left + 84 + w, y + 26], radius=13, fill=line_color)

# 顶部短行（标题）
d.rounded_rectangle([left + 84, 386, left + 84 + 196, 386 + 34], radius=17, fill=(139, 111, 71, 255))

img.save(r"D:\DSH\lab\paperread\src-tauri\icon-src.png")
print("icon source written")
