"""Summaries of the rows returned by `metabolites.rq`. Nothing here touches the network.

A structure is the first block of an InChIKey, so stereoisomers count as one.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, fields

from .reconcile import TaxonMatch


@dataclass(frozen=True)
class AnnotatedMetabolite:
    """A pathway structure that ENPKG annotated in extracts of one taxon.

    `match_level` is `species` when a pathway of the same species holds the
    structure, and `genus` when only pathways of other species of the genus
    do. `metabolites` and `pathways` list every PlantMetWiki name and pathway
    of the structure, separated by ` | `. `features` is the number of LC-MS
    features annotated as that structure.
    """

    enpkg_taxon: str
    match_level: str
    inchikey_first_block: str
    metabolites: str
    features: int
    pathways: str


@dataclass(frozen=True)
class TaxonCoverage:
    """How much of the pathway chemistry of one matched pair ENPKG annotated.

    One row per ENPKG taxon and PlantMetWiki taxon. `match_level` is `species`
    or `genus`. `enpkg_annotated_features` is the number of features with any
    structural annotation in the extracts of the taxon, which bounds what can
    match.
    """

    enpkg_taxon: str
    wikidata: str
    plantmetwiki_taxon: str
    plantmetwiki_name: str
    match_level: str
    pathways: int
    pathway_structures: int
    annotated_structures: int
    enpkg_annotated_features: int


@dataclass(frozen=True)
class EvidenceCount:
    """Number of pairs of ENPKG taxon and pathway structure sharing one combination of evidence.

    `match_level` is `species` when a pathway of the same species holds the
    structure, and `genus` when only pathways of other species of the genus
    do. `reported` tells that Wikidata states the structure as found in the
    taxon, `annotated` that ENPKG annotated it in an extract of the taxon.
    """

    match_level: str
    reported: bool
    annotated: bool
    pairs: int


ANNOTATED_FIELDS = tuple(field.name for field in fields(AnnotatedMetabolite))
COVERAGE_FIELDS = tuple(field.name for field in fields(TaxonCoverage))
EVIDENCE_FIELDS = tuple(field.name for field in fields(EvidenceCount))


def annotated_metabolites(
    metabolite_rows: Iterable[Mapping[str, str]],
) -> list[AnnotatedMetabolite]:
    """List the pathway structures annotated in ENPKG, one row per taxon and structure.

    Rows of `metabolites.rq` repeat a structure for each pathway and each
    NPClassifier class. They are merged here, sorted by taxon and structure.
    """
    features: dict[tuple[str, str], int] = {}
    same_species: set[tuple[str, str]] = set()
    names: dict[tuple[str, str], set[str]] = defaultdict(set)
    pathways: dict[tuple[str, str], set[str]] = defaultdict(set)
    for row in metabolite_rows:
        count = int(row["featuresSameStructure"])
        if count == 0:
            continue
        key = (row["enpkgTaxon"], _first_block(row))
        features[key] = count
        if row["matchLevel"] == "species":
            same_species.add(key)
        names[key].add(row["metaboliteLabel"])
        pathways[key].add(row["pathwayTitle"])
    return [
        AnnotatedMetabolite(
            enpkg_taxon=taxon,
            match_level="species" if (taxon, first_block) in same_species else "genus",
            inchikey_first_block=first_block,
            metabolites=" | ".join(sorted(names[taxon, first_block])),
            features=features[taxon, first_block],
            pathways=" | ".join(sorted(pathways[taxon, first_block])),
        )
        for taxon, first_block in sorted(features)
    ]


def taxon_coverage(
    matches: Iterable[TaxonMatch],
    metabolite_rows: Iterable[Mapping[str, str]],
    feature_rows: Iterable[Mapping[str, str]],
) -> list[TaxonCoverage]:
    """Count pathways, pathway structures and annotated structures for every match.

    `feature_rows` come from `enpkg_annotated_features.rq` and carry
    `wikidata`, `taxon` and `annotatedFeatures`. A match the rows do not
    mention is kept with zero counts.
    """
    pathways: dict[tuple[str, str], set[str]] = defaultdict(set)
    structures: dict[tuple[str, str], set[str]] = defaultdict(set)
    annotated: dict[tuple[str, str], set[str]] = defaultdict(set)
    for row in metabolite_rows:
        key = (row["enpkgTaxon"], row["plantmetwikiTaxon"])
        pathways[key].add(row["pathway"])
        structures[key].add(_first_block(row))
        if int(row["featuresSameStructure"]) > 0:
            annotated[key].add(_first_block(row))
    annotated_features = {
        (row["wikidata"], row["taxon"]): int(row["annotatedFeatures"])
        for row in feature_rows
    }
    return [
        TaxonCoverage(
            enpkg_taxon=match.enpkg_taxon,
            wikidata=match.wikidata,
            plantmetwiki_taxon=match.plantmetwiki_taxon,
            plantmetwiki_name=match.plantmetwiki_name,
            match_level=match.match_level,
            pathways=len(pathways[match.enpkg_taxon, match.plantmetwiki_taxon]),
            pathway_structures=len(structures[match.enpkg_taxon, match.plantmetwiki_taxon]),
            annotated_structures=len(annotated[match.enpkg_taxon, match.plantmetwiki_taxon]),
            enpkg_annotated_features=annotated_features.get(
                (match.wikidata, match.enpkg_taxon), 0
            ),
        )
        for match in matches
    ]


def evidence_counts(
    matches: Iterable[TaxonMatch],
    metabolite_rows: Iterable[Mapping[str, str]],
    occurrence_rows: Iterable[Mapping[str, str]],
) -> list[EvidenceCount]:
    """Count the pairs of taxon and pathway structure per combination of evidence.

    `occurrence_rows` come from `wikidata_occurrences.rq` and carry `taxon`
    (the Wikidata IRI) and `inchikey`. A report counts whatever the
    stereoisomer. All eight combinations come back, species level first.
    """
    wikidata_of = {match.enpkg_taxon: match.wikidata for match in matches}
    reported = {(row["taxon"], _first_block(row)) for row in occurrence_rows}
    level: dict[tuple[str, str], str] = {}
    annotated: set[tuple[str, str]] = set()
    for row in metabolite_rows:
        key = (row["enpkgTaxon"], _first_block(row))
        if level.get(key) != "species":
            level[key] = row["matchLevel"]
        if int(row["featuresSameStructure"]) > 0:
            annotated.add(key)
    pairs: dict[tuple[str, bool, bool], int] = defaultdict(int)
    for (taxon, first_block), match_level in level.items():
        is_reported = (wikidata_of[taxon], first_block) in reported
        pairs[match_level, is_reported, (taxon, first_block) in annotated] += 1
    return [
        EvidenceCount(match_level, is_reported, is_annotated, pairs[match_level, is_reported, is_annotated])
        for match_level in ("species", "genus")
        for is_reported in (True, False)
        for is_annotated in (True, False)
    ]


def _first_block(row: Mapping[str, str]) -> str:
    return row["inchikey"][:14]
