"""生成答辩 PPT：厂序 FactoryFlow。运行后输出 docs/答辩/厂序-答辩.pptx。"""

from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.util import Emu, Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "tests" / "evidence" / "ui"
OUT = ROOT / "docs" / "答辩" / "厂序-答辩.pptx"

INK = RGBColor(0x12, 0x21, 0x1C)
GREEN = RGBColor(0x1E, 0x4B, 0x3F)
CREAM = RGBColor(0xF6, 0xF1, 0xE4)
PAPER = RGBColor(0xFF, 0xFF, 0xFF)
ACCENT = RGBColor(0xC9, 0x6F, 0x43)
MUTED = RGBColor(0x6B, 0x7A, 0x72)
LINE = RGBColor(0xDD, 0xD5, 0xC4)

FONT = "Microsoft YaHei"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)
BLANK = prs.slide_layouts[6]
SW = prs.slide_width
SH = prs.slide_height


def set_font(run, size, color=INK, bold=False):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = FONT
    rpr = run._r.get_or_add_rPr()
    ea = rpr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}ea")
    if ea is None:
        from lxml import etree

        ea = etree.SubElement(rpr, "{http://schemas.openxmlformats.org/drawingml/2006/main}ea")
    ea.set("typeface", FONT)


def textbox(slide, left, top, width, height, text, size=14, color=INK, bold=False,
            align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, line=1.25):
    box = slide.shapes.add_textbox(left, top, width, height)
    frame = box.text_frame
    frame.word_wrap = True
    frame.vertical_anchor = anchor
    frame.margin_left = 0
    frame.margin_right = 0
    frame.margin_top = 0
    frame.margin_bottom = 0
    lines = text.split("\n")
    for index, content in enumerate(lines):
        paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        paragraph.alignment = align
        paragraph.line_spacing = line
        run = paragraph.add_run()
        run.text = content
        set_font(run, size, color, bold)
    return box


def rect(slide, left, top, width, height, fill=PAPER, line_color=None, radius=True):
    shape = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, left, top, width, height
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill
    if line_color is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = line_color
        shape.line.width = Pt(0.75)
    shape.shadow.inherit = False
    if radius:
        shape.adjustments[0] = 0.08
    return shape


def background(slide, color=CREAM):
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = color


def header(slide, eyebrow, title, subtitle=None):
    textbox(slide, Inches(0.8), Inches(0.55), Inches(11.8), Inches(0.35), eyebrow, 11, ACCENT, True)
    textbox(slide, Inches(0.8), Inches(0.9), Inches(11.8), Inches(0.6), title, 28, INK, True)
    if subtitle:
        textbox(slide, Inches(0.8), Inches(1.5), Inches(11.8), Inches(0.4), subtitle, 12, MUTED)


def footer(slide, index, total=15):
    textbox(slide, Inches(0.8), Inches(7.02), Inches(6), Inches(0.3), "厂序 FactoryFlow · 第三轮考核答辩", 9, MUTED)
    textbox(slide, Inches(11.6), Inches(7.02), Inches(1), Inches(0.3), f"{index}/{total}", 9, MUTED, align=PP_ALIGN.RIGHT)


def slide_new():
    slide = prs.slides.add_slide(BLANK)
    background(slide)
    return slide


def bullets(slide, left, top, width, items, size=14, gap=0.42, color=INK, bullet_color=ACCENT):
    y = top
    for item in items:
        dot = slide.shapes.add_shape(MSO_SHAPE.OVAL, left, y + Inches(0.09), Inches(0.09), Inches(0.09))
        dot.fill.solid()
        dot.fill.fore_color.rgb = bullet_color
        dot.line.fill.background()
        textbox(slide, left + Inches(0.25), y, width - Inches(0.25), Inches(gap), item, size, color, line=1.3)
        y += Inches(gap)


def picture_fit(slide, path, left, top, width, height, crop_bottom=None, crop_top=None):
    """按“铺满并裁切”的方式放图；crop_bottom 用于裁掉长图底部。"""
    image = Image.open(path)
    if crop_bottom or crop_top:
        top_px = min(image.height, crop_top or 0)
        bottom_px = min(image.height, crop_bottom or image.height)
        image = image.crop((0, top_px, image.width, bottom_px))
        temp = path.with_name(path.stem + "-crop.png")
        image.save(temp)
        path = temp
    iw, ih = image.size
    box_ratio = width / height
    img_ratio = iw / ih
    pic = slide.shapes.add_picture(str(path), left, top, width, height)
    if img_ratio > box_ratio:
        overflow = (1 - box_ratio / img_ratio) / 2
        pic.crop_left = overflow
        pic.crop_right = overflow
    else:
        overflow = (1 - img_ratio / box_ratio) / 2
        pic.crop_top = overflow
        pic.crop_bottom = overflow
    return pic


def picture_contain(slide, path, left, top, width, height):
    """完整显示图片（不裁切），在给定区域内居中。"""
    image = Image.open(path)
    iw, ih = image.size
    box_ratio = width / height
    img_ratio = iw / ih
    if img_ratio > box_ratio:
        new_w = width
        new_h = int(width / img_ratio)
    else:
        new_h = height
        new_w = int(height * img_ratio)
    offset_x = left + int((width - new_w) / 2)
    offset_y = top + int((height - new_h) / 2)
    return slide.shapes.add_picture(str(path), offset_x, offset_y, new_w, new_h)


# ---------------------------------------------------------------- 1 封面
slide = slide_new()
background(slide, GREEN)
rect(slide, 0, 0, SW, Inches(0.12), fill=ACCENT, radius=False)
textbox(slide, Inches(1.0), Inches(1.5), Inches(6.4), Inches(0.4), "FACTORYFLOW · 工厂业务协同管理系统", 12, RGBColor(0xF0, 0xC9, 0xA8))
textbox(slide, Inches(1.0), Inches(2.0), Inches(6.6), Inches(1.2), "厂序", 60, CREAM, True)
textbox(slide, Inches(1.0), Inches(3.15), Inches(6.4), Inches(1.0), "让一张订单，\n走完整个工厂。", 26, CREAM, True, line=1.3)
textbox(slide, Inches(1.0), Inches(4.65), Inches(6.0), Inches(0.9),
        "第三轮考核答辩 · 五角色 · 七工位 · 14 项 F 扩展", 14, RGBColor(0xC9, 0xD8, 0xCF))
textbox(slide, Inches(1.0), Inches(5.4), Inches(6.0), Inches(1.0),
        "admin / logistics / prod / prod2 / qc / pack\n演示密码 Demo@2026 · http://127.0.0.1:8787", 11, RGBColor(0xA9, 0xBC, 0xB1))
picture_contain(slide, EVIDENCE / "login-fx-warm-light-1537.png", Inches(7.2), Inches(1.0), Inches(5.5), Inches(5.5))

# ---------------------------------------------------------------- 2 一页看懂
slide = slide_new()
header(slide, "01 / 一页看懂", "一张订单，七个工位，五个角色")
steps = ["建单", "采购", "到货", "生产", "质检", "包装", "发货"]
x = Inches(0.9)
for index, name in enumerate(steps):
    card = rect(slide, x, Inches(2.35), Inches(1.5), Inches(1.05), PAPER, LINE)
    textbox(slide, x, Inches(2.55), Inches(1.5), Inches(0.3), f"0{index + 1}", 10, ACCENT, True, PP_ALIGN.CENTER)
    textbox(slide, x, Inches(2.9), Inches(1.5), Inches(0.4), name, 15, INK, True, PP_ALIGN.CENTER)
    x += Inches(1.78)
textbox(slide, Inches(0.9), Inches(3.7), Inches(11.5), Inches(0.4), "每个工位都有数量闸门：超收 / 超检 / 超装 / 超发运都会被拒绝（409）", 13, MUTED)
roles = [
    ("管理员", "建单、采购、下发、处置、发货、审计、设置"),
    ("物流", "登记到货（可分批次）、登记发货"),
    ("生产", "任务反馈、工艺档案、超量授权后反馈"),
    ("品控", "录入检验结果、按数量混合处置"),
    ("包装", "多批次包装、十分钟内撤销"),
]
y = Inches(4.25)
for index, (role, duty) in enumerate(roles):
    col = index % 3
    row = index // 3
    left = Inches(0.9) + col * Inches(4.05)
    top = y + row * Inches(1.05)
    rect(slide, left, top, Inches(3.85), Inches(0.9), PAPER, LINE)
    textbox(slide, left + Inches(0.25), top + Inches(0.12), Inches(3.4), Inches(0.3), role, 13, GREEN, True)
    textbox(slide, left + Inches(0.25), top + Inches(0.44), Inches(3.4), Inches(0.35), duty, 10.5, MUTED)
footer(slide, 2)

# ---------------------------------------------------------------- 3 技术架构
slide = slide_new()
header(slide, "02 / 技术架构", "单机零外部服务，双击即跑", "Node 24 + Fastify 5 + SQLite + React 19 + Vite 7")
cards = [
    ("前端", "React 19 · Vite 7 · TypeScript\n四套主题 × 明暗，CSS 变量驱动"),
    ("后端", "Fastify 5 · Zod 校验\n业务事务 + 幂等 + 审计"),
    ("数据", "SQLite 单文件（node:sqlite）\n12 个迁移，启动自动补齐"),
    ("质量", "116 后端集成用例\n5 个 Playwright 端到端场景"),
]
for index, (title, body) in enumerate(cards):
    left = Inches(0.9) + index * Inches(3.05)
    rect(slide, left, Inches(2.25), Inches(2.85), Inches(1.75), PAPER, LINE)
    textbox(slide, left + Inches(0.25), Inches(2.45), Inches(2.4), Inches(0.3), title, 12, ACCENT, True)
    textbox(slide, left + Inches(0.25), Inches(2.85), Inches(2.45), Inches(0.9), body, 12, INK, line=1.35)
bullets(slide, Inches(0.95), Inches(4.45), Inches(11.6), [
    "单机部署：无数据库服务、无缓存、无消息队列，备份就是复制 data/ 目录",
    "金额全程以“分”存储，避免浮点误差；业务日期固定 Asia/Shanghai",
    "关键写接口要求 Idempotency-Key：同键同内容重放返回原结果，不重复计数",
    "启动时自动应用未执行的迁移，旧库升级不会因缺列 500",
], 13, 0.5)
footer(slide, 3)

# ---------------------------------------------------------------- 4 数量闸门
slide = slide_new()
header(slide, "03 / 核心不变量", "数量闸门：每一环都不能超过来源可用量")
rows = [
    ("采购", "采购量可不同，但到货累计 ≤ 采购量"),
    ("生产", "任务累计 ≤ 订单量 + 已判不合格量；反馈累计 ≤ 任务量"),
    ("质检", "检验量 = 已完成生产量；合格 + 不合格 = 检验量"),
    ("包装", "包装累计 ≤ 已放行合格量"),
    ("发货", "发货累计 ≤ 已包装量，且 ≤ 应交量"),
]
y = Inches(2.2)
for source, rule in rows:
    rect(slide, Inches(0.9), y, Inches(11.55), Inches(0.66), PAPER, LINE)
    textbox(slide, Inches(1.15), y + Inches(0.16), Inches(1.4), Inches(0.35), source, 13, GREEN, True)
    textbox(slide, Inches(2.6), y + Inches(0.16), Inches(9.4), Inches(0.35), rule, 13, INK)
    y += Inches(0.78)
textbox(slide, Inches(0.95), Inches(6.35), Inches(11.5), Inches(0.5),
        "所有校验在事务内重读后判断；并发提交由数据库约束与事务兜底。", 12, MUTED)
footer(slide, 4)

# ---------------------------------------------------------------- 5 状态与审计
slide = slide_new()
header(slide, "04 / 可信执行", "状态由事件驱动，审计只追加", "页面只做投影，不能直接改状态")
left_items = [
    "状态只在后端事务内推进；没有“改状态”接口，PATCH 直接 409",
    "每个动作写时间线：操作者、时间、数量、前后值",
    "审计覆盖成功与失败；修改/删除审计记录一律 409",
    "角色 + 部门双重校验：现场只能处理本部门任务",
]
bullets(slide, Inches(0.95), Inches(2.2), Inches(6.2), left_items, 12.5, 0.72)
rect(slide, Inches(7.4), Inches(2.1), Inches(5.0), Inches(4.2), INK)
textbox(slide, Inches(7.75), Inches(2.35), Inches(4.3), Inches(0.3), "AUDIT SAMPLE", 10, RGBColor(0xF0, 0xC9, 0xA8), True)
sample = (
    "2026-12-16 14:02  ADMIN  QC_MIXED_DISPOSITION\n"
    "QC_RECORD  a1b2…  合格 7 / 返工 2 / 报废 1\n"
    "→ 订单状态 IN_PRODUCTION，返工任务 2 件\n\n"
    "2026-12-16 14:05  LOGISTICS  SHIPMENT_RECORD\n"
    "订单 SO-2026-018  发货 10 件  运单 SF-1024\n"
    "→ 订单状态 COMPLETED\n\n"
    "2026-12-16 14:06  ADMIN  SHIPMENT_VOID\n"
    "撤销 10 件（10 分钟内）→ SHIPPING"
)
textbox(slide, Inches(7.75), Inches(2.8), Inches(4.3), Inches(3.2), sample, 11, RGBColor(0xDA, 0xE6, 0xDE), line=1.5)
footer(slide, 5)

# ---------------------------------------------------------------- 6 设计系统
slide = slide_new()
header(slide, "05 / 界面与体验", "四套主题、明暗模式与响应式布局")
picture_fit(slide, EVIDENCE / "running-dashboard.png", Inches(0.9), Inches(2.05), Inches(11.5), Inches(4.15))
textbox(slide, Inches(0.95), Inches(6.35), Inches(11.5), Inches(0.5),
        "暖纸 / 工位线框 / 玻璃 / 蓝天白墙 × 明暗；≤920px 抽屉导航，921–1024px 窄侧栏（断点与样式已对齐）", 11, MUTED)
footer(slide, 6)

# ---------------------------------------------------------------- 7 F 扩展总览
slide = slide_new()
header(slide, "06 / F 扩展", "14 项 F 能力全部有入口、有测试、有文档")
items = [
    ("R01", "账户生命周期"), ("R02", "配件多供应商"), ("R07", "超量/回流/工艺档案"),
    ("R09", "质检混合处置"), ("R10", "包装多批次"), ("R12", "十分钟安全撤销"),
    ("R16", "阶段耗时投影"), ("R17", "多层级附件"), ("R18", "Excel 批量导入"),
    ("R19", "多报表导出"), ("R20", "通知分类调度"), ("R21", "经营分析"),
    ("R22", "异常分类与 ETA"), ("R23", "审计管理增强"),
]
for index, (code, label) in enumerate(items):
    col = index % 4
    row = index // 4
    left = Inches(0.9) + col * Inches(3.0)
    top = Inches(2.05) + row * Inches(1.12)
    rect(slide, left, top, Inches(2.8), Inches(0.92), PAPER, LINE)
    textbox(slide, left + Inches(0.2), top + Inches(0.1), Inches(0.8), Inches(0.3), code, 10.5, ACCENT, True)
    textbox(slide, left + Inches(0.2), top + Inches(0.4), Inches(2.4), Inches(0.4), label, 12.5, INK, True)
textbox(slide, Inches(0.95), Inches(6.6), Inches(11.5), Inches(0.4),
        "边界如实标注：R01 受控设备为可选项未做；R09 报废原因未强制必填。其余未做项见路线图。", 11, MUTED)
footer(slide, 7)

# ---------------------------------------------------------------- 8 质检混合处置
slide = slide_new()
header(slide, "07 / 重点能力", "质检混合处置：整条兼容，按数量拆分", "R09 · 20% 阈值 · 返工自动关联原单")
picture_fit(slide, EVIDENCE / "order-production-extras.png", Inches(0.9), Inches(2.05), Inches(7.3), Inches(4.2), crop_bottom=1250)
rect(slide, Inches(8.6), Inches(2.05), Inches(3.8), Inches(4.55), PAPER, LINE)
textbox(slide, Inches(8.85), Inches(2.25), Inches(3.3), Inches(0.3), "一次检验 10 件", 11, MUTED)
textbox(slide, Inches(8.85), Inches(2.6), Inches(3.3), Inches(0.5), "7 / 2 / 1", 30, GREEN, True)
textbox(slide, Inches(8.85), Inches(3.15), Inches(3.3), Inches(0.3), "合格 / 返工 / 报废", 11, MUTED)
for index, (label, value, color) in enumerate([
    ("合格放行", "7 件", GREEN), ("返工任务", "2 件", ACCENT), ("报废", "1 件", MUTED),
]):
    top = Inches(3.7) + index * Inches(0.78)
    rect(slide, Inches(8.85), top, Inches(3.3), Inches(0.62), CREAM, LINE)
    textbox(slide, Inches(9.05), top + Inches(0.16), Inches(1.5), Inches(0.3), label, 11, MUTED)
    textbox(slide, Inches(10.6), top + Inches(0.12), Inches(1.4), Inches(0.35), value, 14, color, True, PP_ALIGN.RIGHT)
textbox(slide, Inches(8.85), Inches(6.18), Inches(3.3), Inches(0.3), "不合格率 30% > 20%，自动升级提醒", 10, ACCENT)
footer(slide, 8)

# ---------------------------------------------------------------- 9 撤销与投影
slide = slide_new()
header(slide, "08 / 重点能力", "十分钟安全撤销 + 阶段耗时投影", "R12 · R16")
picture_fit(slide, EVIDENCE / "order-stage-projection.png", Inches(0.9), Inches(2.05), Inches(7.6), Inches(4.3), crop_bottom=1400)
rect(slide, Inches(8.85), Inches(2.05), Inches(3.55), Inches(1.95), PAPER, LINE)
textbox(slide, Inches(9.1), Inches(2.2), Inches(3.0), Inches(0.3), "撤销规则", 11, ACCENT, True)
textbox(slide, Inches(9.1), Inches(2.55), Inches(3.05), Inches(1.3),
        "仅最近一条\n创建 10 分钟内\n删除 + 时间线 + 审计快照", 11.5, INK, line=1.4)
rect(slide, Inches(8.85), Inches(4.2), Inches(3.55), Inches(2.15), PAPER, LINE)
textbox(slide, Inches(9.1), Inches(4.35), Inches(3.0), Inches(0.3), "撤销后自动回落", 11, ACCENT, True)
textbox(slide, Inches(9.1), Inches(4.7), Inches(3.05), Inches(1.4),
        "发货撤销 → 已完成回落到待发货\n包装撤销 → 可包装量回退\n批次号按当前最大值继续递增", 11, INK, line=1.35)
footer(slide, 9)

# ---------------------------------------------------------------- 10 附件与供应商
slide = slide_new()
header(slide, "09 / 重点能力", "多层级附件 + 配件多供应商", "R17 · R02")
picture_fit(slide, EVIDENCE / "order-owner-attachments.png", Inches(0.9), Inches(2.05), Inches(7.3), Inches(4.2), crop_bottom=1250)
picture_fit(slide, EVIDENCE / "part-suppliers.png", Inches(8.5), Inches(2.05), Inches(3.9), Inches(4.2))
textbox(slide, Inches(0.95), Inches(6.4), Inches(11.4), Inches(0.4),
        "附件：订单 / 采购单 / 生产任务三级，软删除 + 保留期清理；供应商：参考价、交期、唯一默认供应商", 11, MUTED)
footer(slide, 10)

# ---------------------------------------------------------------- 11 导出导入审计
slide = slide_new()
header(slide, "10 / 重点能力", "报表导出 · 批量导入 · 审计管理", "R19 · R18 · R23")
cols = [
    ("报表导出", ["采购 / 生产 / 质检 / 发货", "xlsx · docx · pdf", "导出记录报表与行数"]),
    ("批量导入", ["客户 / 供应商 / 配件模板", "预览逐行校验", "整批事务写入，全有或全无"]),
    ("审计管理", ["资源 / 操作者 / 时间组合检索", "CSV(BOM) / XLSX 导出", "保留策略 + 清理留痕"]),
]
for index, (title, lines) in enumerate(cols):
    left = Inches(0.9) + index * Inches(4.05)
    rect(slide, left, Inches(2.2), Inches(3.8), Inches(2.5), PAPER, LINE)
    textbox(slide, left + Inches(0.25), Inches(2.4), Inches(3.3), Inches(0.35), title, 15, GREEN, True)
    y = Inches(2.85)
    for line in lines:
        textbox(slide, left + Inches(0.25), y, Inches(3.35), Inches(0.3), "· " + line, 11.5, INK)
        y += Inches(0.38)
textbox(slide, Inches(0.95), Inches(5.0), Inches(11.4), Inches(1.2),
        "三者共同点：都走同一套后端校验与审计，不提供“跳过校验”的捷径。\n"
        "导入失败会返回行号与原因，整批不写入；导出与列表同口径。", 12, MUTED, line=1.5)
footer(slide, 11)

# ---------------------------------------------------------------- 12 经营分析
slide = slide_new()
header(slide, "11 / 重点能力", "经营分析：时间范围 + 部门筛选", "R21 · 按期交付率 · 平均周期 · 不良率")
picture_fit(
    slide,
    EVIDENCE / "dashboard-analytics.png",
    Inches(0.9),
    Inches(2.0),
    Inches(11.5),
    Inches(4.3),
    crop_top=330,
    crop_bottom=1300,
)
textbox(slide, Inches(0.95), Inches(6.45), Inches(11.4), Inches(0.4),
        "与全量汇总分开计算：筛选只影响分析区，不改变原有看板口径。", 11, MUTED)
footer(slide, 12)

# ---------------------------------------------------------------- 13 质量证据
slide = slide_new()
header(slide, "12 / 质量证据", "测试、CI 与可复现的交付")
metrics = [("116 / 116", "后端集成测试"), ("5 / 5", "Playwright 端到端"), ("12", "数据库迁移"), ("0", "CI 告警")]
for index, (value, label) in enumerate(metrics):
    left = Inches(0.9) + index * Inches(3.05)
    rect(slide, left, Inches(2.15), Inches(2.8), Inches(1.45), PAPER, LINE)
    textbox(slide, left + Inches(0.25), Inches(2.32), Inches(2.4), Inches(0.6), value, 26, GREEN, True)
    textbox(slide, left + Inches(0.25), Inches(3.05), Inches(2.4), Inches(0.3), label, 11, MUTED)
bullets(slide, Inches(0.95), Inches(3.95), Inches(11.5), [
    "CI：GitHub Actions 在 Ubuntu 上执行 typecheck → 测试 → 构建，PDF 字体缺失时自动降级验证",
    "测试覆盖：每个数量闸门、幂等重放、权限越界、混合处置、导入回滚、撤销超时",
    "证据目录：tests/evidence/ui（界面）与 tests/evidence/e2e（闭环截图）",
], 12, 0.62)
footer(slide, 13)

# ---------------------------------------------------------------- 14 流程与边界
slide = slide_new()
header(slide, "13 / 现场与边界", "15 分钟演示路线 · 已知限制")
steps = ["看板与角色", "建单 → 采购", "到货分批", "生产反馈", "质检混合处置", "包装撤销", "发货撤销", "F 速览"]
for index, name in enumerate(steps):
    col = index % 4
    row = index // 4
    left = Inches(0.9) + col * Inches(3.0)
    top = Inches(2.0) + row * Inches(0.9)
    rect(slide, left, top, Inches(2.8), Inches(0.68), PAPER, LINE)
    textbox(slide, left + Inches(0.2), top + Inches(0.18), Inches(2.5), Inches(0.3), f"{index + 1}. {name}", 11.5, INK, True)
textbox(slide, Inches(0.95), Inches(3.95), Inches(5.6), Inches(0.35), "尚未实现（如实说明）", 13, ACCENT, True)
textbox(slide, Inches(0.95), Inches(4.35), Inches(5.6), Inches(2.2),
        "R03 多产品（需采购按行与状态汇总）\nR04 多采购 / R06 电镀\nR05 超量到货原因\nR08 部门范围历史 / R24 持久队列", 11.5, INK, line=1.5)
textbox(slide, Inches(6.9), Inches(3.95), Inches(5.6), Inches(0.35), "下一步路线", 13, GREEN, True)
textbox(slide, Inches(6.9), Inches(4.35), Inches(5.6), Inches(2.2),
        "1. R03：采购表按订单行拆分\n2. 数量闸门改为按行校验与聚合\n3. 订单状态由各行进度汇总\n4. 最后再做 R06 电镀链路", 11.5, INK, line=1.5)
footer(slide, 14)

# ---------------------------------------------------------------- 15 结束
slide = slide_new()
background(slide, GREEN)
rect(slide, 0, 0, SW, Inches(0.12), fill=ACCENT, radius=False)
textbox(slide, Inches(1.0), Inches(2.1), Inches(8), Inches(0.4), "谢谢 · 欢迎提问", 14, RGBColor(0xF0, 0xC9, 0xA8))
textbox(slide, Inches(1.0), Inches(2.6), Inches(9), Inches(1.0), "厂序 FactoryFlow", 40, CREAM, True)
textbox(slide, Inches(1.0), Inches(3.8), Inches(10), Inches(1.6),
        "启动：双击 启动厂序.bat　重启：重启厂序.bat　停止：停止厂序.bat\n"
        "地址：http://127.0.0.1:8787　账号：admin / Demo@2026\n"
        "文档：docs/答辩/01-答辩手册.md · 02-演示脚本.md · 03-常见问答.md", 13, RGBColor(0xC9, 0xD8, 0xCF), line=1.6)

OUT.parent.mkdir(parents=True, exist_ok=True)
prs.save(OUT)
print(f"saved: {OUT}")
