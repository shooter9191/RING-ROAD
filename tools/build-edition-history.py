#!/usr/bin/env python3
"""Generate the display-only player history catalog from the pinned per-game CSV."""
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "js/data/edition-history.js"
CURRENT_END_YEAR = 2027
# Recent seasons aren't evidence of retirement. Keep these future cards simulated.
VETERAN_LAST_END_YEAR = 2025
CONFIRMED_RECENT_RETIREMENTS = {"p133": 2026}  # Chris Paul, NBA announcement 2026-02-13
ALIASES = {
    "p033": "architi01",  # Tiny / Nate Archibald
    "p054": "ewingpa01",  # Patrick Ewing Sr.
    "p073": "leverfa01",  # Fat / Lafayette Lever
    "p091": "johnsla02",  # Charlotte/New York Larry Johnson, not the 1970s player
}
STATS = ["pts", "trb", "ast", "stl", "blk"]


def norm(name):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", name.lower())
                  .encode("ascii", "ignore").decode())


def main(csv_path):
    by_name, by_slug = defaultdict(set), defaultdict(list)
    with csv_path.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            row["season"] = int(row["season"])
            by_name[norm(row["player"])].add(row["player_id"])
            by_slug[row["player_id"]].append(row)
    js = "import {ALL_PLAYERS} from './js/data/player-editions.js'; console.log(JSON.stringify(ALL_PLAYERS));"
    cards = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", js], cwd=ROOT, text=True))
    rows_by_person = {}
    for card in cards:
        pid = card["id"]
        if pid != card["personId"]:
            continue
        matches = by_name[norm(card["en"])]
        if pid not in ALIASES and len(matches) != 1:
            raise ValueError(f"Unresolved person: {pid}, {card['en']}: {matches}")
        slug = ALIASES[pid] if pid in ALIASES else next(iter(matches))
        rows_by_person[pid] = by_slug[slug]

    records = {}
    for p in cards:
        ed = p["edition"]
        rows = rows_by_person[p["personId"]]
        first, last = min(r["season"] for r in rows), max(r["season"] for r in rows)
        if ed.get("kind") == "rookie":
            year = first
        elif ed.get("kind") == "veteran":
            if last > VETERAN_LAST_END_YEAR and CONFIRMED_RECENT_RETIREMENTS.get(p["personId"]) != last:
                continue
            year = last
        else:
            m = re.fullmatch(r"(\d{4})-(\d{2})", ed["season"])
            if not m or (int(m[1]) + 1) % 100 != int(m[2]):
                raise ValueError(f"Invalid season on {p['id']}: {ed['season']}")
            year = int(m[1]) + 1
        if year >= CURRENT_END_YEAR:
            raise ValueError(f"Unfinished season on {p['id']}")
        candidates = [r for r in rows if r["season"] == year]
        # An explicitly authored second card names its team; default seasons use full-season stats.
        if not ed.get("estimated") and p["id"] != p["personId"]:
            club = [r for r in candidates if r["team"] == ed["team"]]
            if len(club) != 1:
                raise ValueError(f"Unresolved authored team: {p['id']}, {ed['team']}")
            candidates = club
        combined = [r for r in candidates if re.fullmatch(r"\d+TM|TOT", r["team"])]
        if combined:
            teams = [r["team"] for r in candidates if r not in combined]
            selected = combined
        else:
            teams = [r["team"] for r in candidates]
            selected = candidates
        if len(selected) != 1 or not teams or len(set(teams)) != len(teams):
            raise ValueError(f"Unresolved season for {p['id']} ({year}): {teams}")
        r = selected[0]
        values = [r[key + "_per_game"] for key in STATS]
        records[p["id"]] = [r["player_id"], f"{year-1}-{year % 100:02}", r["lg"],
                            int(r["age"]), teams,
                            [None if v in ("NA", "") else float(v) for v in values]]

    lines = [
        "// 由 tools/build-edition-history.py 生成；只供图鉴，不能用于比赛或选秀。",
        "// 数据来源与匹配规则：docs/EDITION_HISTORY.md。null 表示未统计，不是 0。",
        f"// 上游 CSV SHA-256: {hashlib.sha256(csv_path.read_bytes()).hexdigest()}",
        "// 行顺序：[来源 ID, 赛季, 联盟, 年龄, 效力球队, 得分/篮板/助攻/抢断/盖帽]。",
        "export const EDITION_HISTORY = {",
    ]
    for eid, row in sorted(records.items()):
        lines.append(f'  "{eid}": {json.dumps(row, separators=(",", ":"), ensure_ascii=False)},')
    OUT.write_text("\n".join(lines + ["};", ""]), encoding="utf-8")
    print(f"{len(rows_by_person)} players, {len(records)} verified season records, "
          f"{len(cards) - len(records)} remaining simulated")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 tools/build-edition-history.py '/path/to/Player Per Game.csv'")
    main(Path(sys.argv[1]))
