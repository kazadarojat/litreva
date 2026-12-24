"""Portable research outputs generated from the saved manuscript."""
import io
import csv
import base64
import binascii
import math
import re
import textwrap
from html import escape


SECTION_NAMES = {
    "abstract","introduction","search methods","methods","findings","results","discussion","limitations","conclusion","references",
    "abstrak","pendahuluan","metode penelusuran","metode penelitian","hasil sintesis","hasil penelitian",
    "pembahasan","keterbatasan","kesimpulan","daftar pustaka"
}
ESCAPES = dict(zip("\\{}$&#_%~^", (
    r"\textbackslash{}",r"\{",r"\}",r"\$",r"\&",r"\#",r"\_",r"\%",r"\textasciitilde{}",r"\textasciicircum{}"
)))


# Author statements journals ask for: field, Indonesian heading, English heading.
STATEMENTS = (
    ("ethics","Persetujuan etik","Ethics approval"),
    ("contributions","Kontribusi penulis","Author contributions"),
    ("funding","Pendanaan","Funding"),
    ("conflicts","Konflik kepentingan","Competing interests"),
    ("data","Ketersediaan data","Data availability"),
    ("ai_use","Penggunaan AI","Use of AI tools"),
)


def indonesian(state):
    return str(state.get("language") or "").strip().lower() in {"","id","indonesia","indonesian","bahasa indonesia"}


def statements(state):
    """Filled author statements as (heading, lines) in the manuscript language."""
    saved=((state.get("methods") or {}).get("manuscript") or {}).get("statements") or {}
    return [(local if indonesian(state) else english,
             [line.strip() for line in str(saved[key]).splitlines() if line.strip()])
            for key,local,english in STATEMENTS if str(saved.get(key) or "").strip()]


def sections(project):
    title = project.get("name") or "Litreva"
    draft = str(project.get("draft") or "").strip()
    if not draft:
        raise ValueError("Simpan naskah sebelum membuat keluaran riset.")
    outline = project.get("outline") or []
    if isinstance(outline,str):
        outline=outline.splitlines()
    known = SECTION_NAMES | {x.lstrip("# ").casefold().strip() for x in outline}
    result = []
    current = ["Manuskrip",[]]
    for index, original in enumerate(draft.splitlines()):
        line = original.strip()
        heading = re.match(r"^#{1,6}\s+(.+)$",line)
        if index==0 and line.lstrip("# ").casefold()==title.casefold():
            continue
        if heading or line.casefold() in known:
            if current[1]:
                result.append(current)
            current=[heading[1] if heading else line,[]]
        elif line:
            current[1].append(line)
    if current[1]:
        result.append(current)
    if not result:
        raise ValueError("Isi naskah sebelum mengekspor.")
    return title,result


def with_statements(project, entries):
    """Place author statements ahead of the reference list."""
    position=next((i for i,(name,_) in enumerate(entries)
                   if name.casefold() in {"references","daftar pustaka"}),len(entries))
    return entries[:position]+[list(item) for item in statements(project)]+entries[position:]


def append_manuscript_material(document, state):
    from PIL import Image
    from docx.shared import Inches

    methods=state.get("methods") or {}
    front=methods.get("manuscript") or {}
    figures=methods.get("manuscriptFigures") or {}
    if not isinstance(figures,dict) or len(figures)>10:
        raise ValueError("Manuskrip mendukung hingga 10 figur ekspor.")
    labels=methods.get("translatedLabels") or {}
    if figures:
        document.add_heading(str(labels.get("figures") or ("Gambar" if indonesian(state) else "Figures"))[:60],1)
    for index,item in enumerate(figures.values(),1):
        if not isinstance(item,dict) or not isinstance(item.get("png"),str) or len(item["png"])>1_000_000:
            raise ValueError("Figur ekspor tidak valid.")
        try:
            data=base64.b64decode(item["png"],validate=True)
            with Image.open(io.BytesIO(data),formats=["PNG"]) as graphic:
                width,height=graphic.size
                if width*height>2_500_000:
                    raise ValueError("Dimensi figur ekspor terlalu besar.")
                graphic.verify()
            document.add_picture(io.BytesIO(data),width=Inches(min(6.1,6.4*width/height)))
        except (OSError,binascii.Error,Image.DecompressionBombError) as error:
            raise ValueError("Figur PNG tidak dapat dibaca. Tambahkan kembali dari halaman analisis.") from error
        caption=str(item.get("caption") or "")[:600]
        prefix=str(labels.get("figure") or ("Gambar" if indonesian(state) else "Figure"))[:40]
        document.add_paragraph(f"{prefix} {index}. {caption}",style="Caption")
    if front.get("includeAppraisal") and methods.get("appraisals"):
        document.add_heading(str(labels.get("appraisal") or "Critical appraisal")[:60],1)
        table=document.add_table(rows=1,cols=4)
        table.style="Table Grid"
        for cell,label in zip(table.rows[0].cells,("Study / Outcome","Instrument / Domain","Judgement","Evidence and rationale")):
            cell.text=str(labels.get(label) or label)[:100]
        for item in methods["appraisals"]:
            if not isinstance(item,dict):
                continue
            parts=(("title","outcome"),("instrument","version","domain"),("decision",),("source","quote","reason"))
            for cell,keys in zip(table.add_row().cells,parts):
                cell.text="\n".join(str(item[key])[:500] for key in keys if item.get(key))


def append_study_tables(document, state):
    """Generated tables, for reviews that include studies (off with includeTables: false)."""
    methods=state.get("methods") or {}
    kind=(methods.get("generation") or {}).get("kind")
    wanted=(methods.get("manuscript") or {}).get("includeTables")
    if wanted is False or (wanted is not True and kind not in ("systematic","scoping","meta")):
        return
    import manuscript
    prefix="Tabel" if indonesian(state) else "Table"
    for number,(title,header,rows,note) in enumerate(manuscript.tables(state),1):
        if not rows:
            continue
        document.add_heading(f"{prefix} {number}. {title}",2)
        table=document.add_table(rows=1,cols=len(header))
        table.style="Table Grid"
        for cell,value in zip(table.rows[0].cells,header):
            cell.text=manuscript._clean(value)
        for row in rows:
            for cell,value in zip(table.add_row().cells,row):
                cell.text=manuscript._clean(value)
        document.add_paragraph(note)


def manuscript_pdf(word_bytes):
    """Render the same styled paragraphs and resolved references as the Word export."""
    from docx import Document
    from docx.oxml.ns import qn
    from docx.table import Table as WordTable
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, LongTable, Paragraph, SimpleDocTemplate, TableStyle

    source=Document(io.BytesIO(word_bytes))
    body=ParagraphStyle("Manuscript",fontName="Times-Roman",fontSize=12,leading=18,spaceAfter=6,
                        allowWidows=0,allowOrphans=0)
    styles={
        "Title":ParagraphStyle("ArticleTitle",parent=body,fontName="Times-Bold",fontSize=20,leading=24,spaceAfter=12,keepWithNext=True),
        **{f"Heading {level}":ParagraphStyle(f"ArticleHeading{level}",parent=body,fontName="Times-Bold",
             fontSize=size,leading=size+4,spaceBefore=10,keepWithNext=True)
           for level,size in ((1,15),(2,13),(3,12))}
    }
    def markup(run):
        value=escape(run.text).replace("\n","<br/>")
        if run.italic:
            value="<i>"+value+"</i>"
        if run.bold:
            value="<b>"+value+"</b>"
        return value
    entries=[]
    content_width=A4[0]-50*mm
    small=ParagraphStyle("AppraisalCell",parent=body,fontSize=8.5,leading=11,spaceAfter=0)
    for block in source.iter_inner_content():
        if isinstance(block,WordTable):
            rows=[[Paragraph(escape(cell.text).replace("\n","<br/>"),small) for cell in row.cells] for row in block.rows]
            if rows:
                table=LongTable(rows,colWidths=[content_width/len(rows[0])]*len(rows[0]),repeatRows=1)
                table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#d1fae5")),
                    ("VALIGN",(0,0),(-1,-1),"TOP"),("GRID",(0,0),(-1,-1),.35,colors.lightgrey)]))
                entries.append(table)
            continue
        for blip in block._p.xpath(".//a:blip"):
            part=block.part.related_parts[blip.get(qn("r:embed"))]
            graphic=Image(io.BytesIO(part.blob))
            scale=min(content_width/graphic.imageWidth,160*mm/graphic.imageHeight)
            graphic.drawWidth=graphic.imageWidth*scale
            graphic.drawHeight=graphic.imageHeight*scale
            graphic.keepWithNext=True
            entries.append(graphic)
        if block.text.strip():
            entries.append(Paragraph("".join(map(markup,block.runs)) or escape(block.text),styles.get(block.style.name,body)))
    stream=io.BytesIO()
    document=SimpleDocTemplate(stream,pagesize=A4,leftMargin=25*mm,rightMargin=25*mm,
                               topMargin=25*mm,bottomMargin=25*mm,title=source.core_properties.title,
                               author=source.core_properties.author)
    def footer(canvas, doc):
        canvas.setFont("Times-Roman",10)
        canvas.drawCentredString(A4[0]/2,14*mm,str(doc.page))
    document.build(entries,onFirstPage=footer,onLaterPages=footer)
    return stream.getvalue()


def tex(value):
    return "".join(ESCAPES.get(ch,ch) for ch in value if ch.isprintable())


def latex_table(title, header, rows, note):
    width=round(0.95/len(header),3)
    column=r">{\raggedright\arraybackslash}p{"+f"{width}"+r"\linewidth}"
    line=lambda row:" & ".join(tex(" ".join(str(value).split())) for value in row)+r" \\"
    return "\n".join([r"\subsection*{"+tex(title)+"}",r"{\small\begin{longtable}{"+column*len(header)+"}",r"\hline",
                      line(header),r"\hline",r"\endhead",*map(line,rows),r"\hline",r"\end{longtable}}",tex(note)])


def latex(title, entries, poster=False, front=None, tables=()):
    front=front or {}
    def paragraphs(lines):
        return "\n\n".join(tex(line) for line in lines)
    blocks = [r"\section*{"+tex(name)+"}\n"+paragraphs(lines) for name,lines in entries]
    blocks += [latex_table(*table) for table in tables if table[2]]
    packages = [r"\usepackage{fontspec}",r"\setmainfont{Latin Modern Roman}"]
    if tables:
        packages += [r"\usepackage{longtable}",r"\usepackage{array}"]
    author=r" \\ ".join(tex(line.strip()) for key in ("authors","affiliation")
                        for line in str(front.get(key) or "").splitlines() if line.strip())
    if str(front.get("keywords") or "").strip():
        blocks.insert(1 if blocks else 0,r"\noindent\textbf{Keywords:} "+tex(" ".join(str(front["keywords"]).split())))
    if poster:
        packages += [r"\usepackage[a1paper,landscape,margin=20mm]{geometry}",r"\usepackage{multicol}",r"\setlength{\columnsep}{15mm}"]
        body = "\n".join([r"\begin{center}",r"{\Huge\bfseries "+tex(title)+"}",r"\end{center}",
                           r"\begin{multicols}{3}",r"\Large",*blocks,r"\end{multicols}"])
    else:
        packages += [r"\usepackage[a4paper,margin=25mm]{geometry}",r"\usepackage[hidelinks]{hyperref}"]
        body = "\n".join([r"\title{"+tex(title)+"}",r"\author{"+author+"}",r"\date{}",r"\maketitle",*blocks])
    return "\n".join([r"% Compile using LuaLaTeX or XeLaTeX.",r"\documentclass[11pt]{article}",
                     *packages,r"\begin{document}",body,r"\end{document}",""]).encode("utf-8")


def slides(title, entries):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt

    deck=Presentation()
    deck.slide_width,deck.slide_height=Inches(13.333),Inches(7.5)
    slide=deck.slides.add_slide(deck.slide_layouts[0])
    slide.shapes.title.text=title
    slide.placeholders[1].text="Presentasi riset"
    for heading,lines in entries:
        wrapped=[chunk for line in lines for chunk in textwrap.wrap(line,width=96,break_long_words=True,
                                                                     break_on_hyphens=False) or [""]]
        for offset in range(0,len(wrapped),8):
            slide=deck.slides.add_slide(deck.slide_layouts[1])
            slide.shapes.title.text=heading+(f" · {offset//8+1}" if offset else "")
            frame=slide.placeholders[1].text_frame
            frame.clear()
            frame.word_wrap=True
            for i,text in enumerate(wrapped[offset:offset+8]):
                paragraph=frame.add_paragraph() if i else frame.paragraphs[0]
                paragraph.text=text
                paragraph.font.size=Pt(18)
                paragraph.font.color.rgb=RGBColor.from_string("193B32")
    stream=io.BytesIO()
    deck.save(stream)
    return stream.getvalue()


def export(project, fmt, stem):
    title, entries=sections(project)
    if fmt=="latex":
        entries=with_statements(project,entries)
    if fmt=="pptx":
        return slides(title,entries),"application/vnd.openxmlformats-officedocument.presentationml.presentation",stem+".pptx"
    poster=fmt=="poster"
    front=(project.get("methods") or {}).get("manuscript") or {}
    tables=()
    kind=((project.get("methods") or {}).get("generation") or {}).get("kind")
    if not poster and front.get("includeTables") is not False and (front.get("includeTables") is True or kind in ("systematic","scoping","meta")):
        import manuscript
        tables=manuscript.tables(project)
    return latex(title,entries,poster,front,tables),"application/x-tex",stem+("-poster.tex" if poster else ".tex")


TRANSLATION_LANGUAGES={"id":"Indonesia","en":"English","es":"Español","fr":"Français","de":"Deutsch","pt":"Português"}


def translate_units(items, target):
    import intelligence
    if target not in TRANSLATION_LANGUAGES:
        raise ValueError("Pilih bahasa sasaran.")
    if (not isinstance(items,list) or not 1<=len(items)<=80 or
        any(not isinstance(x,str) or len(x)>8000 for x in items) or sum(map(len,items))>22000):
        raise ValueError("Batch terjemahan terlalu besar.")
    response=intelligence._ask(
        "Translate each numbered item to the target language. Return JSON {items:[string]} with exactly one item per input, in order. "
        "Preserve all digits, decimals, signs, citations, identifiers and DOI strings exactly. For Markdown preserve pipe separators, "
        "leading heading markers, list numbers, paragraph breaks and link addresses. Leave blank strings unchanged. "
        "Do not add claims, explanations or new lines. Keep diagram labels concise. Preserve author names and published titles in references.",
        {"target":TRANSLATION_LANGUAGES[target],"items":items})
    translated=response.get("items")
    if not isinstance(translated,list) or len(translated)!=len(items):
        raise ValueError("Jumlah unit terjemahan tidak sesuai. Coba lagi.")
    for old,new in zip(items,translated):
        if not isinstance(new,str) or len(new)>10000 or bool(old.strip())!=bool(new.strip()):
            raise ValueError("Unit terjemahan kosong atau tidak valid.")
        if (re.findall(r"\d+(?:[.,]\d+)*",old)!=re.findall(r"\d+(?:[.,]\d+)*",new)
                or re.findall(r"\[@[^\]]+\]",old)!=re.findall(r"\[@[^\]]+\]",new)
                or old.count("|")!=new.count("|") or old.count("\n")!=new.count("\n")
                or re.match(r"^\s*#*",old).group()!=re.match(r"^\s*#*",new).group()
                or re.findall(r"https?://[^\s)]+",old)!=re.findall(r"https?://[^\s)]+",new)):
            raise ValueError("Terjemahan mengubah angka, tautan, atau struktur tabel. Coba lagi.")
    return translated


VISUAL_FORMATS = {"slides":(4,12), "figure":(3,6), "poster":(4,6)}


def generate_visual(project, kind, instruction, size=None):
    import intelligence

    if kind not in VISUAL_FORMATS:
        raise ValueError("Pilih slide, figur, atau poster.")
    minimum,maximum=VISUAL_FORMATS[kind]
    if kind=="slides":
        if type(size) is not int or not minimum<=size<=maximum:
            raise ValueError("Pilih jumlah slide antara 4 dan 12.")
        minimum=maximum=size
    draft=str(project.get("draft") or "").strip()
    references=[{"id":index,"title":paper["title"],"doi":paper.get("doi") or "",
                 "abstract":str(paper.get("abstract") or "")[:500]}
                for index,paper in enumerate(project.get("papers",[]),1)
                if paper.get("title") and paper.get("role")!="example"][:20]
    if not draft and not references:
        raise ValueError("Simpan manuskrip atau tambahkan publikasi ke Pustaka sebelum membuat visual.")
    methods=project.get("methods") or {}
    numeric=(methods.get("meta",{}).get("result") or {}).get("summary") or {}
    graph=methods.get("graph") or {}
    specifics={
        "slides":"Write a coherent deck with objectives, methods, results and conclusion. The cover is added separately.",
        "figure":"Write a conceptual sequence of connected evidence or workflow steps. Order the nodes meaningfully; links show sequence, not causality. Do not claim this is a statistical plot.",
        "poster":"Write research poster sections covering background, methods, results and conclusion. Include limitations if supported.",
    }
    proposal=intelligence._ask(
        "Produce a compact scientific visual. Use only the supplied manuscript, publication metadata and computed results. "
        "Do not invent data, authors, findings, citations or causal arrows. Explain gaps briefly. "
        "Return JSON {title:string, items:[{title:string, points:[string], refs:[integer]}]}. Use source IDs when applicable. "
        "Use at most three points per item, each 140 characters or fewer, and headings of at most 60 characters. "
        +specifics[kind],
        {"kind":kind,"min_items":minimum,"max_items":maximum,"project_title":project["name"],
         "language":project.get("language","Indonesia"),"instructions":str(instruction or "")[:800],
         "manuscript":draft[:20000],"publications":references,
         "saved_meta_analysis":{k:numeric[k] for k in ("effect","lo","hi","i2","tau2") if k in numeric},
         "saved_network":{"publications":len(graph.get("corpus",[])),"nodes":len(graph.get("nodes",[])),
                          "edges":len(graph.get("edges",[]))} if graph else {}})
    items=proposal.get("items")
    sources={row["id"]:row for row in references}
    if not isinstance(items,list) or not minimum<=len(items)<=maximum:
        raise ValueError(f"Penyedia harus menghasilkan {minimum}–{maximum} bagian visual.")
    output=[]
    for row in items:
        if not isinstance(row,dict) or not isinstance(row.get("title"),str) or not row["title"].strip():
            raise ValueError("Judul bagian visual belum valid.")
        points, refs=row.get("points"), row.get("refs",[])
        if (not isinstance(points,list) or not 1<=len(points)<=3 or
            any(not isinstance(point,str) or not point.strip() or len(point.strip())>160 for point in points) or
            not isinstance(refs,list) or any(type(ref) is not int or ref not in sources for ref in refs)):
            raise ValueError("Ringkasan atau sitasi pada bagian visual belum valid.")
        output.append({"title":row["title"].strip()[:64],"points":[point.strip() for point in points],"refs":list(dict.fromkeys(refs))})
    used={ref for row in output for ref in row["refs"]}
    front=methods.get("manuscript") or {}
    return {"kind":kind,"title":str(proposal.get("title") or project["name"])[:140],"items":output,
            "authors":str(front.get("authors") or "")[:300],
            "sources":[{k:row[k] for k in ("id","title","doi")} for ref,row in sources.items() if ref in used]}


def visual_export(visual):
    kind=visual["kind"]
    if kind=="slides":
        entries=[(item["title"],item["points"]+[("Referensi: "+", ".join(str(i) for i in item["refs"]))] if item["refs"]
                  else item["points"]) for item in visual["items"]]
        if visual["sources"]:
            entries.append(("Referensi",[f"[{row['id']}] {row['title']}"+(f" · DOI {row['doi']}" if row["doi"] else "")
                                         for row in visual["sources"]]))
        return slides(visual["title"],entries),"application/vnd.openxmlformats-officedocument.presentationml.presentation","slides.pptx"
    if kind!="poster":
        raise ValueError("Unduh figur melalui tombol SVG.")
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A1, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfgen import canvas
    from reportlab.platypus import Paragraph

    stream=io.BytesIO()
    width,height=landscape(A1)
    pdf=canvas.Canvas(stream,pagesize=(width,height))
    pdf.setTitle(visual["title"])
    teal=colors.HexColor("#047a6b")
    pdf.setFillColor(teal)
    pdf.rect(0,height-255,width,255,stroke=0,fill=1)

    def draw(text, x, top, available, font, size, color):
        style=ParagraphStyle("poster",fontName=font,fontSize=size,leading=size*1.22,textColor=color)
        paragraph=Paragraph(escape(text),style)
        _,length=paragraph.wrap(available,height)
        paragraph.drawOn(pdf,x,top-length)
        return top-length

    title_bottom=draw(visual["title"],80,height-46,width-160,"Helvetica-Bold",55,colors.white)
    if visual.get("authors"):
        draw(visual["authors"],80,title_bottom-10,width-160,"Helvetica",25,colors.white)
    column=(width-200)/3
    for index,item in enumerate(visual["items"]):
        x=60+index%3*(column+40)
        y=height-315-index//3*430
        y=draw(item["title"],x,y,column,"Helvetica-Bold",33,teal)-16
        for point in item["points"]:
            y=draw("• "+point,x,y,column,"Helvetica",24,colors.HexColor("#1f2937"))-12
        if item["refs"]:
            draw("Referensi: "+", ".join(map(str,item["refs"])),x,y,column,"Helvetica",17,teal)
    if visual["sources"]:
        y=160
        for index,item in enumerate(visual["sources"][:12]):
            if index==6:
                y=160
            x=60 if index<6 else width/2+20
            y=draw(f"[{item['id']}] "+item["title"],x,y,width/2-85,"Helvetica",13,colors.HexColor("#1f2937"))-3
    pdf.showPage()
    pdf.save()
    return stream.getvalue(),"application/pdf","poster.pdf"


def chart_data(text, separator):
    if separator not in (",",";","\t") or not isinstance(text,str) or len(text)>100_000:
        raise ValueError("Gunakan CSV atau TSV dengan batas 100.000 karakter.")
    rows=[row for row in csv.reader(io.StringIO(text),delimiter=separator) if any(cell.strip() for cell in row)]
    if not 2<=len(rows)<=41:
        raise ValueError("Sertakan header dan 1–40 baris data.")
    if any(len(row)!=2 for row in rows):
        raise ValueError("Masukkan dua kolom: label dan nilai numerik.")
    data=[]
    for i,(name,value) in enumerate(rows[1:],2):
        try:
            number=float(value.strip().replace(",",".") if separator!="," else value)
        except ValueError:
            number=math.nan
        if not name.strip() or not math.isfinite(number) or abs(number)>1e12:
            raise ValueError(f"Label atau angka pada baris {i} tidak valid.")
        data.append({"label":name.strip()[:100], "value":number})
    return {"columns":rows[0],"data":data}


REVISION_TONES = {
    "": "",
    "akademik": "formal academic register",
    "ringkas": "concise wording that keeps essential meaning",
    "mengalir": "smooth, natural narrative flow",
    "sederhana": "plain, accessible language for a broad academic audience",
    "formal": "formal professional tone",
}


def revise_excerpt(text, operation, language, tone=""):
    if isinstance(language, str):
        aliases = {"id":"Indonesia", "id-id":"Indonesia", "indonesia":"Indonesia",
                   "bahasa indonesia":"Indonesia", "en":"English", "en-us":"English",
                   "en-gb":"English", "english":"English", "inggris":"English", "bahasa inggris":"English"}
        language = aliases.get(language.strip().lower(), language)
    from collections import Counter
    import intelligence

    operations={"polish":"improve academic clarity and grammar","paraphrase":"rephrase in academic language",
                "summarize":"shorten while retaining essential meaning","translate":"translate into the requested language"}
    if tone is None:
        tone = ""
    if (operation not in operations or language not in ("Indonesia","English")
            or not isinstance(tone,str) or tone not in REVISION_TONES
            or not isinstance(text,str) or not 5<=len(text.strip())<=4000):
        raise ValueError("Pilih aksi, nada, dan bahasa, lalu masukkan 5–4.000 karakter.")
    if tone and operation not in ("paraphrase","polish"):
        raise ValueError("Nada hanya berlaku untuk parafrase atau penyuntingan bahasa.")
    style = REVISION_TONES[tone]
    result=intelligence._ask("Edit the excerpt only. Do not invent claims, change numerical values, add citations, or drop existing numbered citation markers. "
                             "Keep the language except when translating. Return JSON {text:string}.",
                             {"action":operations[operation],"language":language,
                              **({"style":style} if style else {}),"excerpt":text})
    revised=result.get("text")
    if not isinstance(revised,str) or not 1<=len(revised.strip())<=8000:
        raise ValueError("Model belum menghasilkan revisi yang bisa ditinjau.")
    markers=r"\[\d+(?:\s*[,–-]\s*\d+)*\]"
    counts=lambda excerpt:Counter(s.replace(" ","") for s in re.findall(markers,excerpt))
    if counts(text)!=counts(revised):
        raise ValueError("Usulan AI mengubah penanda sitasi. Coba potongan lain.")
    return revised.strip()


def continue_text(context, language="Indonesia", tone="", hint=""):
    if isinstance(language, str):
        aliases = {"id":"Indonesia", "id-id":"Indonesia", "indonesia":"Indonesia",
                   "bahasa indonesia":"Indonesia", "en":"English", "en-us":"English",
                   "en-gb":"English", "english":"English", "inggris":"English", "bahasa inggris":"English"}
        language = aliases.get(language.strip().lower(), language)
    import intelligence

    if tone is None:
        tone = ""
    if hint is not None and not isinstance(hint,str):
        raise ValueError("Arahan lanjutan tidak valid.")
    hint = " ".join(str(hint or "").split())[:300]
    if (language not in ("Indonesia","English") or not isinstance(tone,str) or tone not in REVISION_TONES
            or not isinstance(context,str) or not 20<=len(context.strip())<=6000):
        raise ValueError("Pilih bahasa dan nada, lalu sediakan konteks 20–6.000 karakter.")
    result=intelligence._ask("Continue the manuscript from the supplied context. Write one or two new paragraphs that follow "
                             "naturally from the last sentence. Match the context language except when told otherwise. "
                             "Do not invent data, statistics, numerical values, study details, or citations; do not add "
                             "numbered citation markers. If a claim needs a source, leave it for the author instead of "
                             "fabricating one. Return JSON {text:string}.",
                             {"language":language,
                              **({"style":REVISION_TONES[tone]} if tone else {}),
                              **({"direction":hint} if hint else {}),"context":context.strip()})
    continued=result.get("text")
    if not isinstance(continued,str) or not 10<=len(continued.strip())<=4000:
        raise ValueError("Model belum menghasilkan lanjutan paragraf yang bisa ditinjau.")
    if re.search(r"\[\d+(?:\s*[,–-]\s*\d+)*\]",continued):
        raise ValueError("Usulan AI menambahkan penanda sitasi. Tinjau ulang atau tulis sitasi secara manual.")
    return continued.strip()
