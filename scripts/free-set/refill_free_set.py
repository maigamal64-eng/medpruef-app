#!/usr/bin/env python3
"""
Refill the free question set (a-free-set-refill, 2026-12-28).

Questions get switched off after the set was built; the set then holds fewer
than the 150 free questions the site promises. This keeps every id that is
still active in its exam and replaces only the others. `legacy` and `opening`
stay as they are (it stops when an opening id is gone: choose that by hand).

Input: the nightly questions snapshot, one JSON row per line. Read only.
  python3 scripts/free-set/refill_free_set.py --rows <questions-DATE.rows.jsonl> --open-reports <ids.txt>
  python3 scripts/free-set/refill_free_set.py --rows <questions-DATE.rows.jsonl> --check
--check changes nothing and exits 1 when a set serves fewer than 150 different questions.

A replacement is active, has choices with text and a correct one, an
explanation that does not start with a bracket (an import leftover), a tag
that proves the medical check (CHECKED_TAGS), and passes the row rules of build_free_set.py. A gap is filled from its own
topic, or from the thinnest topic when its own has no good question left. In the pharma bank, whose set came from one topic only, the gaps are
spread over the pharmacology topics; Gerichtsmedizin is an exam of its own
and is left out.
"""
import argparse
import datetime
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_free_set import BAD_TAGS, BAD_TAG_PREFIXES, FREE_PER_EXAM, allocate, has_explanation, parse_tags, text_problems  # noqa: E402

SPREAD_EXAMS = {"pharma"}
# Tags that prove a medical check: answered blind by two readers, or written by us from a cited source and read twice.
CHECKED_TAGS = {"medic-reads-2read", "medic-resolve-2read", "medical-resolve-2read", "authored-track-b"}
# A row that still waits for a reader is never picked, whatever else it carries.
PENDING_TAGS = ("medical-review-pending", "needs-second-read")
LEAVE_OUT_TOPICS = {"pharma": {"Gerichtsmedizin"}}
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "lib", "free-set.data.json")


def good(row, stems):
    tags = row.get("tags")
    tags = tags if isinstance(tags, list) else parse_tags(tags)
    if any(t in BAD_TAGS or t.startswith(BAD_TAG_PREFIXES) for t in tags):
        return False
    if not CHECKED_TAGS & set(tags) or any(t.startswith(PENDING_TAGS) for t in tags):
        return False
    if not (row.get("answer") or "").strip() or not (row.get("explanation") or "").strip():
        return False
    if text_problems(row) or not has_explanation(row):
        return False
    if (row.get("explanation") or "").lstrip().startswith(("[", "(")):
        return False
    return stems[(row["exam_type"], " ".join(row["question"].split()).lower())] == 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rows", required=True)
    ap.add_argument("--data", default=DATA)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--open-reports", help="file with the ids of questions that have an open learner report, one per line; needed for a refill")
    args = ap.parse_args()
    if not args.check and not args.open_reports:
        ap.error("a refill needs --open-reports (an empty file when there are none)")
    reported = {int(x) for x in open(args.open_reports).read().split()} if args.open_reports else set()
    raw = open(args.rows, "rb").read()
    active = {}
    for line in raw.splitlines():
        if line.strip():
            r = json.loads(line)
            if r.get("is_active") is True:
                active[int(r["id"])] = r
    stems = {}
    for r in active.values():
        key = (r["exam_type"], " ".join((r["question"] or "").split()).lower())
        stems[key] = stems.get(key, 0) + 1

    doc = json.load(open(args.data, encoding="utf-8"))
    short, changes = False, {}
    for exam, ids in doc["sets"].items():
        keep = [i for i in ids if i in active and active[i]["exam_type"] == exam]
        gone = [i for i in ids if i not in set(keep)]
        print(f"{exam}: {len(keep)} of {len(ids)} still active")
        if len(set(keep)) < FREE_PER_EXAM:
            short = True
        if len(set(ids)) != FREE_PER_EXAM:
            print(f"  the list itself holds {len(set(ids))} different ids, wanted {FREE_PER_EXAM}")
            if not args.check:
                raise SystemExit(f"{exam}: repair the list by hand first")
        if not gone:
            continue
        if args.check:
            continue
        lost_opening = [i for i in doc["opening"][exam] if i in gone]
        if lost_opening:
            raise SystemExit(f"{exam}: opening questions are gone, choose new ones by hand: {lost_opening}")
        taken = set(ids) | set(doc["legacy"][exam])
        pool = {}
        for qid in sorted(active):
            r = active[qid]
            if r["exam_type"] == exam and qid not in taken and qid not in reported and r["topic"] not in LEAVE_OUT_TOPICS.get(exam, ()) and good(r, stems):
                pool.setdefault(r["topic"], []).append(qid)
        topic_of = {i: t for t, members in doc["topics"][exam].items() for i in members}
        if exam in SPREAD_EXAMS:
            need = allocate({t: len(v) for t, v in pool.items()}, len(gone))
        else:
            need = {}
            for i in gone:
                need[topic_of[i]] = need.get(topic_of[i], 0) + 1
            # A topic without enough good rows gives its gap to the topic with the fewest questions in the set.
            held = {t: sum(1 for i in m if i not in gone) for t, m in doc["topics"][exam].items()}
            for t in sorted(need):
                while need[t] > len(pool.get(t, [])):
                    need[t] -= 1
                    room = [o for o in held if len(pool.get(o, [])) > need.get(o, 0)]
                    if not room:
                        break
                    o = min(room, key=lambda x: (held[x] + need.get(x, 0), x))
                    need[o] = need.get(o, 0) + 1
        new = {t: pool.get(t, [])[:n] for t, n in need.items() if n}
        added = sorted(i for v in new.values() for i in v)
        if len(keep) + len(added) != FREE_PER_EXAM:
            raise SystemExit(f"{exam}: only {len(keep) + len(added)} good questions, wanted {FREE_PER_EXAM}")
        topics = {t: [i for i in members if i not in gone] for t, members in doc["topics"][exam].items()}
        for t, v in new.items():
            topics[t] = sorted(topics.get(t, []) + v)
        doc["sets"][exam] = sorted(keep + added)
        doc["topics"][exam] = {t: topics[t] for t in sorted(topics) if topics[t]}
        changes[exam] = {"removed": gone, "added": added}
        print("  added per topic:", {t: len(v) for t, v in sorted(new.items())})
    if args.check:
        sys.exit(1 if short else 0)
    if changes:
        doc["refilled"] = {
            "on": datetime.date.today().isoformat(),
            "rows": os.path.basename(args.rows),
            "rows_sha256": hashlib.sha256(raw).hexdigest(),
            "changes": changes,
        }
        with open(args.data, "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, indent=1, sort_keys=False)
            fh.write("\n")


if __name__ == "__main__":
    main()
