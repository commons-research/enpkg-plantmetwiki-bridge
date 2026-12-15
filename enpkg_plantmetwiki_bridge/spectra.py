"""Comparison of ENPKG fragmentation spectra with reference spectra. Nothing here touches the network."""

from __future__ import annotations

import math
import re
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

Peak = tuple[float, float]

FRAGMENT_TOLERANCE = 0.1
PRECURSOR_TOLERANCE = 1.0
PRECURSOR_WINDOW = 17.0
REFERENCE_FIELDS = (
    "feature",
    "firstBlock",
    "accession",
    "title",
    "licence",
    "cosine",
    "matchedPeaks",
)

_PEAK = re.compile(r"\(\s*([0-9.eE+-]+)\s*,\s*([0-9.eE+-]+)\s*\)")


@dataclass(frozen=True)
class Reference:
    """A reference fragmentation spectrum of a library record."""

    accession: str
    title: str
    licence: str
    precursor_mz: float
    peaks: tuple[Peak, ...]


def parse_peaks(text: str) -> list[Peak]:
    """Read the `((m/z, intensity), ...)` text ENPKG stores a spectrum as."""
    return [(float(mz), float(intensity)) for mz, intensity in _PEAK.findall(text)]


def fragmentation_spectrum(spectra: Iterable[str]) -> list[Peak]:
    """Return the fragmentation spectrum among the spectra ENPKG holds for a feature.

    ENPKG stores the isotope pattern and the fragmentation spectrum under one
    property. The fragmentation spectrum is the one reaching the lowest m/z.
    """
    parsed = [peaks for peaks in map(parse_peaks, spectra) if peaks]
    return min(parsed, key=lambda peaks: min(mz for mz, _ in peaks), default=[])


def dashboard_spectra(
    features: Iterable[Mapping[str, str]], spectra: Iterable[Mapping[str, str]]
) -> dict[str, list[Peak]]:
    """Return the fragmentation spectrum the dashboard draws for each feature, by USI.

    `features` are the rows of `features.tsv` and `spectra` those of
    `feature_spectra.tsv.gz`. Intensities are given as percent of the base
    peak. A feature ENPKG holds no fragmentation spectrum for is left out.
    """
    texts: defaultdict[str, list[str]] = defaultdict(list)
    for row in spectra:
        texts[row["feature"]].append(row["spectrum"])
    fragments = (
        (row["usi"], fragmentation_spectrum(texts.get(row["feature"], ()))) for row in features
    )
    return {usi: _percent_of_base_peak(peaks) for usi, peaks in fragments if peaks}


def _percent_of_base_peak(peaks: Sequence[Peak]) -> list[Peak]:
    """Round m/z to 4 decimals and give each intensity as percent of the most intense peak."""
    base = max(intensity for _, intensity in peaks)
    return [(round(mz, 4), round(100 * intensity / base, 2)) for mz, intensity in peaks]


def cosine_similarity(
    query: Sequence[Peak], reference: Sequence[Peak], precursor_mz: float
) -> tuple[float, int]:
    """Return the cosine similarity of two spectra and the number of matched peaks.

    Peaks within `PRECURSOR_WINDOW` below the precursor and above are left out,
    intensities are square-rooted, and a peak pairs with at most one peak of
    the other spectrum within `FRAGMENT_TOLERANCE`, strongest pairs first.
    """
    left = _weighted_fragments(query, precursor_mz)
    right = _weighted_fragments(reference, precursor_mz)
    pairs = sorted(
        (
            (left_weight * right_weight, left_index, right_index)
            for left_index, (left_mz, left_weight) in enumerate(left)
            for right_index, (right_mz, right_weight) in enumerate(right)
            if abs(left_mz - right_mz) <= FRAGMENT_TOLERANCE
        ),
        reverse=True,
    )
    used_left: set[int] = set()
    used_right: set[int] = set()
    score = 0.0
    for product, left_index, right_index in pairs:
        if left_index in used_left or right_index in used_right:
            continue
        used_left.add(left_index)
        used_right.add(right_index)
        score += product
    return score, len(used_left)


def best_reference(
    query: Sequence[Peak], precursor_mz: float, references: Iterable[Reference]
) -> tuple[Reference, float, int] | None:
    """Return the reference most similar to a spectrum, with its cosine and matched peaks.

    Only references whose precursor lies within `PRECURSOR_TOLERANCE` of
    `precursor_mz` are compared, so that both spectra come from the same ion.
    Equal cosines are settled by the matched peaks, then by the accession.
    """
    scored = [
        (reference, *cosine_similarity(query, reference.peaks, precursor_mz))
        for reference in references
        if abs(reference.precursor_mz - precursor_mz) <= PRECURSOR_TOLERANCE
    ]
    return min(
        scored,
        key=lambda found: (-found[1], -found[2], found[0].accession),
        default=None,
    )


def massbank_reference(record: Mapping[str, object]) -> Reference | None:
    """Read a MassBank record as a reference, or `None` when it states no single precursor m/z."""
    focused_ion = (record.get("mass_spectrometry") or {}).get("focused_ion") or []
    stated = [ion["value"] for ion in focused_ion if ion["subtag"] == "PRECURSOR_M/Z"]
    try:
        precursor_mz = float(stated[0])
    except (IndexError, ValueError):
        return None
    return Reference(
        record["accession"],
        record["title"],
        record.get("license", ""),
        precursor_mz,
        tuple(
            (float(peak["mz"]), float(peak["intensity"]))
            for peak in record["peak"]["peak"]["values"]
        ),
    )


def reference_matches(
    feature_rows: Iterable[Mapping[str, str]],
    spectrum_rows: Iterable[Mapping[str, str]],
    references: Mapping[tuple[str, str], Sequence[Reference]],
) -> list[tuple]:
    """Return one `REFERENCE_FIELDS` row per annotated feature that has a reference, sorted.

    `feature_rows` are those of `features.tsv`, `spectrum_rows` those of
    `feature_spectra.tsv.gz`, and `references` holds the reference spectra of
    each pair of first InChIKey block and ionization mode.
    """
    spectra: dict[str, list[str]] = defaultdict(list)
    for row in spectrum_rows:
        spectra[row["feature"]].append(row["spectrum"])
    annotated = {
        (row["feature"], row["firstBlock"]): (row["ionization"], float(row["precursorMz"]))
        for row in feature_rows
    }
    rows = []
    for (feature, first_block), (ionization, precursor_mz) in sorted(annotated.items()):
        best = best_reference(
            fragmentation_spectrum(spectra[feature]),
            precursor_mz,
            references.get((first_block, ionization), ()),
        )
        if best is not None:
            reference, cosine, matched = best
            rows.append(
                (
                    feature,
                    first_block,
                    reference.accession,
                    reference.title,
                    reference.licence,
                    f"{cosine:.4f}",
                    matched,
                )
            )
    return rows


def _weighted_fragments(peaks: Sequence[Peak], precursor_mz: float) -> list[Peak]:
    kept = [
        (mz, math.sqrt(intensity))
        for mz, intensity in peaks
        if mz < precursor_mz - PRECURSOR_WINDOW and intensity > 0
    ]
    norm = math.sqrt(sum(weight * weight for _, weight in kept))
    return [(mz, weight / norm) for mz, weight in kept]
