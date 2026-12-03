"""Persistent, project-scoped embeddings for the local reference library."""
from contextlib import closing
import hashlib
import json
import math
import os
import sqlite3

import intelligence


BATCH = 32


def corpus(papers):
    return [(paper["id"],paper["title"],paper.get("abstract") or "") for paper in papers
            if isinstance(paper.get("title"),str) and paper["title"].strip()]


def _model_key():
    model=intelligence.provider_info().get("embedding_model")
    if not model:
        raise ValueError("Atur model embedding melalui Home → Penyedia AI terlebih dahulu.")
    base=intelligence.provider_value("LITREVA_AI_URL").rstrip("/").removesuffix("/chat/completions")
    return model,hashlib.sha256((base+"\n"+model).encode()).hexdigest()


def _text(title,abstract):
    return str(title)[:500]+"\n"+str(abstract)[:5500]


def _digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def _batch(model,texts):
    result=intelligence._provider_json("/embeddings",{"model":model,"input":texts},max_bytes=32_000_000)
    rows=result.get("data") if isinstance(result,dict) else None
    if not isinstance(rows,list) or len(rows)!=len(texts):
        raise ValueError("Model embedding mengembalikan jumlah vektor yang tidak valid.")
    found={}
    for row in rows:
        if not isinstance(row,dict):
            raise ValueError("Model embedding mengembalikan vektor yang tidak valid.")
        vector=row.get("embedding")
        index=row.get("index")
        if (type(index) is not int or not 0<=index<len(texts) or index in found or not isinstance(vector,list)
                or not 1<=len(vector)<=8192 or any(type(v) not in (float,int) or not math.isfinite(v) for v in vector)):
            raise ValueError("Model embedding mengembalikan vektor yang tidak valid.")
        try:
            norm=math.hypot(*vector)
        except OverflowError as error:
            raise ValueError("Angka pada vektor di luar batas.") from error
        if not norm or not math.isfinite(norm):
            raise ValueError("Model embedding mengembalikan vektor kosong.")
        found[index]=[v/norm for v in vector]
    if len(found)!=len(texts) or len({len(vector) for vector in found.values()})!=1:
        raise ValueError("Jumlah atau dimensi vektor embedding tidak konsisten.")
    return [found[i] for i in range(len(texts))]


def work(path,project,papers,action,query=""):
    model,key=_model_key()
    documents=corpus(papers)
    with closing(sqlite3.connect(path,timeout=15)) as db:
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS semantic_index (
                project TEXT NOT NULL,paper TEXT NOT NULL, model TEXT NOT NULL,digest TEXT NOT NULL, vector TEXT NOT NULL,
                PRIMARY KEY(project,paper,model))""")
        hashes=dict(db.execute("SELECT paper,digest FROM semantic_index WHERE project=? AND model=?",(project,key)))
        known,missing={},[]
        for ident,title,abstract in documents:
            text=_text(title,abstract)
            digest=_digest(text)
            if hashes.get(ident)==digest:
                known[ident]=(title,abstract,digest)
            else:
                missing.append((ident,title,abstract,text,digest))
        if action=="index" and missing:
            batch=missing[:BATCH]
            vectors=_batch(model,[row[3] for row in batch])
            with db:
                db.executemany("""INSERT INTO semantic_index VALUES(?,?,?,?,?)
                    ON CONFLICT(project,paper,model) DO UPDATE SET digest=excluded.digest, vector=excluded.vector""",
                    ((project,row[0],key,row[4],json.dumps(vector,separators=(",",":"))) for row,vector in zip(batch,vectors)))
            return {"indexed":len(known)+len(batch),"total":len(documents)}
        summary={"indexed":len(known),"total":len(documents)}
        if action!="query":
            return summary
        if not known:
            raise ValueError("Bangun indeks pustaka sebelum menjalankan pencarian.")
        needle=_batch(model,[query])[0]
        matches=[]
        for ident,digest,raw in db.execute("SELECT paper,digest,vector FROM semantic_index WHERE project=? AND model=?",(project,key)):
            if ident not in known or known[ident][2]!=digest:
                continue
            vector=json.loads(raw)
            if len(vector)!=len(needle):
                raise ValueError("Dimensi model embedding berubah. Gunakan nama model baru lalu bangun ulang indeks.")
            score=math.fsum(a*b for a,b in zip(vector,needle))
            title,abstract,_=known[ident]
            matches.append({"paper_id":ident,"title":title,"abstract":abstract[:800],"score":round(score,6)})
        return summary|{"items":sorted(matches,key=lambda row:(-row["score"],row["title"]))[:30]}
