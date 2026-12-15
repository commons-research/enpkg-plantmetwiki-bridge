"""Taxon reconciliation between ENPKG and PlantMetWiki, and SPARQL query rendering.

Nothing here touches the network. The functions take the rows the three
endpoints returned and give back plain data.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, fields

NCBITAXON_PREFIX = "http://purl.obolibrary.org/obo/NCBITaxon_"

_SAFE_IRI = re.compile(r"https?://[^\s<>\"{}|\\^`]+")
_PLACEHOLDER = re.compile(r"\{\{(\w+)\}\}")


@dataclass(frozen=True)
class TaxonMatch:
    """One ENPKG taxon paired with one PlantMetWiki taxon, or left unmatched.

    `match_level` is `species` when both graphs hold the same NCBI taxon,
    `genus` when PlantMetWiki holds another member of the same genus, and
    `none` when PlantMetWiki holds nothing from that genus. Identifiers are
    full IRIs and are empty when unknown.
    """

    enpkg_taxon: str
    wikidata: str
    enpkg_materials: int
    ncbi_taxon: str
    genus_name: str
    ncbi_genus: str
    match_level: str
    plantmetwiki_taxon: str
    plantmetwiki_name: str


MATCH_FIELDS = tuple(field.name for field in fields(TaxonMatch))


def reconcile_taxa(
    enpkg_rows: Iterable[Mapping[str, str]],
    wikidata_rows: Iterable[Mapping[str, str]],
    plantmetwiki_rows: Iterable[Mapping[str, str]],
) -> list[TaxonMatch]:
    """Pair every ENPKG taxon with the PlantMetWiki taxa of the same species or genus.

    `enpkg_rows` carry `taxon`, `wikidata` and `materials`. `wikidata_rows`
    carry `taxon` (the Wikidata IRI), `ncbi`, `genusName` and `genusNcbi`,
    the two NCBI values being bare taxonomy numbers. `plantmetwiki_rows`
    carry `taxon` and `genus` as NCBITaxon IRIs, and `name`.

    A taxon with no counterpart comes back once, with `match_level` `none`.
    """
    identifiers_by_wikidata: dict[str, list[Mapping[str, str]]] = defaultdict(list)
    for row in wikidata_rows:
        identifiers_by_wikidata[row["taxon"]].append(row)

    plantmetwiki_by_taxon: dict[str, Mapping[str, str]] = {}
    plantmetwiki_by_genus: dict[str, list[Mapping[str, str]]] = defaultdict(list)
    for row in plantmetwiki_rows:
        plantmetwiki_by_taxon[row["taxon"]] = row
        if row["genus"]:
            plantmetwiki_by_genus[row["genus"]].append(row)

    matches: list[TaxonMatch] = []
    for enpkg_row in enpkg_rows:
        identifier_rows = identifiers_by_wikidata.get(enpkg_row["wikidata"], [])
        paired: dict[str, TaxonMatch] = {}
        for identifiers in identifier_rows:
            species = plantmetwiki_by_taxon.get(_ncbitaxon_iri(identifiers["ncbi"]))
            if species is not None:
                paired.setdefault(
                    species["taxon"],
                    _match(enpkg_row, identifiers, "species", species),
                )
        for identifiers in identifier_rows:
            congeners = plantmetwiki_by_genus.get(
                _ncbitaxon_iri(identifiers["genusNcbi"]), []
            )
            for congener in sorted(congeners, key=lambda row: row["name"]):
                paired.setdefault(
                    congener["taxon"],
                    _match(enpkg_row, identifiers, "genus", congener),
                )
        if paired:
            matches.extend(paired.values())
        else:
            identifiers = identifier_rows[0] if identifier_rows else {}
            matches.append(_match(enpkg_row, identifiers, "none", {}))
    return matches


def taxon_pair_rows(matches: Iterable[TaxonMatch]) -> str:
    """Render matched taxa as rows of a SPARQL `VALUES (?wikidata ?plantmetwikiTaxon ?matchLevel)` block.

    Unmatched taxa are skipped. Raises `ValueError` when nothing is left,
    because an empty block would make the query silently return nothing.
    """
    rows = [
        f'({bracketed_iri(match.wikidata)} {bracketed_iri(match.plantmetwiki_taxon)} "{match.match_level}")'
        for match in matches
        if match.match_level != "none"
    ]
    if not rows:
        raise ValueError("no matched taxon to query")
    return "\n    ".join(rows)


def iri_list(iris: Iterable[str]) -> str:
    """Render IRIs as the space-separated body of a SPARQL `VALUES` block.

    Raises `ValueError` for text that is not a plain http(s) IRI, which keeps
    an endpoint's answer from injecting SPARQL into the next query.
    """
    return " ".join(bracketed_iri(iri) for iri in iris)


def string_literal(text: str) -> str:
    """Render text as a quoted SPARQL string, escaped so it cannot end the string early."""
    escaped = text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n").replace("\r", "\\r")
    return f'"{escaped}"'


def candidate_inchikeys(inchikeys: Iterable[str]) -> list[str]:
    """Return the keys to look up in Wikidata for these InChIKeys, sorted.

    The last character of an InChIKey encodes added or removed protons, `N`
    meaning none. Wikidata mostly holds neutral forms while PlantCyc records
    the charged ones, so each key comes with its neutral twin.
    """
    return sorted({candidate for key in inchikeys for candidate in (key, _neutral(key))})


def wikidata_chemicals(
    inchikeys: Iterable[str], wikidata_rows: Iterable[Mapping[str, str]]
) -> dict[str, tuple[str, str]]:
    """Pair each InChIKey with a Wikidata item and how it was matched.

    `wikidata_rows` carry `inchikey` and `item`. The match is `exact` when
    Wikidata holds the key itself, and `neutral form` when it only holds the
    same structure without added or removed protons. Among several items of
    one key the oldest wins. A key Wikidata does not hold is left out.
    """
    items: dict[str, str] = {}
    for row in wikidata_rows:
        known = items.get(row["inchikey"])
        if known is None or _item_number(row["item"]) < _item_number(known):
            items[row["inchikey"]] = row["item"]
    chemicals: dict[str, tuple[str, str]] = {}
    for key in inchikeys:
        if key in items:
            chemicals[key] = (items[key], "exact")
        elif _neutral(key) in items:
            chemicals[key] = (items[_neutral(key)], "neutral form")
    return chemicals


def unmatched_first_blocks(
    inchikeys: Iterable[str], wikidata_rows: Iterable[Mapping[str, str]]
) -> list[str]:
    """Return the first InChIKey blocks holding a key that `wikidata_chemicals` leaves unpaired, sorted.

    These are the skeletons to look up in Wikidata under another
    stereochemistry, because PlantCyc often defines fewer or other
    stereocentres than Wikidata does for the same compound.
    """
    keys = set(inchikeys)
    paired = wikidata_chemicals(keys, wikidata_rows)
    return sorted({key[:14] for key in keys if key not in paired})


def render_query(template: str, **blocks: str) -> str:
    """Fill the `{{name}}` placeholders of a query template.

    Raises `ValueError` when the template lacks a given placeholder or keeps
    one that was not given.
    """
    rendered = template
    for name, block in blocks.items():
        placeholder = "{{" + name + "}}"
        if placeholder not in rendered:
            raise ValueError(f"the query template has no {placeholder} placeholder")
        rendered = rendered.replace(placeholder, block)
    unfilled = _PLACEHOLDER.search(rendered)
    if unfilled is not None:
        raise ValueError(f"the placeholder {unfilled.group(0)} was not filled")
    return rendered


def _match(
    enpkg_row: Mapping[str, str],
    identifiers: Mapping[str, str],
    match_level: str,
    plantmetwiki_row: Mapping[str, str],
) -> TaxonMatch:
    return TaxonMatch(
        enpkg_taxon=enpkg_row["taxon"],
        wikidata=enpkg_row["wikidata"],
        enpkg_materials=int(enpkg_row["materials"]),
        ncbi_taxon=_ncbitaxon_iri(identifiers.get("ncbi", "")),
        genus_name=identifiers.get("genusName", ""),
        ncbi_genus=_ncbitaxon_iri(identifiers.get("genusNcbi", "")),
        match_level=match_level,
        plantmetwiki_taxon=plantmetwiki_row.get("taxon", ""),
        plantmetwiki_name=plantmetwiki_row.get("name", ""),
    )


def _neutral(inchikey: str) -> str:
    return inchikey[:-1] + "N"


def _item_number(item: str) -> int:
    return int(item.rsplit("Q", 1)[1])


def _ncbitaxon_iri(taxonomy_number: str) -> str:
    return NCBITAXON_PREFIX + taxonomy_number if taxonomy_number else ""


def bracketed_iri(iri: str) -> str:
    """Wrap a plain http(s) IRI in angle brackets, or raise `ValueError`."""
    if _SAFE_IRI.fullmatch(iri) is None:
        raise ValueError(f"not a plain http(s) IRI: {iri!r}")
    return f"<{iri}>"
