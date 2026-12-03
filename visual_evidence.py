"""Human-reviewed extraction from a crop of a known PDF page."""
import base64
import binascii
from io import BytesIO
import uuid

from PIL import Image, ImageOps, UnidentifiedImageError

import intelligence


def normalize(file):
    if not isinstance(file,str) or len(file)>7_000_000:
        raise ValueError("Gunakan PNG atau JPEG hingga 5 MB.")
    try:
        raw=base64.b64decode(file,validate=True)
        if len(raw)>5_000_000:
            raise ValueError()
        with Image.open(BytesIO(raw),formats=("PNG","JPEG")) as source:
            if source.width*source.height>16_000_000 or getattr(source,"n_frames",1)!=1:
                raise ValueError()
            img=ImageOps.exif_transpose(source)
            img.thumbnail((1920,1920))
            output=BytesIO()
            img.convert("RGB").save(output,"JPEG",quality=92,optimize=True)
    except (binascii.Error,UnidentifiedImageError,Image.DecompressionBombError,OSError,TypeError,ValueError):
        raise ValueError("Gambar tidak dapat dibaca. Gunakan satu PNG atau JPEG hingga 5 MB dan 16 megapiksel.") from None
    return base64.b64encode(output.getvalue()).decode("ascii")


def propose(image, question):
    model=intelligence.provider_info().get("vision_model")
    if not model:
        raise ValueError("Atur model vision melalui Home → Penyedia AI.")
    result=intelligence._ask(
        "Read the supplied image. Copy only legible labels, numbers, units and mathematical symbols. "
        "Use plain-text or LaTeX for the transcription. Do not reconstruct missing labels or infer unseen values. "
        "Return {value:string,transcript:string}. Return empty strings when illegible.",
        {"question":question},model=model,image="data:image/jpeg;base64,"+image)
    return {key:(result[key].strip()[:limit] if isinstance(result.get(key),str) else "")
            for key,limit in (("value",1200),("transcript",2600))}


def accept(project, paper_id, column, page, image, value, transcript):
    records=project["methods"].setdefault("visualEvidence",{})
    if len(records)>=24 or sum(len(row.get("image","")) for row in records.values())+len(image)>16_000_000:
        raise ValueError("Proyek mencapai kapasitas visual. Gunakan proyek terpisah untuk cuplikan tambahan.")
    ident=uuid.uuid4().hex
    records[ident]={"paper_id":paper_id,"column":column,"page":page,"image":image,"value":value,"transcript":transcript,
                    "approved":True}
    project["cells"]=[row for row in project["cells"] if (row["paper_id"],row["column"])!=(paper_id,column)]
    project["cells"].append({"paper_id":paper_id,"column":column,"page":page,"quote":transcript,
                             "value":value,"visual_id":ident,"manual":True,"source":"visual","status":"found"})
    for claim in project["claims"]:
        if claim.get("paper_id")==paper_id:
            claim["stale"]=True
