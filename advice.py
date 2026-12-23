"""Project consultation chat with explicit roles. Advice only; never edits the project or invents evidence."""
from datetime import datetime, timezone

import intelligence
import manuscript

MAX_QUESTION = 2000
MAX_HISTORY = 8
MAX_TURNS = 40
MAX_REPLY = 6000
DRAFT_LIMIT = 30_000

PERSONAS = {
    "mentor": {
        "label": "Pembimbing",
        "instruction": (
            "Act as an experienced academic research supervisor and mentor. Help the researcher sharpen the "
            "question, choose defensible methods, plan realistic next steps, and interpret evidence cautiously. "
            "Ask focused questions when key information is missing. Be supportive yet rigorous, and explain the "
            "reasoning behind your advice."
        ),
    },
    "peer": {
        "label": "Rekan sejawat",
        "instruction": (
            "Act as a constructive but candid peer researcher and colleague. Discuss the project as an equal: "
            "probe assumptions, point out gaps and weaknesses, offer alternative explanations and practical "
            "options, and suggest what to verify next. Give concrete, respectful critique rather than praise."
        ),
    },
    "editor": {
        "label": "Editor jurnal",
        "instruction": (
            "Act as a journal editor assessing the project or manuscript for publication. Advise on scope fit, "
            "novelty, methodological rigor, clarity, reporting completeness, ethics, and readiness for peer review. "
            "Separate what the supplied material supports from what needs author evidence. If the target journal's "
            "guidelines are not supplied, say so and ask for them; never invent journal-specific rules or guarantee "
            "acceptance."
        ),
    },
}


def context(project):
    """A bounded summary of the project for the model. Full PDFs are never sent."""
    methods = project.get("methods") or {}
    generated = methods.get("generation") or {}
    draft = str(project.get("draft") or "")
    excluded = intelligence.excluded_ids(project)
    papers = [p for p in project.get("papers") or []
              if p.get("role") != "example" and p.get("id") not in excluded]
    included = manuscript.included_papers(project)
    cells = [c for c in project.get("cells") or [] if isinstance(c, dict)]
    sourced = [c for c in cells if str(c.get("quote") or "").strip() and str(c.get("value") or "").strip()
               and c.get("status") not in ("not_found", "needs_review", "source_unavailable", "excluded")]
    claims = [c for c in project.get("claims") or []
              if isinstance(c, dict) and c.get("text") and c["text"] in draft]
    flagged = []
    for claim in claims:
        verdict = (claim.get("support") or {}).get("verdict")
        if claim.get("stale") or verdict in ("partial", "unsupported"):
            flagged.append({"text": str(claim["text"])[:300],
                            "issue": "bukti berubah" if claim.get("stale") else str(verdict)})
        if len(flagged) >= 10:
            break
    themes = []
    for theme in (methods.get("analysis") or {}).get("themes") or []:
        if isinstance(theme, dict) and theme.get("title"):
            themes.append({"title": str(theme["title"])[:160], "relation": str(theme.get("relation") or "")[:40],
                           "summary": str(theme.get("summary") or "")[:500]})
        if len(themes) >= 8:
            break
    checks = [{"level": row["level"], "area": row["area"], "message": row["message"]}
              for row in manuscript.readiness(project) if row.get("level") != "ok"]
    profile = (methods.get("manuscript") or {}).get("journalProfile") or {}
    limits = {key: profile[key] for key in ("wordLimit", "abstractLimit", "referenceLimit") if profile.get(key)}
    return {
        "project": {
            "name": str(project.get("name") or "")[:200],
            "question": str(project.get("question") or "")[:1000],
            "outline": str(project.get("outline") or "")[:3000],
            "language": str(project.get("language") or "Indonesia"),
            "article_type": str(generated.get("kind") or ""),
            "goal": str(generated.get("goal") or ""),
            "target_journal": str(generated.get("journal") or "")[:180],
            "initial_brief": str(generated.get("prompt") or "")[:1500],
            "journal_limits": limits,
        },
        "evidence_counts": {
            "library_papers": len(papers),
            "included_studies": len(included),
            "sourced_matrix_cells": len(sourced),
            "claims_in_draft": len(claims),
            "flagged_claims": len(flagged),
            "saved_themes": len(themes),
        },
        "included_studies": [manuscript.label(p)[:200] + " — " + str(p.get("title") or "")[:200]
                             for p in included[:30]],
        "flagged_claims": flagged,
        "themes": themes,
        "readiness_gaps": checks[:20],
        "draft": {"text": draft[:DRAFT_LIMIT], "truncated": len(draft) > DRAFT_LIMIT, "characters": len(draft)},
    }


def _history(turns):
    prior = []
    for turn in reversed(list(turns or [])):
        if not isinstance(turn, dict):
            continue
        role = PERSONAS.get(turn.get("persona"))
        asked, answered = turn.get("question"), turn.get("reply")
        if not role or not isinstance(asked, str) or not isinstance(answered, str):
            continue
        asked, answered = asked.strip()[:MAX_QUESTION], answered.strip()[:4000]
        if asked and answered:
            prior.append({"persona": role["label"], "question": asked, "reply": answered})
        if len(prior) >= MAX_HISTORY:
            break
    prior.reverse()
    return prior


def consult(project, persona, question, history=(), consent=False):
    """Ask the configured model for advice in one explicit role and return one stored turn."""
    if consent is not True:
        raise ValueError("Centang persetujuan pengiriman ringkasan proyek ke penyedia AI.")
    role = PERSONAS.get(persona)
    if not role:
        raise ValueError("Pilih mode pembimbing, rekan sejawat, atau editor jurnal.")
    if not isinstance(question, str):
        raise ValueError("Pertanyaan tidak valid.")
    question = question.strip()
    if not 1 <= len(question) <= MAX_QUESTION:
        raise ValueError("Pertanyaan harus 1–2000 karakter.")
    if not intelligence.provider_info()["configured"]:
        raise ValueError("Aktifkan Penyedia AI di Pengaturan ruang kerja.")
    language = "English" if manuscript.english(project) else "Indonesian"
    instruction = (
        role["instruction"] + " Give specific, actionable advice grounded only in the supplied project context and "
        "conversation. Never invent data, results, studies, citations, journal policies, or statements by real people. "
        "If information needed for a sound answer is missing or unverified, say so and ask for it. You are an AI role "
        "simulation, not the researcher's actual supervisor, colleague, or journal editor, and you must not claim to "
        "be them or guarantee publication. Reply in the language of the latest question; if ambiguous, use " + language +
        ". Short paragraphs or numbered steps are fine; do not use markdown tables. Keep the reply under 4000 "
        "characters. Return {reply:string, follow_ups:[string]} with at most 4 concise follow-up questions."
    )
    response = intelligence._ask(instruction, {
        "role": role["label"],
        "conversation": _history(history),
        "project_context": context(project),
        "question": question,
    })
    reply = response.get("reply")
    if not isinstance(reply, str) or not reply.strip():
        raise ValueError("Penyedia AI tidak mengembalikan jawaban konsultasi yang valid.")
    follow_ups = []
    raw = response.get("follow_ups")
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str) and item.strip():
                text = item.strip()[:240]
                if text not in follow_ups:
                    follow_ups.append(text)
            if len(follow_ups) >= 4:
                break
    return {
        "persona": persona,
        "question": question,
        "reply": reply.strip()[:MAX_REPLY],
        "follow_ups": follow_ups,
        "model": str(intelligence.provider_info().get("model") or ""),
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
