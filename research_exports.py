"""Portable research outputs generated from the saved manuscript."""
import io
import csv
import math
import re
import textwrap


SECTION_NAMES = {
    "abstract","introduction","search methods","methods","findings","results","discussion","limitations","conclusion","references",
    "abstrak","pendahuluan","metode penelusuran","metode penelitian","hasil sintesis","hasil penelitian",
    "pembahasan","keterbatasan","kesimpulan","daftar pustaka"
}
ESCAPES = dict(zip("\\{}$&#_%~^", (
    r"\textbackslash{}",r"\{",r"\}",r"\$",r"\&",r"\#",r"\_",r"\%",r"\textasciitilde{}",r"\textasciicircum{}"
)))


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


def tex(value):
    return "".join(ESCAPES.get(ch,ch) for ch in value if ch.isprintable())


def latex(title, entries, poster=False):
    def paragraphs(lines):
        return "\n\n".join(tex(line) for line in lines)
    blocks = [r"\section*{"+tex(name)+"}\n"+paragraphs(lines) for name,lines in entries]
    packages = [r"\usepackage{fontspec}",r"\setmainfont{Latin Modern Roman}"]
    if poster:
        packages += [r"\usepackage[a1paper,landscape,margin=20mm]{geometry}",r"\usepackage{multicol}",r"\setlength{\columnsep}{15mm}"]
        body = "\n".join([r"\begin{center}",r"{\Huge\bfseries "+tex(title)+"}",r"\end{center}",
                           r"\begin{multicols}{3}",r"\Large",*blocks,r"\end{multicols}"])
    else:
        packages += [r"\usepackage[a4paper,margin=25mm]{geometry}",r"\usepackage[hidelinks]{hyperref}"]
        body = "\n".join([r"\title{"+tex(title)+"}",r"\author{}",r"\date{}",r"\maketitle",*blocks])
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
    if fmt=="pptx":
        return slides(title,entries),"application/vnd.openxmlformats-officedocument.presentationml.presentation",stem+".pptx"
    poster=fmt=="poster"
    return latex(title,entries,poster),"application/x-tex",stem+("-poster.tex" if poster else ".tex")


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


def revise_excerpt(text, operation, language):
    from collections import Counter
    import intelligence

    operations={"polish":"improve academic clarity and grammar","paraphrase":"rephrase in academic language",
                "summarize":"shorten while retaining essential meaning","translate":"translate into the requested language"}
    if operation not in operations or language not in ("Indonesia","English") or not isinstance(text,str) or not 5<=len(text.strip())<=4000:
        raise ValueError("Pilih aksi dan bahasa, lalu masukkan 5–4.000 karakter.")
    result=intelligence._ask("Edit the excerpt only. Do not invent claims, change numerical values, add citations, or drop existing numbered citation markers. "
                             "Keep the language except when translating. Return JSON {text:string}.",
                             {"action":operations[operation],"language":language,"excerpt":text})
    revised=result.get("text")
    if not isinstance(revised,str) or not 1<=len(revised.strip())<=8000:
        raise ValueError("Model belum menghasilkan revisi yang bisa ditinjau.")
    markers=r"\[\d+(?:\s*[,–-]\s*\d+)*\]"
    counts=lambda excerpt:Counter(s.replace(" ","") for s in re.findall(markers,excerpt))
    if counts(text)!=counts(revised):
        raise ValueError("Usulan AI mengubah penanda sitasi. Coba potongan lain.")
    return revised.strip()
