"""Translate general search fields to each provider's query syntax."""
import re


TOKENS=re.compile(r'-?"[^"]*"|[()|]|[^\s()"|]+')
OPERATORS={"AND","OR","NOT"}


def boolean(text, term, operators=None):
    """Keep phrases and groups, with implicit AND between adjacent terms."""
    operators=operators or {"AND":"AND","OR":"OR","NOT":"AND NOT"}
    result=[]
    previous=None
    for token in TOKENS.findall(text):
        if token=="|":
            token="OR"
        negative=token.startswith("-") and len(token)>1
        if negative:
            result.append(operators["NOT"] if previous in ("term",")") else operators["NOT"].removeprefix("AND ").removeprefix("+ "))
            token=token[1:]
            previous="operator"
        if token in OPERATORS:
            if token=="NOT" and previous=="operator" and result[-1]==operators["AND"]:
                result.pop()
                previous="term"
            result.append(operators[token] if token!="NOT" or previous in ("term",")")
                          else operators[token].removeprefix("AND ").removeprefix("+ "))
            previous="operator"
        elif token==")":
            result.append(token)
            previous=token
        else:
            if previous in ("term",")"):
                result.append(operators["AND"])
            result.append(token if token=="(" else term(token))
            previous="(" if token=="(" else "term"
    expression=""
    for index, token in enumerate(result):
        if index and token!=")" and result[index-1] not in ("(","-","+ -"):
            expression+=" "
        expression+=token
    return expression


def crossref(text):
    words=[]
    negative=False
    for token in TOKENS.findall(text):
        if token=="NOT":
            negative=True
        elif token not in {"AND","OR","(",")","|"}:
            words.append("!"+token.lstrip("-!") if negative or token.startswith(("-","!")) else token)
            negative=False
    return " ".join(words)


def provider_expression(source, query, fields):
    if source=="Semantic Scholar":
        return boolean(query,str,{"AND":"+","OR":"|","NOT":"+ -"})
    adapters={
        "PubMed": (("Title","Author","Journal","Journal","Text Word"),lambda tag,word:f"{word}[{tag}]"),
        "Europe PMC": (("TITLE","AUTH","JOURNAL","ISSN","TITLE_ABS"),lambda tag,word:f"{tag}:{word}"),
        "Scopus": (("TITLE","AUTH","SRCTITLE","ISSN","TITLE-ABS-KEY"),lambda tag,word:f"{tag}({word})"),
        "Web of Science": (("TI","AU","SO","IS","TS"),lambda tag,word:f"{tag}={word}"),
    }
    tags,render=adapters[source]
    parts=[]
    for key,tag,value in zip(("title","author","journal","issn","keywords"),tags,
                             (fields.get("title"),fields.get("author"),fields.get("journal"),fields.get("issn"),query)):
        if not value:
            continue
        if key in ("author","journal") and not re.search(r'\b(?:AND|OR|NOT)\b|[|"()]',value):
            value='"'+value+'"'
        compiled=boolean(value,lambda word:render(tag,word))
        if compiled:
            parts.append("("+compiled+")" if len(parts) or fields else compiled)
    return " AND ".join(parts)
