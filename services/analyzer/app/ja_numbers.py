import re
from typing import Any, Sequence


_NUMERAL_RE = re.compile(r"^[〇一二三四五六七八九十百千]+$")
_DIGITS = {
    "〇": 0,
    "一": 1,
    "二": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}
_DIGIT_READINGS = {
    1: "いち",
    2: "に",
    3: "さん",
    4: "よん",
    5: "ご",
    6: "ろく",
    7: "なな",
    8: "はち",
    9: "きゅう",
}
_UNITS = {"十": 10, "百": 100, "千": 1000}

_H_ROW = {
    "本": ("ほん", "ぽん", "ぼん"),
    "匹": ("ひき", "ぴき", "びき"),
    "杯": ("はい", "ぱい", "ばい"),
    "泊": ("はく", "ぱく", "ぱく"),
    "発": ("はつ", "ぱつ", "ぱつ"),
}
_COUNTERS = {
    **{counter: forms[0] for counter, forms in _H_ROW.items()},
    "分": "ふん",
    "階": "かい",
    "回": "かい",
    "軒": "けん",
    "冊": "さつ",
    "足": "そく",
    "歳": "さい",
    "週間": "しゅうかん",
    "個": "こ",
    "か月": "かげつ",
    "ヶ月": "かげつ",
    "カ月": "かげつ",
    "点": "てん",
    "通": "つう",
    "頭": "とう",
    "件": "けん",
    "才": "さい",
    "時": "じ",
    "時半": "じはん",
    "時間": "じかん",
    "月": "がつ",
    "人": "にん",
    "日": "にち",
    "日間": "にちかん",
    "つ": "つ",
    "年": "ねん",
    "円": "えん",
}
_K_ROW = {"階", "回", "軒", "個", "か月", "ヶ月", "カ月", "件"}
_KST_COUNTERS = _K_ROW | {"冊", "足", "歳", "週間", "点", "通", "頭", "才"}
_PARTICLES_NANI = {"を", "が", "も", "か", "に", "へ", "から", "まで"}
_PARTICLES_NAN = {"で", "だ", "です", "の", "と"}
_PERIOD_PLACE = {"日", "年", "晩", "週", "月", "間", "世界", "町", "家", "体", "一日", "一年"}
_HONORIFICS = {"さん", "様", "さま", "氏", "君", "くん", "ちゃん", "先生"}
_COUNTER_SUFFIXES = tuple(sorted(_COUNTERS, key=len, reverse=True))


def _parse_number(surface: str) -> int | None:
    if not _NUMERAL_RE.fullmatch(surface):
        return None

    if not any(char in _UNITS for char in surface):
        value = int("".join(str(_DIGITS[char]) for char in surface))
        return value if 1 <= value <= 9999 else None

    total = 0
    pending_digit: int | None = None
    previous_unit = 10000
    for char in surface:
        if char in _DIGITS:
            if pending_digit is not None:
                return None
            pending_digit = _DIGITS[char]
            continue
        unit = _UNITS[char]
        if unit >= previous_unit:
            return None
        total += (1 if pending_digit is None else pending_digit) * unit
        pending_digit = None
        previous_unit = unit
    total += pending_digit or 0
    return total if 1 <= total <= 9999 else None


def _place_parts(digit: int, place: int, explicit_digit: bool) -> tuple[str, str]:
    if digit == 0:
        return "", ""
    if place == 1000:
        if digit == 1:
            return ("いっ", "せん") if explicit_digit else ("", "せん")
        if digit == 3:
            return "さん", "ぜん"
        if digit == 8:
            return "はっ", "せん"
        return _DIGIT_READINGS[digit], "せん"
    if place == 100:
        if digit == 1:
            return "", "ひゃく"
        if digit == 3:
            return "さん", "びゃく"
        if digit == 6:
            return "ろっ", "ぴゃく"
        if digit == 8:
            return "はっ", "ぴゃく"
        return _DIGIT_READINGS[digit], "ひゃく"
    if place == 10:
        if digit == 1:
            return "", "じゅう"
        return _DIGIT_READINGS[digit], "じゅう"
    return _DIGIT_READINGS[digit], ""


def _number_chunks(surfaces: Sequence[str]) -> list[str] | None:
    joined = "".join(surfaces)
    value = _parse_number(joined)
    if value is None:
        return None

    owners = [index for index, surface in enumerate(surfaces) for _ in surface]
    chunks = [""] * len(surfaces)
    if not any(char in _UNITS for char in joined):
        for char_index, char in enumerate(joined):
            place = 10 ** (len(joined) - char_index - 1)
            prefix, suffix = _place_parts(_DIGITS[char], place, False)
            chunks[owners[char_index]] += prefix + suffix
        return chunks

    pending_digit: tuple[int, int] | None = None
    previous_unit = 10000
    for char_index, char in enumerate(joined):
        owner = owners[char_index]
        if char in _DIGITS:
            if pending_digit is not None:
                return None
            pending_digit = (_DIGITS[char], owner)
            continue
        unit = _UNITS[char]
        if unit >= previous_unit:
            return None
        digit, digit_owner = pending_digit or (1, owner)
        prefix, suffix = _place_parts(digit, unit, pending_digit is not None)
        if pending_digit is not None:
            chunks[digit_owner] += prefix
        chunks[owner] += suffix
        pending_digit = None
        previous_unit = unit
    if pending_digit is not None:
        digit, owner = pending_digit
        chunks[owner] += _DIGIT_READINGS.get(digit, "")
    return chunks


def read_number(surface: str) -> str | None:
    chunks = _number_chunks([surface])
    return "".join(chunks) if chunks is not None else None


def _adjust_chunks(chunks: list[str], base: str, target: str) -> list[str]:
    if base == target or not chunks:
        return chunks

    common = 0
    while common < min(len(base), len(target)) and base[common] == target[common]:
        common += 1
    offset = 0
    for index, chunk in enumerate(chunks):
        if offset + len(chunk) > common:
            keep = max(0, common - offset)
            chunks[index] = chunk[:keep] + target[common:]
            for later in range(index + 1, len(chunks)):
                chunks[later] = ""
            return chunks
        offset += len(chunk)
    for index in range(len(chunks) - 1, -1, -1):
        if chunks[index]:
            chunks[index] += target[common:]
            break
    return chunks


def _counter_match(surface: str) -> tuple[str, str] | None:
    for counter in _COUNTER_SUFFIXES:
        if not surface.endswith(counter):
            continue
        number = surface[: -len(counter)]
        if number == "何" or _parse_number(number) is not None:
            return number, counter
    return None


def _is_ten_multiple(surface: str, value: int) -> bool:
    return value == 10 or surface.endswith("十")


def _contract_tens(reading: str) -> str:
    return f"{reading[:-3]}じゅっ" if reading.endswith("じゅう") else reading


def _contract_hundred(reading: str) -> str:
    return f"{reading[:-1]}っ" if reading.endswith("く") else reading


def _last_digit(number: str) -> int | None:
    return _DIGITS.get(number[-1]) if number and number[-1] in _DIGITS else None


def _contract_digit(reading: str, digit: int) -> str:
    sounds = {1: ("いち", "いっ"), 6: ("ろく", "ろっ"), 8: ("はち", "はっ")}
    source, target = sounds[digit]
    return f"{reading[:-len(source)]}{target}" if reading.endswith(source) else reading


def _replace_last_digit(reading: str, digit: int, target: str) -> str:
    source = _DIGIT_READINGS[digit]
    return f"{reading[:-len(source)]}{target}" if reading.endswith(source) else reading


def _counter_parts(
    number: str,
    counter: str,
    next_surface: str | None,
    after_month: bool,
    fraction: bool,
) -> tuple[str, str] | None:
    base_counter = _COUNTERS.get(counter)
    if base_counter is None:
        return None
    if number == "何":
        suffix = base_counter
        if counter in _H_ROW:
            suffix = _H_ROW[counter][2]
        elif counter == "分":
            suffix = "ぶん" if fraction else "ぷん"
        elif counter == "階":
            suffix = "がい"
        elif counter == "足":
            suffix = "ぞく"
        elif counter == "軒":
            suffix = "げん"
        return "なん", suffix

    value = _parse_number(number)
    reading = read_number(number)
    if value is None or reading is None:
        return None

    prefix = reading
    suffix = base_counter
    hundred_tail = number.endswith("百")
    thousand_tail = number.endswith("千")
    last_digit = None if hundred_tail or thousand_tail else _last_digit(number)
    if counter in _H_ROW:
        if hundred_tail:
            prefix = _contract_hundred(reading)
            suffix = _H_ROW[counter][1]
        elif thousand_tail:
            suffix = _H_ROW[counter][2]
        elif last_digit == 1:
            prefix, suffix = _contract_digit(reading, last_digit), _H_ROW[counter][1]
        elif last_digit == 3:
            suffix = _H_ROW[counter][2]
        elif last_digit == 6:
            prefix, suffix = _contract_digit(reading, last_digit), _H_ROW[counter][1]
        elif last_digit == 8:
            prefix, suffix = _contract_digit(reading, last_digit), _H_ROW[counter][1]
        elif _is_ten_multiple(number, value):
            prefix, suffix = _contract_tens(reading), _H_ROW[counter][1]
    elif counter == "分":
        if fraction:
            suffix = "ぶん"
        elif hundred_tail:
            prefix, suffix = _contract_hundred(reading), "ぷん"
        elif thousand_tail:
            suffix = "ぷん"
        elif last_digit == 1:
            prefix, suffix = _contract_digit(reading, last_digit), "ぷん"
        elif last_digit == 3:
            suffix = "ぷん"
        elif last_digit == 4:
            suffix = "ぷん"
        elif last_digit == 6:
            prefix, suffix = _contract_digit(reading, last_digit), "ぷん"
        elif last_digit == 8:
            prefix, suffix = _contract_digit(reading, last_digit), "ぷん"
        elif _is_ten_multiple(number, value):
            prefix, suffix = _contract_tens(reading), "ぷん"
    elif counter in _KST_COUNTERS:
        if hundred_tail and counter in _K_ROW:
            prefix = _contract_hundred(reading)
        elif last_digit == 1:
            prefix = _contract_digit(reading, last_digit)
        elif last_digit == 6 and counter in _K_ROW:
            prefix = _contract_digit(reading, last_digit)
        elif last_digit == 8:
            prefix = _contract_digit(reading, last_digit)
        elif _is_ten_multiple(number, value):
            prefix = _contract_tens(reading)
        if last_digit == 3 and counter == "階":
            suffix = "がい"
        elif last_digit == 3 and counter == "足":
            suffix = "ぞく"
        elif last_digit == 3 and counter == "軒":
            suffix = "げん"
    elif counter in {"時", "時半", "時間"}:
        if last_digit == 4:
            prefix = _replace_last_digit(reading, last_digit, "よ")
        elif last_digit == 7:
            prefix = _replace_last_digit(reading, last_digit, "しち")
        elif last_digit == 9:
            prefix = _replace_last_digit(reading, last_digit, "く")
    elif counter == "月":
        if next_surface == "間" or not 1 <= value <= 12:
            return None
        prefix = {
            1: "いち",
            2: "に",
            3: "さん",
            4: "し",
            5: "ご",
            6: "ろく",
            7: "しち",
            8: "はち",
            9: "く",
            10: "じゅう",
            11: "じゅういち",
            12: "じゅうに",
        }[value]
    elif counter == "人":
        if value == 1:
            prefix, suffix = "ひと", "り"
        elif value == 2:
            prefix, suffix = "ふた", "り"
        elif last_digit == 4:
            prefix = _replace_last_digit(reading, last_digit, "よ")
    elif counter in {"日", "日間"}:
        duration_suffix = "かん" if counter == "日間" else ""
        day_readings = {
            2: ("ふつ", "か"),
            3: ("みっ", "か"),
            4: ("よっ", "か"),
            5: ("いつ", "か"),
            6: ("むい", "か"),
            7: ("なの", "か"),
            8: ("よう", "か"),
            9: ("ここの", "か"),
            10: ("とお", "か"),
            14: ("じゅうよっ", "か"),
            20: ("はつ", "か"),
            24: ("にじゅうよっ", "か"),
        }
        if value == 1 and after_month:
            prefix, suffix = "つい", f"たち{duration_suffix}"
        elif value == 1:
            prefix, suffix = "いち", f"にち{duration_suffix}"
        elif value in day_readings:
            prefix, suffix = day_readings[value][0], (
                f"{day_readings[value][1]}{duration_suffix}"
            )
    elif counter == "つ":
        native_counts = {
            1: ("ひと", "つ"),
            2: ("ふた", "つ"),
            3: ("みっ", "つ"),
            4: ("よっ", "つ"),
            5: ("いつ", "つ"),
            6: ("むっ", "つ"),
            7: ("なな", "つ"),
            8: ("やっ", "つ"),
            9: ("ここの", "つ"),
        }
        if value in native_counts:
            prefix, suffix = native_counts[value]
    elif counter in {"年", "円"} and last_digit == 4:
        prefix = _replace_last_digit(reading, last_digit, "よ")

    if counter == "月" and next_surface == "間":
        return None
    return prefix, suffix


def _is_counter_parts(parts: tuple[str, ...]) -> bool:
    return "接尾辞" in parts


def _is_period_or_place(surface: str) -> bool:
    if surface in _PERIOD_PLACE:
        return True
    return _counter_match(surface) is not None and any(
        surface.endswith(counter)
        for counter in ("日", "年", "晩", "週", "月", "間", "週間")
    )


def _rewrite_group(
    morphs: Sequence[tuple[str, tuple[str, ...], str, str]],
    readings: list[str],
    number_indices: list[int],
    counter: str,
    counter_index: int | None,
    fused_index: int | None,
    number_surface: str | None = None,
) -> None:
    number = number_surface or "".join(morphs[index][0] for index in number_indices)
    next_index = (fused_index if fused_index is not None else counter_index)
    next_surface = (
        morphs[next_index + 1][0]
        if next_index is not None and next_index + 1 < len(morphs)
        else None
    )
    after_next_surface = (
        morphs[next_index + 2][0]
        if next_index is not None and next_index + 2 < len(morphs)
        else None
    )
    fraction = (
        next_surface == "の"
        and after_next_surface is not None
        and _NUMERAL_RE.fullmatch(after_next_surface) is not None
    )
    previous_index = number_indices[0] - 1
    if previous_index >= 0 and morphs[previous_index][0] == "の":
        previous_index -= 1
    previous_surface = morphs[previous_index][0] if previous_index >= 0 else ""
    after_month = previous_surface.endswith("月")

    parts = _counter_parts(number, counter, next_surface, after_month, fraction)
    if parts is None:
        return
    prefix, suffix = parts
    if fused_index is not None:
        readings[fused_index] = prefix + suffix
        return

    if number == "何":
        number_chunks = ["なん"]
    else:
        number_chunks = _number_chunks([morphs[index][0] for index in number_indices])
    if number_chunks is None:
        return
    number_chunks = _adjust_chunks(number_chunks, "".join(number_chunks), prefix)
    for index, reading in zip(number_indices, number_chunks):
        readings[index] = reading
    if counter_index is not None:
        readings[counter_index] = suffix


def rewrite_readings(
    morphs: Sequence[tuple[str, tuple[str, ...], str, str]],
    readings: Sequence[str],
    overrides: Sequence[Any],
) -> list[str]:
    result = list(readings)
    index = 0
    while index < len(morphs):
        surface, parts, _, _ = morphs[index]
        fused = _counter_match(surface)
        if fused is not None:
            override = overrides[index]
            next_surface = (
                morphs[index + 1][0] if index + 1 < len(morphs) else None
            )
            is_honorific_name = (
                len(parts) > 1
                and parts[:2] == ("名詞", "固有名詞")
                and next_surface in _HONORIFICS
            )
            is_ambiguous_adjective = (
                parts[0] in {"形容詞", "形状詞"}
                and isinstance(override, dict)
                and override.get("ambiguous")
            )
            if not is_honorific_name and not is_ambiguous_adjective:
                _rewrite_group(
                    morphs,
                    result,
                    [index],
                    fused[1],
                    None,
                    index,
                    fused[0],
                )
            index += 1
            continue

        if surface == "何" or _NUMERAL_RE.fullmatch(surface):
            start = index
            end = index + 1
            if surface != "何":
                while end < len(morphs) and _NUMERAL_RE.fullmatch(morphs[end][0]):
                    end += 1
            number_indices = list(range(start, end))
            number = "".join(morphs[item][0] for item in number_indices)
            if end < len(morphs) and morphs[end][0] in _COUNTERS:
                _rewrite_group(
                    morphs,
                    result,
                    number_indices,
                    morphs[end][0],
                    end,
                    None,
                )
                index = end + 1
                continue
            if surface != "何":
                chunks = _number_chunks([morphs[item][0] for item in number_indices])
                if chunks is not None:
                    for item, reading in zip(number_indices, chunks):
                        result[item] = reading
            index = end
            continue
        index += 1

    for index, morph in enumerate(morphs):
        surface, parts, _, _ = morph
        next_surface = morphs[index + 1][0] if index + 1 < len(morphs) else ""
        if surface == "何":
            if next_surface in _PARTICLES_NANI:
                result[index] = "なに"
            elif (
                index + 1 < len(morphs)
                and (
                    next_surface in _PARTICLES_NAN
                    or next_surface in _COUNTERS
                    or _is_counter_parts(morphs[index + 1][1])
                )
            ):
                result[index] = "なん"
        if (
            surface == "中"
            and _is_counter_parts(parts)
            and index > 0
            and _is_period_or_place(morphs[index - 1][0])
        ):
            result[index] = "じゅう"
        if (
            surface == "空き"
            and index >= 2
            and morphs[index - 1][0] == "が"
            and morphs[index - 2][0] in {"お腹", "腹"}
        ):
            result[index] = "すき"
    return result
