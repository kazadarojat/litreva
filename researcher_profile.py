"""Local researcher profiles and Litreva ID exports."""

import base64
from copy import deepcopy
from html import escape
import io
from unicodedata import category

from PIL import Image, ImageOps

from profile_sample import SAMPLE

FIELDS = {"headline": 200, "institution": 200, "location": 120, "bio": 4000, "bio_en": 4000}
IDENTIFIERS = ("Scopus Author ID", "Web of Science ID", "Google Scholar ID", "SINTA ID")


def avatar(value):
    if not isinstance(value, dict):
        raise ValueError("Pilihan avatar tidak valid.")
    kind, content = value.get("kind"), value.get("value", "")
    if kind == "initials":
        return {"kind":kind, "value":""}
    if kind == "emoji":
        if not isinstance(content,str) or not 1 <= len(content) <= 12 or not any(category(ch)=="So" for ch in content) or any(category(ch)[0] in "LN" for ch in content):
            raise ValueError("Masukkan satu emoji, misalnya 🎓.")
        return {"kind":kind, "value":content}
    if kind == "photo":
        if not isinstance(content,str) or len(content)>8_000_000:
            raise ValueError("Ukuran gambar terlalu besar. Gunakan gambar hingga 5 MB.")
        try:
            with Image.open(io.BytesIO(base64.b64decode(content, validate=True))) as image:
                if image.format not in {"JPEG","PNG","WEBP"} or image.width*image.height>30_000_000:
                    raise ValueError("Gunakan JPG, PNG, atau WebP hingga 30 megapiksel.")
                fitted=ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), (384,384))
                output=io.BytesIO()
                fitted.save(output,format="JPEG",quality=87)
                return {"kind":kind,"value":base64.b64encode(output.getvalue()).decode()}
        except (OSError, Image.DecompressionBombError) as exc:
            raise ValueError("Gambar tidak dapat dibaca.") from exc
    raise ValueError("Jenis avatar tidak dikenal.")


def update(data):
    values={key:str(data.get(key,"")).strip() for key in FIELDS}
    if any(len(values[key])>limit for key,limit in FIELDS.items()):
        raise ValueError("Isian profil melampaui panjang yang tersedia.")
    terms=str(data.get("keywords","")).split(",")
    values["keywords"]=list(dict.fromkeys(term.strip()[:120] for term in terms if term.strip()))[:50]
    values["identifiers"]={label:str(data.get(label,"")).strip()[:120] for label in IDENTIFIERS if data.get(label)}
    if "avatar" in data:
        values["avatar"]=avatar(data["avatar"])
    return values


def view(user, custom, record):
    sample = deepcopy(SAMPLE) if custom.get("sample") else {}
    record=record or {}
    identifiers=dict(sample.get("identifiers",{})) | custom.get("identifiers",{})
    if record.get("orcid"):
        identifiers["ORCID"]=record["orcid"]
    if record.get("scopus"):
        identifiers["Scopus Author ID"]=", ".join(record["scopus"])
    affiliations=[" · ".join(str(entry[key]) for key in ("organization","role","department","country","start","end") if entry.get(key))
                  for entry in record.get("employment",[])]
    return {**sample,**custom,"id":"LIT-"+user["id"].upper(),"name":record.get("name") or user["name"],
            "demo":bool(sample),"has_avatar":"avatar" in custom,
            "identifiers":identifiers,"keywords":list(dict.fromkeys(custom.get("keywords",sample.get("keywords",[]))+record.get("keywords",[]))),
            "location":custom.get("location") or ", ".join(record.get("countries",[])) or sample.get("location",""),
            "avatar":custom.get("avatar",{"kind":"initials","value":""}),
            "metrics":sample.get("metrics",{}), "works":record.get("works",sample.get("works",[])),
            "sections":{**sample.get("sections",{}),**({"Afiliasi akademik":affiliations} if affiliations else {}),
                        "Email publik":record.get("emails",[])}}


def sections(profile):
    split=lambda key: [line.strip() for line in profile.get(key,"").splitlines() if line.strip()]
    return {
        "Biografi akademik":split("bio"),
        "Biography":split("bio_en"),
        "Identitas akademik":[f"{name}: {value}" for name,value in profile["identifiers"].items()],
        "Kata kunci":profile.get("keywords",[]),
        "Metrik riset":[f"{name}: {value}" for name,value in profile["metrics"].items()],
        "Publikasi":[" · ".join(str(work[key]) for key in ("year","title","journal","type","doi") if work.get(key)) for work in profile["works"]],
        **profile["sections"],
    }


def markdown(profile):
    heading=["# Litreva ID", "", "## "+profile["name"], "", "**ID:** "+profile["id"]]
    heading.extend(profile[key] for key in ("headline","institution","location") if profile.get(key))
    if profile.get("demo"):
        heading.extend(["","> Profil simulasi. Identitas, publikasi, metrik, dan afiliasi merupakan data contoh."])
    for label, rows in sections(profile).items():
        if rows:
            heading.extend(["", "### "+label, "", *("- "+row for row in rows)])
    return ("\n".join(heading)+"\n").encode("utf-8")


def pdf(profile):
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.pagesizes import A4
    from reportlab.platypus import Image as PdfImage, Paragraph, SimpleDocTemplate, Spacer

    styles=getSampleStyleSheet()
    teal=colors.HexColor("#047A6B")
    styles["Heading2"].textColor=teal
    body=ParagraphStyle("ProfileBody",parent=styles["BodyText"],leading=15,spaceAfter=5)
    title=ParagraphStyle("ProfileTitle",parent=styles["Title"],textColor=teal,alignment=0)
    output=io.BytesIO()
    doc=SimpleDocTemplate(output,pagesize=A4,leftMargin=42,rightMargin=42,topMargin=44,bottomMargin=44,
                          title="Litreva ID | "+profile["name"])
    story=[Paragraph("LITREVA ID",title),Paragraph(escape(profile["name"]),styles["Heading1"]),
           Paragraph(escape(profile["id"]),body)]
    if profile.get("avatar",{}).get("kind")=="photo":
        image=PdfImage(io.BytesIO(base64.b64decode(profile["avatar"]["value"])),62,62)
        image.hAlign="LEFT"
        story.extend([image,Spacer(1,8)])
    for key in ("headline","institution","location"):
        if profile.get(key):
            story.append(Paragraph(escape(profile[key]),body))
    if profile.get("demo"):
        story.append(Paragraph("Profil simulasi. Publikasi, metrik, dan afiliasi merupakan data contoh.",body))
    for label,rows in sections(profile).items():
        if rows:
            story.append(Paragraph(escape(label),styles["Heading2"]))
            story.extend(Paragraph(escape(str(row)),body) for row in rows)
    def footer(canvas, document):
        canvas.setStrokeColor(teal)
        canvas.line(42,33,553,33)
        canvas.setFont("Helvetica",8)
        canvas.drawString(42,21,"Litreva ID")
        canvas.drawRightString(553,21,str(document.page))
    doc.build(story,onFirstPage=footer,onLaterPages=footer)
    return output.getvalue()
