"""Run the PlagCheck engine through Litreva without a second HTTP service."""
import ctypes
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from threading import Lock

import intelligence

_RUN = Lock()


def check(text, semantic=False, strip_citations=True):
    if not isinstance(text,str) or not text.strip() or len(text)>300_000:
        raise ValueError("Isi naskah hingga 300.000 karakter.")
    if semantic and not intelligence.provider_info()["embedding_model"]:
        raise ValueError("Atur model embedding di Home → Penyedia AI.")
    data = Path(os.environ.get("LITREVA_DATA",Path(__file__).parent/"data")).resolve()
    root = Path(os.environ.get("LITREVA_PLAGCHECK_ROOT",data.parent.parent/"output"/"PlagCheck-Lokal")).resolve()
    runtime = os.environ.get("LITREVA_PLAGCHECK_PYTHON")
    if not runtime and getattr(sys,"frozen",False):
        try:
            runtime = (root/"python-runtime.txt").read_text(encoding="utf-8").strip()
        except OSError:
            runtime = None
    runtime = runtime or (sys.executable if not getattr(sys,"frozen",False) else None)
    if not (runtime and Path(runtime).is_file() and (root/"core"/"engine.py").is_file()
            and (root/"corpus").is_dir() and (root/".windows-deps").is_dir()):
        raise ValueError("Berkas mesin PlagCheck lokal belum lengkap. Periksa folder PlagCheck-Lokal.")
    worker = Path(__file__).with_name("plagcheck_worker.py")
    settings = {"text":text,"semantic":semantic,"strip_citations":strip_citations}
    environment = dict(os.environ)
    if semantic:
        for name in ("LITREVA_AI_URL","LITREVA_AI_KEY","LITREVA_AI_MODEL","LITREVA_EMBED_MODEL","LITREVA_VISION_MODEL"):
            environment[name]=intelligence.provider_value(name)
    environment.update(PYTHONPATH=os.pathsep.join((str(root/".windows-deps"),str(root))),PYTHONUTF8="1")
    if not semantic:
        environment.pop("LITREVA_AI_KEY",None)
    if not _RUN.acquire(blocking=False):
        raise ValueError("PlagCheck sedang menjalankan pemeriksaan lain. Coba lagi setelah selesai.")
    try:
        frozen_windows = os.name=="nt" and getattr(sys,"frozen",False)
        if frozen_windows:
            ctypes.windll.kernel32.SetDllDirectoryW(None)
        try:
            process = subprocess.Popen([str(runtime),str(worker),str(root)],cwd=root,env=environment,
                                       stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                                       creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        finally:
            if frozen_windows:
                ctypes.windll.kernel32.SetDllDirectoryW(sys._MEIPASS)
        try:
            stdout,_ = process.communicate(json.dumps(settings,ensure_ascii=False).encode(),
                                           timeout=1800 if semantic else 900)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
            raise ValueError("Pemeriksaan PlagCheck melewati batas waktu.") from None
        result=json.loads(stdout)
    except (OSError,json.JSONDecodeError):
        raise ValueError("Mesin PlagCheck lokal gagal berjalan. Periksa berkas dependensi.") from None
    finally:
        _RUN.release()
    if isinstance(result,dict) and result.get("error"):
        raise ValueError(result["error"])
    if not isinstance(result,dict):
        raise ValueError("Format laporan PlagCheck tidak dikenal.")
    score=result.get("overall_score")
    matches=result.get("matches")
    counts={key:result.get(key) for key in ("corpus_size","flagged_paragraphs","total_paragraphs")}
    if (type(score) not in (int,float) or not 0<=score<=1 or not math.isfinite(score)
            or not isinstance(matches,list) or any(type(n) is not int or n<0 for n in counts.values())):
        raise ValueError("Format laporan PlagCheck tidak dikenal.")
    if not counts["corpus_size"]:
        raise ValueError("Korpus pembanding PlagCheck kosong.")
    fields=("query_text","matched_text","source_title","source_url","source_type")
    items=[{key:str(match.get(key) or "")[:1800] for key in fields}
           for match in matches[:120] if isinstance(match,dict)]
    return {"score":score,"matches":items,"match_count":len(matches),"semantic":semantic,
            "strip_citations":strip_citations,"checked_at":datetime.now(timezone.utc).isoformat(),
            "method":"semantic" if semantic else "fast",
            "coverage":"local_plagcheck_corpus",**counts}
