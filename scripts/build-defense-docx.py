"""生成答辩 Word 文档：厂序 FactoryFlow。输出 docs/答辩/厂序-答辩文档.docx。"""

from pathlib import Path

from PIL import Image
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "tests" / "evidence" / "ui"
OUT = ROOT / "docs" / "答辩" / "厂序-答辩文档.docx"

INK = RGBColor(0x12, 0x21, 0x1C)
GREEN = RGBColor(0x1E, 0x4B, 0x3F)
ACCENT = RGBColor(0xC9, 0x6F, 0x43)
MUTED = RGBColor(0x6B, 0x7A, 0x72)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)

BODY_FONT = "微软雅黑"
HEAD_FONT = "微软雅黑"

doc = Document()

# ---------------------------------------------------------------- 页面与默认样式
section = doc.sections[0]
section.page_height = Cm(29.7)
section.page_width = Cm(21.0)
section.top_margin = Cm(2.1)
section.bottom_margin = Cm(1.9)
section.left_margin = Cm(2.2)
section.right_margin = Cm(2.2)

normal = doc.styles["Normal"]
normal.font.name = BODY_FONT
normal.font.size = Pt(10.5)
normal.font.color.rgb = INK
normal.element.rPr.rFonts.set(qn("w:eastAsia"), BODY_FONT)
normal.paragraph_format.line_spacing = 1.45
normal.paragraph_format.space_after = Pt(5)


def set_font(run, size=10.5, bold=False, color=None, font=BODY_FONT):
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color or INK
    run._element.rPr.rFonts.set(qn("w:eastAsia"), font)


def paragraph(text="", size=10.5, bold=False, color=None, align=None, space_after=5,
              space_before=0, indent=None, line=1.45):
    p = doc.add_paragraph()
    if align is not None:
        p.alignment = align
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.line_spacing = line
    if indent is not None:
        p.paragraph_format.left_indent = Cm(indent)
    if text:
        run = p.add_run(text)
        set_font(run, size, bold, color)
    return p


def rich(parts, size=10.5, line=1.45, space_after=5, space_before=0, indent=None):
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = line
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    if indent is not None:
        p.paragraph_format.left_indent = Cm(indent)
    for text, bold, color in parts:
        run = p.add_run(text)
        set_font(run, size, bold, color)
    return p


def heading(text, level=1):
    if level == 1:
        p = paragraph(text, 15, True, GREEN, space_before=16, space_after=8)
        p.paragraph_format.keep_with_next = True
        border = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), "8")
        bottom.set(qn("w:space"), "4")
        bottom.set(qn("w:color"), "1E4B3F")
        border.append(bottom)
        p._p.get_or_add_pPr().append(border)
    else:
        p = paragraph(text, 12, True, INK, space_before=10, space_after=4)
        p.paragraph_format.keep_with_next = True
    return p


def bullet(text, bold_prefix=None):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.line_spacing = 1.4
    p.paragraph_format.space_after = Pt(3)
    if bold_prefix:
        run = p.add_run(bold_prefix)
        set_font(run, 10.5, True, GREEN)
    run = p.add_run(text)
    set_font(run, 10.5)
    return p


def shade(cell, color):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), color)
    tc_pr.append(shd)


def cell_text(cell, text, bold=False, color=INK, size=9.5, align=WD_ALIGN_PARAGRAPH.LEFT):
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = align
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.25
    run = p.add_run(text)
    set_font(run, size, bold, color)


def table(headers, rows, widths=None, header_fill="1E4B3F", font_size=9.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr = t.rows[0].cells
    for index, title in enumerate(headers):
        cell_text(hdr[index], title, True, WHITE, font_size)
        shade(hdr[index], header_fill)
    # 表头跨页重复，且行内不拆分
    tr_pr = t.rows[0]._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)
    for row in rows:
        cells = t.add_row().cells
        for index, value in enumerate(row):
            cell_text(cells[index], str(value), False, INK, font_size)
    if widths:
        for row in t.rows:
            for index, width in enumerate(widths):
                row.cells[index].width = Cm(width)
    for row in t.rows:
        row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t


def picture(path, width_cm=15.5, caption=None):
    image = Image.open(path)
    max_h = 11.0
    ratio = image.height / image.width
    width = width_cm
    if width * ratio > max_h:
        width = max_h / ratio
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(path), width=Cm(width))
    if caption:
        paragraph(caption, 8.5, False, MUTED, WD_ALIGN_PARAGRAPH.CENTER, space_after=8)


def crop_copy(path, top, bottom, left=0, right=None, suffix="-doc"):
    image = Image.open(path)
    cropped = image.crop(
        (left, min(top, image.height), right or image.width, min(bottom, image.height))
    )
    target = path.with_name(path.stem + suffix + ".png")
    cropped.save(target)
    return target


def add_page_number_footer():
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("厂序 FactoryFlow · 第三轮考核答辩文档　·　第 ")
    set_font(run, 8.5, False, MUTED)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.text = "PAGE"
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run2 = p.add_run()
    set_font(run2, 8.5, False, MUTED)
    run2._r.append(fld_begin)
    run2._r.append(instr)
    run2._r.append(fld_end)
    run3 = p.add_run(" 页")
    set_font(run3, 8.5, False, MUTED)


add_page_number_footer()

# ---------------------------------------------------------------- 封面
paragraph("厂序 FactoryFlow", 30, True, GREEN, WD_ALIGN_PARAGRAPH.CENTER, space_before=70, space_after=4)
paragraph("工厂业务协同管理系统", 16, False, MUTED, WD_ALIGN_PARAGRAPH.CENTER, space_after=26)
paragraph("第三轮考核 · 答辩文档", 18, True, ACCENT, WD_ALIGN_PARAGRAPH.CENTER, space_after=40)

info = doc.add_table(rows=4, cols=2)
info.alignment = WD_TABLE_ALIGNMENT.CENTER
info_data = [
    ("演示地址", "http://127.0.0.1:8787"),
    ("演示账号", "admin / logistics / prod / prod2 / qc / pack"),
    ("统一密码", "Demo@2026"),
    ("版本与日期", "v1.18.0 · 2026-12-17"),
]
for index, (key, value) in enumerate(info_data):
    cell_text(info.rows[index].cells[0], key, True, GREEN, 10)
    cell_text(info.rows[index].cells[1], value, False, INK, 10)
    info.rows[index].cells[0].width = Cm(3.6)
    info.rows[index].cells[1].width = Cm(10.5)

paragraph("", 10, space_after=24)
paragraph(
    "一句话：一张订单从建单到发货的完整闭环，5 个角色、7 个工位，单机可跑、不依赖任何外部服务，并在此基础上完成 14 项 F 扩展。",
    10.5, False, MUTED, WD_ALIGN_PARAGRAPH.CENTER, space_after=6,
)
doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

# ---------------------------------------------------------------- 目录
heading("目录", 1)
toc = [
    ("一、项目概览", "系统定位、技术栈与交付形态"),
    ("二、启动、停止与重置", "一键脚本与命令行，数据位置"),
    ("三、角色与端到端流程", "七工位、数量闸门与状态推进"),
    ("四、按角色操作说明", "管理员 / 物流 / 生产 / 品控 / 包装"),
    ("五、交付内容与 14 项 F 扩展", "清单、入口与边界"),
    ("六、质量证据", "测试数字、CI 与截图索引"),
    ("七、现场演示脚本", "5 分钟精简版与 15 分钟完整版"),
    ("八、常见问答", "范围、架构、权限、工程、应急"),
    ("九、已知限制与后续路线", "未做项与拆分计划"),
    ("附录", "账号、路径、命令与文档索引"),
]
for title, note in toc:
    rich([(title, True, INK), ("　" + note, False, MUTED)], 10.5, space_after=4)
doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

# ---------------------------------------------------------------- 一、项目概览
heading("一、项目概览", 1)
paragraph(
    "厂序 FactoryFlow 是面向中小制造企业的订单协同系统，把“销售接单 → 采购 → 到货 → 生产 → 质检 → 包装 → 发货”串成一条可追溯的流水线，重点解决三个问题：",
)
bullet("每一环都设数量闸门，不能超收、超检、超装、超发运；", "数量对不上：")
bullet("每个动作写时间线与审计（谁、何时、做了什么、前后值），只追加不可改；", "责任说不清：")
bullet("订单状态由后端事件驱动，页面只做投影，不靠前端点亮。", "状态靠人记：")

heading("1.1 技术栈", 2)
table(
    ["层", "选型", "理由"],
    [
        ["运行时", "Node.js 24", "与前端同语言，单机交付简单"],
        ["后端", "Fastify 5 + Zod", "轻量、校验即文档"],
        ["数据库", "SQLite（node:sqlite）", "单文件、免安装，备份即复制"],
        ["前端", "React 19 + Vite 7 + TypeScript", "组件化、构建快"],
        ["测试", "node:test + Playwright", "后端集成 + 真实浏览器端到端"],
        ["交付", "Windows .bat + PowerShell", "双击即用，适合考核现场"],
    ],
    widths=[2.6, 5.2, 8.6],
)

heading("1.2 交付规模", 2)
table(
    ["指标", "数量", "说明"],
    [
        ["数据库迁移", "12 个", "001–012，启动自动补齐"],
        ["后端测试文件", "27 个 / 116 用例", "node:test 集成测试"],
        ["端到端场景", "3 个文件 / 5 用例", "五角色闭环、全局搜索、响应丢失重试"],
        ["受版本控制文件", "约 500 个", "源码、测试、证据与文档"],
    ],
    widths=[4.0, 4.4, 8.0],
)

# ---------------------------------------------------------------- 二、启动与重置
heading("二、启动、停止与重置", 1)

heading("2.1 图形化（现场推荐）", 2)
table(
    ["文件", "作用"],
    [
        ["启动厂序.bat", "检查依赖 → 安装 → 迁移 → 灌演示数据 → 启动 → 打开浏览器"],
        ["重启厂序.bat", "停止旧进程 → 重新构建前后端 → 启动 → 就绪检查 → 打开浏览器"],
        ["停止厂序.bat", "只结束运行 backend/dist/server.js 的 node 进程，不误杀其他 node"],
    ],
    widths=[4.0, 12.0],
)

heading("2.2 命令行（排障用）", 2)
table(
    ["命令", "作用"],
    [
        ["npm ci", "按锁文件安装依赖"],
        ["npm run setup", "迁移 + 演示数据（幂等，可重复执行）"],
        ["npm run build", "构建前后端"],
        ["npm run restart", "等价于重启脚本（支持 -NoBuild / -NoBrowser）"],
        ["npm run start:watch", "监听后端产物，改完自动重启"],
        ["npm run test / test:e2e", "后端 116 用例 / Playwright 5 用例"],
    ],
    widths=[5.2, 10.8],
)

heading("2.3 数据位置", 2)
table(
    ["内容", "路径"],
    [
        ["数据库", "data/factory.db"],
        ["附件", "data/uploads/"],
        ["日志", "data/logs/server.out.log / server.err.log"],
        ["备份与恢复", "backups/（npm run backup / npm run restore -- <目录>）"],
        ["归档", "archives/（设置页可改到任意可写目录）"],
    ],
    widths=[4.2, 11.8],
)

paragraph("重置演示数据：停止服务 → 删除 data/factory.db（附件可一并删除）→ 重新启动，30 秒内恢复合成演示数据。迁移会在启动时自动补齐，旧库升级不会因缺列报错。", space_before=4)

# ---------------------------------------------------------------- 三、角色与流程
heading("三、角色与端到端流程", 1)
paragraph("一条订单经过七个工位。每个工位都有“数量闸门”，超过来源可用量会被服务端拒绝（409）。")
table(
    ["工位", "角色", "关键动作", "数量规则"],
    [
        ["建单", "管理员", "选客户、配件、数量、单价、交期", "—"],
        ["采购", "管理员", "建采购单，选供应商与单价", "到货累计 ≤ 采购量"],
        ["到货", "物流", "分批登记到货", "累计 ≤ 采购量"],
        ["生产", "生产", "接收任务、提交反馈、记录工艺参数", "任务 ≤ 订单量 + 已判不合格量；反馈 ≤ 任务量"],
        ["质检", "品控 / 管理员", "录入检验结果、整条或按数量处置", "合格 + 不合格 = 检验量；放行量 ≤ 检验量"],
        ["包装", "包装", "多批次包装、十分钟内撤销", "包装累计 ≤ 已放行合格量"],
        ["发货", "管理员 / 物流", "触发发货、登记运单、十分钟内撤销", "发货累计 ≤ 已包装量且 ≤ 应交量"],
    ],
    widths=[1.9, 3.0, 6.3, 5.4],
    font_size=9,
)
paragraph("状态推进只发生在后端事务内：没有“改状态”接口，直接 PATCH 返回 409；页面通过 GET /orders/:id 读取投影。")

heading("3.1 五类角色能做什么", 2)
table(
    ["账号", "角色", "可见范围与职责"],
    [
        ["admin", "管理员", "全部订单；建单、采购、下发、质检处置、发货、异常、通知、审计、设置"],
        ["logistics", "物流", "采购到货登记、发货登记；跨部门不可见"],
        ["prod / prod2", "生产（两个部门）", "仅本部门任务：反馈、工艺档案、超量授权后反馈"],
        ["qc", "品控", "质检队列；录入检验结果、混合处置"],
        ["pack", "包装", "包装队列；多批次录入、十分钟撤销"],
    ],
    widths=[3.2, 3.4, 10.0],
)

# ---------------------------------------------------------------- 四、操作说明
heading("四、按角色操作说明", 1)

heading("4.1 管理员", 2)
table(
    ["步骤", "页面", "操作"],
    [
        ["1", "订单协同 → 新建订单", "选客户、配件、数量、单价、交期，提交建单"],
        ["2", "订单详情 → 采购与到货", "建立采购单；可上传采购附件"],
        ["3", "订单详情 → 生产任务", "下发生产（部门、工艺、数量、单价、交期）；可开关单价可见"],
        ["4", "订单详情 → 质检与放行", "生产全部完成后下发质检；处置 PASS / 返工 / 报废 / 按数量拆分"],
        ["5", "订单详情 → 包装与发货", "下发包装；确认发货；十分钟内可撤销"],
        ["6", "订单详情 → 阶段耗时投影", "查看每段停留时长、瓶颈与返工次数"],
        ["7", "现场异常 / 通知中心", "受理异常、填写预计处理时间；处理通知"],
        ["8", "审计日志", "组合检索、CSV/XLSX 导出、保留策略"],
        ["9", "系统设置", "主题、数据位置、归档目录、报表导出、批量导入"],
    ],
    widths=[1.4, 5.2, 9.4],
    font_size=9,
)

heading("4.2 物流", 2)
bullet("登录后进入工作台「待登记到货」，选择采购单，填写本次到货数量（可分批）并提交。")
bullet("发货阶段选择订单，填写发货数量、承运商、运单号后提交。")

heading("4.3 生产", 2)
bullet("工作台只显示本部门任务；提交生产反馈（本次完成数）。")
bullet("在任务卡片使用「工艺档案」录入工序参数（JSON）与备注；超量需管理员先授权。")

heading("4.4 品控", 2)
bullet("质检队列中录入检验量、合格数与不合格数。")
bullet("管理员处置：整条 PASS/返工/报废，或「按数量拆分」（如 7 合格 + 2 返工 + 1 报废）。")

heading("4.5 包装", 2)
bullet("包装队列中填写本次包装数量，系统自动编号（第 N 批）。")
bullet("十分钟内可撤销最近一批，数量回退并写入审计。")

# ---------------------------------------------------------------- 五、交付与 F
heading("五、交付内容与 14 项 F 扩展", 1)

heading("5.1 M 必做范围", 2)
paragraph("五角色、七工位、完整状态机与数量闸门；订单、采购、到货、生产、质检、包装、发货、库存、财务、异常、消息、通知、审计；四套界面风格 × 明暗模式；一键启动/重启、自动迁移、备份恢复、归档。")

heading("5.2 14 项 F 扩展", 2)
table(
    ["编号", "能力", "入口", "一句话演示"],
    [
        ["R01", "账户生命周期", "基础数据 → 员工", "改角色即踢掉旧会话；可单独撤销会话"],
        ["R02", "配件多供应商", "基础数据 → 配件 → 供应关系", "维护参考价/交期/默认供应商，采购自动带出"],
        ["R07", "生产扩展", "订单详情 → 生产任务", "超量授权、任意顺序回流、工艺档案"],
        ["R09", "质检混合处置", "订单详情 → 质检处置", "按数量拆分返工/报废；20% 阈值提醒"],
        ["R10", "包装多批次/今日累计", "订单详情 / 看板", "第 N 批编号；今日包装统计"],
        ["R12", "十分钟安全撤销", "订单详情 → 包装/发货记录", "十分钟内撤销最近一条，数量回退"],
        ["R16", "阶段耗时投影", "订单详情 → 阶段耗时投影", "每段停留时长、瓶颈、返工次数"],
        ["R17", "附件多层级", "订单 / 采购 / 生产", "三级附件，软删除 + 定期清理"],
        ["R18", "Excel 批量导入", "系统设置 → 批量导入", "模板 → 预览逐行校验 → 整批写入"],
        ["R19", "多报表导出", "系统设置 → 报表导出", "采购/生产/质检/发货 × xlsx/docx/pdf"],
        ["R20", "通知分类与调度", "通知中心", "业务/交期/系统分类，定时补执行不重复"],
        ["R21", "经营分析", "看板 → 经营分析", "时间/部门筛选，按期交付率、不良率等"],
        ["R22", "异常分类与预计时间", "现场异常", "分类筛选、受理填 ETA、超期标记"],
        ["R23", "审计管理", "审计日志", "组合检索、CSV/XLSX 导出、保留策略"],
    ],
    widths=[1.3, 4.1, 4.6, 6.0],
    font_size=8.5,
)
paragraph("边界说明：R01 的「受控设备绑定」为范围矩阵中的可选能力，未实现；R09 的报废原因记录在处置备注，未强制必填。", 8.5, False, MUTED)

heading("5.3 用户追加能力", 2)
paragraph("多部门并行、12 小时待采购撤销、进行中撤回、软删除、批量发货/删除、内部消息、通知归档、订单流水与月报、全局搜索、现场建档、采购默认最近价、异常闭环、主题与动效。")

# ---------------------------------------------------------------- 六、质量证据
heading("六、质量证据", 1)
table(
    ["项目", "结果"],
    [
        ["后端集成测试", "116 / 116"],
        ["浏览器端到端", "5 / 5（五角色闭环、全局搜索、响应丢失重试）"],
        ["类型检查与构建", "通过"],
        ["CI（GitHub Actions）", "绿，0 告警"],
        ["迁移与幂等", "12 个迁移自动补齐；关键写操作同键重放不重复计数"],
        ["审计", "所有写操作与失败均落审计，前后值脱敏"],
    ],
    widths=[5.4, 10.6],
)
paragraph("证据目录：tests/evidence/ui（界面截图）与 tests/evidence/e2e（闭环截图）。")

picture(crop_copy(EVIDENCE / "dashboard-analytics.png", 300, 1280), 15.2, "图 1　业务看板：KPI、经营分析（时间范围 + 部门筛选）与趋势")
picture(crop_copy(EVIDENCE / "order-production-extras.png", 0, 1250, left=230), 15.2, "图 2　订单详情：产品明细与采购到货卡片")
picture(crop_copy(EVIDENCE / "order-stage-projection.png", 0, 1400, left=230), 15.2, "图 3　阶段耗时投影：每段停留时长、瓶颈与返工次数")
picture(crop_copy(EVIDENCE / "settings-import.png", 2110, 2660, left=240, right=1440), 14.5, "图 4　系统设置：批量导入（模板 → 预览 → 确认）")
picture(EVIDENCE / "part-suppliers.png", 14.5, "图 5　配件供应关系：参考价、交期与默认供应商")

# ---------------------------------------------------------------- 七、演示脚本
heading("七、现场演示脚本", 1)
paragraph("目标：让评委在最短时间内看到「闭环 + 数量闸门 + F 扩展 + 工程质量」。现场只点页面，不讲代码。")

heading("7.1 演示前准备（3 分钟）", 2)
bullet("双击「重启厂序.bat」，确认浏览器打开 http://127.0.0.1:8787。")
bullet("登录页右侧「演示身份」可一键填入账号，无需手打密码。")
bullet("若数据被改乱：停止 → 删除 data/factory.db → 启动，演示数据 30 秒恢复。")

heading("7.2 15 分钟主线", 2)
table(
    ["时间", "内容", "操作与预期"],
    [
        ["0–2 分", "看板与角色", "讲七工位与五角色；指出 KPI、经营分析均为真实数据"],
        ["2–5 分", "建单与采购", "建 10 件订单 → 建采购单（数量 10、单价 12）"],
        ["5–7 分", "到货分批", "切 logistics，先到 6 件、再到 4 件，展示累计与部分到货"],
        ["7–9 分", "生产反馈", "管理员下发任务 → 切 prod 反馈 4 + 6，进度 10/10"],
        ["9–11 分", "质检与混合处置", "切 qc 录入 10 件（7 合格 / 3 不合格）→ 管理员拆分 2 返工 + 1 报废"],
        ["11–13 分", "包装与撤销", "下发包装 → 切 pack 分 6 + 4 两批 → 十分钟内撤销一批"],
        ["13–14 分", "发货与撤销", "触发发货 → logistics 登记 → 管理员撤销，订单回落待发货"],
        ["14–15 分", "F 速览", "阶段投影、经营分析、批量导入、审计导出各点一下"],
    ],
    widths=[2.2, 3.6, 10.2],
    font_size=9,
)

heading("7.3 现场风险与兜底", 2)
table(
    ["风险", "兜底"],
    [
        ["建单选错字段", "直接用演示单 SO-DEMO-0004（生产中）/ SO-DEMO-0001（已完成）讲"],
        ["切角色太慢", "开两个浏览器窗口，分别登录 admin 与现场角色"],
        ["端口被占用", "重启脚本会自动停止旧进程；仍失败看 data/logs/server.err.log"],
        ["数据被改乱", "删 data/factory.db 后重启，30 秒恢复"],
        ["网络不可用", "系统完全本地运行，断网不影响"],
        ["被问多产品", "如实说明当前一单一产品，多产品需按行拆分，已列入路线图"],
    ],
    widths=[4.2, 11.8],
)

# ---------------------------------------------------------------- 八、问答
heading("八、常见问答", 1)
qa = [
    ("必做范围完成了吗？", "适用项全部完成并用测试锁定：五角色、七工位、状态机、数量闸门、审计、通知、异常、库存、财务、归档。R06 电镀、R18 导入在矩阵中 M 标注为不适用/可不提供，其中 R18 的 F 能力已主动补齐。"),
    ("F 扩展做了多少？", "14 项：R01、R02、R07、R09、R10、R12、R16、R17、R18、R19、R20、R21、R22、R23。每项有接口、页面、迁移（如需要）、集成测试与文档记录。"),
    ("没做哪些，为什么？", "R03 多产品、R04 多采购、R05 超量到货、R06 电镀、R08 部门范围、R11 按产品发货、R13/R14、R15、R24。共同点是都要改“订单级状态机 → 按行推进”或多一套业务域；选择不做空壳入口，并在路线图写明拆分步骤。"),
    ("R09 是部分实现吗？", "完成且兼容双模式：整条 PASS/REWORK/SCRAP 保留，新增按数量混合处置、20% 阈值、返工任务关联原 QC 与原生产任务。未强制报废原因必填，已标注边界。"),
    ("为什么用 SQLite，不怕并发吗？", "单机交付（现场双击即跑），SQLite 单文件、零运维、备份即复制。写入都在事务里且事务内重读数量，避免先读后写竞态；如需多实例可迁移 PostgreSQL。"),
    ("金额为什么用分？", "浮点会引入 0.1+0.2 误差；所有金额以整数分存储计算，展示时格式化。"),
    ("幂等怎么做的？", "关键写接口要求 Idempotency-Key：同键同内容重放返回原结果，同键不同内容 409，进行中 409。演示中“响应丢失但实际成功”的请求重试不会重复计数。"),
    ("前端能直接改状态吗？", "不能。只有后端在业务事务里推进状态；没有改状态接口，直接 PATCH 返回 409，页面读取的是后端投影。"),
    ("审计能改吗？", "不能。审计只追加，修改/删除返回 409；支持检索、导出与保留策略，清理动作本身也写审计。"),
    ("时区怎么处理？", "业务日期统一按 Asia/Shanghai 计算自然日（交期、今日累计、提醒去重），数据库存 UTC ISO 时间。"),
    ("权限怎么隔离？", "角色 + 部门双重校验：现场角色只能看/处理本部门任务，跨部门 403/404；管理员不绑定部门。停用、重置密码、改角色都会让旧会话立即失效。"),
    ("附件安全吗？", "白名单 + MIME + 文件头魔数三重校验，单文件 20MB；下载需管理员会话；删除为软删除，下载立即 404，物理文件按保留期清理。"),
    ("密码怎么存？", "加盐哈希，数据库不存明文；管理员只能重置，不能查看原密码。"),
    ("测试怎么保证？", "后端 116 个集成用例覆盖数量闸门、幂等、权限、异常分支；Playwright 5 个场景覆盖五角色闭环、全局搜索、响应丢失重试；CI 在 Ubuntu 上执行 typecheck + 测试 + 构建。"),
    ("改完代码白屏？", "静态资源哈希在启动时注册，构建后必须重启；提供重启脚本与 npm run restart，启动时自动补齐迁移。"),
    ("为什么没有 ORM？", "业务查询以报表与锁量为主，手写 SQL 更直观可控；所有 SQL 参数化，迁移按文件名只增不改。"),
    ("四套主题会互相污染吗？", "主题通过 CSS 变量 + data-style/data-theme 切换，登录页与业务页做过特异性加固，四套主题 × 明暗均截图验证。"),
    ("后续最想做什么？", "按顺序：R03 多产品（采购按行 → 闸门按行 → 状态汇总）→ R05 超量到货 → R24 持久队列 → R06 电镀链路。"),
    ("现场数据乱了怎么办？", "停止 → 删除 data/factory.db → 启动，30 秒恢复演示数据。"),
    ("端口 8787 被占用？", "重启脚本会先停旧进程；仍冲突则改 .env 的 PORT 后重启，日志在 data/logs/。"),
    ("断网能用吗？", "能。系统完全本地运行，不依赖外部服务。"),
]
for index, (question, answer) in enumerate(qa, start=1):
    rich([(f"Q{index}　{question}", True, GREEN)], 10, space_after=2, space_before=6)
    paragraph(answer, 10, space_after=4, indent=0.5)

# ---------------------------------------------------------------- 九、限制与路线
heading("九、已知限制与后续路线", 1)
table(
    ["限制", "影响", "计划"],
    [
        ["一单一产品（R03）", "多产品订单无法走完整履约", "采购按行拆分 → 闸门按行 → 状态汇总，约 3–4 轮"],
        ["多采购/电镀（R04/R06）", "无电镀成本链路", "依赖 R03 与工序档案"],
        ["超量到货（R05）", "到货不能超采购量", "可复用生产超量授权的模式"],
        ["部门范围历史（R08）", "权限只看当前部门", "需部门变更历史表"],
        ["持久同步队列（R24）", "断网结果未知只在内存提示", "可落 localStorage + 恢复重试"],
        ["单机架构", "不支持多实例并发写", "SQLite 适合单机演示；生产可换 Postgres"],
    ],
    widths=[4.6, 5.6, 5.8],
    font_size=9,
)

# ---------------------------------------------------------------- 附录
heading("附录：账号、路径与文档索引", 1)
table(
    ["项目", "内容"],
    [
        ["演示账号", "admin / logistics / prod / prod2 / qc / pack"],
        ["统一密码", "Demo@2026"],
        ["地址", "http://127.0.0.1:8787"],
        ["数据库", "data/factory.db"],
        ["日志", "data/logs/server.out.log / server.err.log"],
        ["启动脚本", "启动厂序.bat / 重启厂序.bat / 停止厂序.bat"],
    ],
    widths=[4.2, 11.8],
)
paragraph("相关文档：docs/答辩/01-答辩手册.md、02-演示脚本.md、03-常见问答.md；功能状态见 docs/feature-status.md；F 汇总见 docs/f-extension-summary.md。", 9, False, MUTED, space_before=4)

OUT.parent.mkdir(parents=True, exist_ok=True)
doc.save(OUT)
print(f"saved: {OUT}")
