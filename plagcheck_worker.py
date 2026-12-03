"""Load the upstream engine in an isolated child with no listening socket."""
from contextlib import redirect_stdout
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict
import hashlib
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

# Each corpus loader is already a process. Keep numerical libraries from
# allocating a second pool of threads per loader on Windows.
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"

import numpy
from core import Corpus, PlagEngine
from core.corpus import CorpusDoc, _preprocess_indonesian, looks_indonesian
from core.parser import parse_any
from core import stopwords_id

import semantic


def index_stemmer_dictionary():
    # Sastrawi's default dictionary scans a list for every candidate root.
    # Index its vocabulary once per worker without changing the stemming rules.
    stemmer = getattr(stopwords_id, "_STEMMER", None)
    delegated = getattr(stemmer, "delegatedStemmer", None)
    dictionary = getattr(delegated, "dictionary", None)
    words = getattr(dictionary, "words", None)
    if isinstance(words, list):
        dictionary.contains = set(words).__contains__


class SharedEmbedding:
    def __init__(self, model):
        self.model = model

    def encode(self, texts, **kwargs):
        vectors = []
        for offset in range(0,len(texts),semantic.BATCH):
            vectors.extend(semantic._batch(self.model,[text[:5500] for text in texts[offset:offset+semantic.BATCH]]))
        return numpy.asarray(vectors,dtype=numpy.float32)


def load_document(source):
    root,path = source
    try:
        text = parse_any(path)
    except (OSError,ValueError,RuntimeError):
        return None
    if not text:
        return None
    indonesian = looks_indonesian(text)
    return CorpusDoc(doc_id=f"local:{path.relative_to(root)}",title=path.stem,
                     text=_preprocess_indonesian(text) if indonesian else text,
                     source="local",url=str(path),language="id" if indonesian else "en",preprocessed=indonesian)


def check(root, settings):
    index_stemmer_dictionary()
    corpus_path = root/"corpus"
    cache_path = root/".litreva-cache"
    cache_path.mkdir(exist_ok=True)
    signature = hashlib.sha256()
    paths = []
    for path in corpus_path.rglob("*"):
        if path.is_file() and path.suffix.lower() in {".txt",".pdf",".docx",".md"}:
            paths.append(path)
            stat = path.stat()
            signature.update(f"{path.relative_to(corpus_path)}:{stat.st_size}:{stat.st_mtime_ns}\n".encode())
    digest = signature.hexdigest()
    index = cache_path/"corpus.json"
    try:
        saved = json.loads(index.read_text(encoding="utf-8"))
    except (OSError,ValueError):
        saved = {}
    if saved.get("digest")==digest:
        corpus = Corpus.__new__(Corpus)
        corpus.root = corpus_path
        corpus.docs = [CorpusDoc(**row) for row in saved["docs"]]
        corpus.preprocess_id = True
    else:
        if len(paths)<128:
            corpus = Corpus(corpus_path)
        else:
            corpus = Corpus.__new__(Corpus)
            corpus.root = corpus_path
            corpus.preprocess_id = True
            with ProcessPoolExecutor(max_workers=min(6,os.cpu_count() or 1),
                                     initializer=index_stemmer_dictionary) as pool:
                corpus.docs = [doc for doc in pool.map(load_document,
                               ((corpus_path,path) for path in paths),chunksize=32) if doc is not None]
        with TemporaryDirectory(dir=cache_path) as directory:
            pending = Path(directory)/index.name
            pending.write_text(json.dumps({"digest":digest,"docs":[asdict(doc) for doc in corpus.docs]},
                                          ensure_ascii=False),encoding="utf-8")
            pending.replace(index)
    engine = PlagEngine(corpus,cache_dir=cache_path)
    if settings["semantic"]:
        model, namespace = semantic._model_key()
        engine._bi_encoder = SharedEmbedding(model)
        engine._ensemble_model_names = [hashlib.sha256((namespace+digest).encode()).hexdigest()]
    with TemporaryDirectory(prefix="litreva-plagcheck-") as directory:
        text = Path(directory)/"naskah.txt"
        text.write_text(settings["text"],encoding="utf-8")
        return engine.check(text,use_semantic=settings["semantic"],
                            strip_citations=settings["strip_citations"]).to_dict()


if __name__ == "__main__":
    try:
        with redirect_stdout(sys.stderr):
            report = check(Path(sys.argv[1]),json.load(sys.stdin))
    except ValueError as error:
        report = {"error":str(error)}
    except Exception:
        report = {"error":"Mesin PlagCheck gagal memuat korpus atau menyelesaikan pemeriksaan."}
    print(json.dumps(report,ensure_ascii=False))
