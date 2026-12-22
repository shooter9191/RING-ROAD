#!/usr/bin/env python3
"""Build the archive, or separate simulation data (--spacing / --shot-mix) from the same CSV."""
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


SPACING_CSV_HASH = "3d3eb4bcc6aea317b8555090be6b7cee815616040057c9f3efb184ed3642dea4"


def spacing_season(row):
    # Game design bands, not a player rating. Need a real sample, volume AND accuracy.
    def number(key):
        value = row[key]
        return float(value) if value not in ("", "NA") else 0
    attempts, pct = number("x3pa_per_game"), number("x3p_percent")
    return number("g") >= 20 and ((attempts >= 3 and pct >= .35) or
                                  (attempts >= 2 and pct >= .40))


def shot_mix_percent(row):
    # This edition's 3PA/FGA, not 3P%. Don't invent zeroes in pre-line or missing records.
    if row["lg"] == "BAA" or (row["lg"] == "NBA" and row["season"] < 1980):
        return None
    values = [row[k] for k in ("g", "fga_per_game", "x3pa_per_game")]
    if any(v in ("", "NA") for v in values):
        return None
    games, fga, three = map(float, values)
    if games < 20 or fga < 3 or not 0 <= three <= fga:
        return None
    return int(100 * three / fga + 0.5)


def main(csv_path, mode=None):
    digest = hashlib.sha256(csv_path.read_bytes()).hexdigest()
    if mode and digest != SPACING_CSV_HASH:
        raise ValueError("Use the pinned CSV from docs/EDITION_HISTORY.md for game-role tags")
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
    spacing_ids = []
    shot_mix = {}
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
        if mode == "--shot-mix":
            pct = shot_mix_percent(r)
            if pct is not None:
                shot_mix[p["id"]] = pct
            continue
        if mode == "--spacing":
            if spacing_season(r):
                spacing_ids.append(p["id"])
            continue
        values = [r[key + "_per_game"] for key in STATS]
        records[p["id"]] = [r["player_id"], f"{year-1}-{year % 100:02}", r["lg"],
                            int(r["age"]), teams,
                            [None if v in ("NA", "") else float(v) for v in values]]

    if mode == "--shot-mix":
        pairs = [f"{eid!r}: {pct}" for eid, pct in sorted(shot_mix.items())]
        lines = [
            "// 球员本时期 3PA/FGA 的百分比（取整）：只用于选出手，不是三分命中率，也不是五外资格。",
            "// 生成：python3 tools/build-edition-history.py --shot-mix <docs/EDITION_HISTORY.md 中的固定 CSV>。",
            "// 至少 20 场且场均出手 ≥3；无三分线、缺记录或推演时期不借用别的卡。",
            "export const EDITION_THREE_SHARE = {",
        ]
        for i in range(0, len(pairs), 5):
            lines.append("  " + ", ".join(pairs[i:i+5]) + ",")
        (ROOT / "js/data/shot-mix-editions.js").write_text("\n".join(lines + ["};", ""]), encoding="utf-8")
        print(f"{len(shot_mix)} edition shot mixes")
        return

    if mode == "--spacing":
        ids = sorted(spacing_ids)
        lines = [
            "// 五外玩法的「时期外线威胁」名单。独立于图鉴，不读取生涯统计或基础球员 ID。",
            "// 由 tools/build-edition-history.py --spacing 按固定来源生成；规则见 docs/SYSTEM_BALANCE.md。",
            "export const SPACING_EDITIONS = new Set([",
        ]
        for i in range(0, len(ids), 6):
            lines.append("  " + ", ".join(repr(v) for v in ids[i:i+6]) + ",")
        (ROOT / "js/data/spacing-editions.js").write_text("\n".join(lines + ["]);", ""]), encoding="utf-8")
        print(f"{len(ids)} game-role edition IDs")
        return

    lines = [
        "// 由 tools/build-edition-history.py 生成；只供图鉴，不能用于比赛或选秀。",
        "// 数据来源与匹配规则：docs/EDITION_HISTORY.md。null 表示未统计，不是 0。",
        f"// 上游 CSV SHA-256: {digest}",
        "// 行顺序：[来源 ID, 赛季, 联盟, 年龄, 效力球队, 得分/篮板/助攻/抢断/盖帽]。",
        "export const EDITION_HISTORY = {",
    ]
    for eid, row in sorted(records.items()):
        lines.append(f'  "{eid}": {json.dumps(row, separators=(",", ":"), ensure_ascii=False)},')
    OUT.write_text("\n".join(lines + ["};", ""]), encoding="utf-8")
    print(f"{len(rows_by_person)} players, {len(records)} verified season records, "
          f"{len(cards) - len(records)} remaining simulated")


if __name__ == "__main__":
    if len(sys.argv) != 2 and not (len(sys.argv) == 3 and sys.argv[1] in ("--spacing", "--shot-mix")):
        sys.exit("Usage: python3 tools/build-edition-history.py [--spacing|--shot-mix] '/path/to/Player Per Game.csv'")
    main(Path(sys.argv[-1]), mode=sys.argv[1] if len(sys.argv) == 3 else None)
