"""The species-level survey as an RDF graph. Nothing here touches the network.

The terms are described in `docs/vocab.ttl`.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping

from .reconcile import bracketed_iri

BASE = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/"
VOCABULARY = BASE + "vocab.ttl#"

_RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
_RDFS_LABEL = "<http://www.w3.org/2000/01/rdf-schema#label>"
_XSD_INTEGER = "<http://www.w3.org/2001/XMLSchema#integer>"
_INCHIKEY = re.compile(r"[A-Z]{14}-[A-Z]{10}-[A-Z]")
_LITERAL_ESCAPES = str.maketrans(
    {"\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r"}
)


def survey_triples(
    coverage_rows: Iterable[Mapping[str, str]],
    metabolite_rows: Iterable[Mapping[str, str]],
    smiles_rows: Iterable[Mapping[str, str]],
) -> list[str]:
    """Return the survey as sorted, distinct N-Triples lines.

    The rows are those of `coverage.tsv`, `metabolites.tsv` and
    `metabolite_smiles.tsv`. A taxon points to its pathways, a pathway to its
    metabolites, a metabolite to its structure (the first InChIKey block), and
    an observation ties a taxon to a structure annotated in its extracts. A
    metabolite with several recorded SMILES keeps the first in sort order.

    Raises `ValueError` for an IRI or an InChIKey that is not well formed.
    """
    smiles: dict[str, str] = {}
    for row in smiles_rows:
        known = smiles.get(row["inchikey"])
        if known is None or row["smiles"] < known:
            smiles[row["inchikey"]] = row["smiles"]

    triples: set[str] = set()
    for row in coverage_rows:
        taxon = _taxon(row["enpkg_taxon"])
        triples |= {
            f"{taxon} {_RDF_TYPE} {_term('Taxon')} .",
            f"{taxon} {_RDFS_LABEL} {_literal(row['enpkg_taxon'])} .",
            f"{taxon} {_term('wikidata')} {bracketed_iri(row['wikidata'])} .",
            f"{taxon} {_term('plantmetwikiTaxon')} {bracketed_iri(row['plantmetwiki_taxon'])} .",
            f"{taxon} {_term('plantmetwikiName')} {_literal(row['plantmetwiki_name'])} .",
            f"{taxon} {_term('annotatedFeatures')} {_integer(row['enpkg_annotated_features'])} .",
        }
    for row in metabolite_rows:
        inchikey = row["inchikey"]
        if _INCHIKEY.fullmatch(inchikey) is None:
            raise ValueError(f"not an InChIKey: {inchikey!r}")
        first_block = inchikey[:14]
        taxon = _taxon(row["enpkgTaxon"])
        pathway = bracketed_iri(row["pathway"])
        metabolite = f"<https://identifiers.org/inchikey/{inchikey}>"
        structure = f"<{BASE}structure/{first_block}>"
        triples |= {
            f"{taxon} {_term('pathway')} {pathway} .",
            f"{pathway} {_RDF_TYPE} {_term('Pathway')} .",
            f"{pathway} {_RDFS_LABEL} {_literal(row['pathwayTitle'])} .",
            f"{pathway} {_term('metabolite')} {metabolite} .",
            f"{metabolite} {_RDF_TYPE} {_term('Metabolite')} .",
            f"{metabolite} {_RDFS_LABEL} {_literal(row['metaboliteLabel'])} .",
            f"{metabolite} {_term('inchikey')} {_literal(inchikey)} .",
            f"{metabolite} {_term('structure')} {structure} .",
            f"{structure} {_RDF_TYPE} {_term('Structure')} .",
            f"{structure} {_term('inchikeyFirstBlock')} {_literal(first_block)} .",
        }
        if inchikey in smiles:
            triples.add(f"{metabolite} {_term('smiles')} {_literal(smiles[inchikey])} .")
        if int(row["featuresSameStructure"]) > 0:
            observation = f"<{BASE}observation/{_slug(row['enpkgTaxon'])}/{first_block}>"
            triples |= {
                f"{observation} {_RDF_TYPE} {_term('Observation')} .",
                f"{observation} {_term('taxon')} {taxon} .",
                f"{observation} {_term('structure')} {structure} .",
                f"{observation} {_term('features')} {_integer(row['featuresSameStructure'])} .",
            }
    return sorted(triples)


def _taxon(name: str) -> str:
    return f"<{BASE}taxon/{_slug(name)}>"


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _term(name: str) -> str:
    return f"<{VOCABULARY}{name}>"


def _literal(text: str) -> str:
    return '"' + text.translate(_LITERAL_ESCAPES) + '"'


def _integer(text: str) -> str:
    return f'"{int(text)}"^^{_XSD_INTEGER}'
