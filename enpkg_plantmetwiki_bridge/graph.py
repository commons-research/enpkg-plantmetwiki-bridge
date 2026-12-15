"""The survey as an RDF graph. Nothing here touches the network.

The terms are described in `docs/vocab.ttl`.
"""

from __future__ import annotations

import html
import re
import urllib.parse
from collections import defaultdict
from collections.abc import Iterable, Mapping

from .reconcile import bracketed_iri, wikidata_chemicals

BASE = "https://commons-research.github.io/enpkg-plantmetwiki-bridge/"
VOCABULARY = BASE + "vocab.ttl#"

_RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
_RDFS_LABEL = "<http://www.w3.org/2000/01/rdf-schema#label>"
_DESCRIPTION = "<http://purl.org/dc/terms/description>"
_XSD_INTEGER = "<http://www.w3.org/2001/XMLSchema#integer>"
_XSD_DOUBLE = "<http://www.w3.org/2001/XMLSchema#double>"
_INCHIKEY = re.compile(r"[A-Z]{14}-[A-Z]{10}-[A-Z]")
_FIRST_BLOCK = re.compile(r"[A-Z]{14}")
_TAXONOMY_NUMBER = re.compile(r"NCBITaxon_(\d+)$")
_LITERAL_ESCAPES = str.maketrans(
    {"\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r"}
)
_ANNOTATION_TOOLS = {"SiriusStructureAnnotation": "SIRIUS", "IsdbAnnotation": "ISDB"}
_SCORES = (
    "siriusScore",
    "zodiacScore",
    "cosmicScore",
    "spectralScore",
    "taxonomicScore",
    "consistencyScore",
    "finalScore",
)
_MASSBANK_RECORD = "https://massbank.eu/MassBank/RecordDisplay?id="
_FRAME = re.compile(r"\|FRAME:\s*(\S+)\s*([^|]*)\|")
_NUMBERED_CITATION = re.compile(r"\|CITS:\s*\[(\d+)\]\s*\|")
_OTHER_CITATION = re.compile(r"\s*\|CITS:[^|]*\|")
_TAG = re.compile(r"<[^>]+>")


def survey_triples(
    *,
    coverage: Iterable[Mapping[str, str]],
    metabolites: Iterable[Mapping[str, str]],
    smiles: Iterable[Mapping[str, str]],
    features: Iterable[Mapping[str, str]],
    descriptions: Iterable[Mapping[str, str]],
    wikidata: Iterable[Mapping[str, str]],
    references: Iterable[Mapping[str, str]],
    structure_taxa: Iterable[Mapping[str, str]],
    occurrences: Iterable[Mapping[str, str]],
    stereoisomers: Iterable[Mapping[str, str]],
) -> list[str]:
    """Return the survey as sorted, distinct N-Triples lines.

    Each argument takes the rows of the survey table of the same name
    (`wikidata` those of `wikidata_chemicals.tsv`, `smiles` those of
    `metabolite_smiles.tsv`, `references` those of `reference_matches.tsv`,
    `structure_taxa` those of `enpkg_structure_taxa.tsv`, `occurrences` those
    of `wikidata_occurrences.tsv.gz`, `stereoisomers` those of
    `wikidata_stereoisomers.tsv`).

    A taxon has one match per PlantMetWiki taxon of its species or genus. A
    match points to the pathways of that PlantMetWiki taxon, a pathway to its
    metabolites, a metabolite to its structure (the first InChIKey block). An
    observation ties a taxon to a structure annotated in its extracts. An
    annotation ties a feature to the observations it supports and carries the
    scores of its tool. A comparison ties a feature and a structure to the most
    similar MassBank record. A metabolite with several recorded SMILES keeps
    the first in sort order.

    A structure carries the number of ENPKG taxa it is annotated in, zero
    when `structure_taxa` does not list it. A report ties a taxon to a
    structure of the survey that Wikidata states as found in that taxon, on
    the item of any stereoisomer. A structure with a metabolite Wikidata does
    not hold points to the Wikidata items of the same first InChIKey block.

    Raises `ValueError` for an IRI or an InChIKey that is not well formed.
    """
    metabolite_rows = list(metabolites)
    first_smiles: dict[str, str] = {}
    for row in smiles:
        known = first_smiles.get(row["inchikey"])
        if known is None or row["smiles"] < known:
            first_smiles[row["inchikey"]] = row["smiles"]
    chemicals = wikidata_chemicals({row["inchikey"] for row in metabolite_rows}, wikidata)
    annotated_in: dict[str, str] = {}
    triples: set[str] = set()
    for row in structure_taxa:
        annotated_in[row["firstBlock"]] = row["taxa"]
        triples.add(f"<{BASE}survey.rete> {_term('taxaWithAnnotations')} {_integer(row['allTaxa'])} .")

    names_of_item: dict[str, set[str]] = defaultdict(set)
    for row in coverage:
        names_of_item[row["wikidata"]].add(row["enpkg_taxon"])
        taxon = _taxon(row["enpkg_taxon"])
        match = _match(row["enpkg_taxon"], row["plantmetwiki_taxon"])
        triples |= {
            f"{taxon} {_RDF_TYPE} {_term('Taxon')} .",
            f"{taxon} {_RDFS_LABEL} {_literal(row['enpkg_taxon'])} .",
            f"{taxon} {_term('wikidata')} {bracketed_iri(row['wikidata'])} .",
            f"{taxon} {_term('annotatedFeatures')} {_integer(row['enpkg_annotated_features'])} .",
            f"{match} {_RDF_TYPE} {_term('Match')} .",
            f"{match} {_term('taxon')} {taxon} .",
            f"{match} {_term('level')} {_literal(row['match_level'])} .",
            f"{match} {_term('plantmetwikiTaxon')} {bracketed_iri(row['plantmetwiki_taxon'])} .",
            f"{match} {_term('plantmetwikiName')} {_literal(row['plantmetwiki_name'])} .",
        }

    pathways: set[str] = set()
    first_blocks: set[str] = set()
    for row in metabolite_rows:
        inchikey = row["inchikey"]
        if _INCHIKEY.fullmatch(inchikey) is None:
            raise ValueError(f"not an InChIKey: {inchikey!r}")
        first_block = inchikey[:14]
        first_blocks.add(first_block)
        taxon = _taxon(row["enpkgTaxon"])
        pathway = bracketed_iri(row["pathway"])
        pathways.add(row["pathway"])
        metabolite = f"<https://identifiers.org/inchikey/{inchikey}>"
        structure = _structure(first_block)
        triples |= {
            f"{_match(row['enpkgTaxon'], row['plantmetwikiTaxon'])} {_term('pathway')} {pathway} .",
            f"{pathway} {_RDF_TYPE} {_term('Pathway')} .",
            f"{pathway} {_RDFS_LABEL} {_literal(row['pathwayTitle'])} .",
            f"{pathway} {_term('metabolite')} {metabolite} .",
            f"{metabolite} {_RDF_TYPE} {_term('Metabolite')} .",
            f"{metabolite} {_RDFS_LABEL} {_literal(row['metaboliteLabel'])} .",
            f"{metabolite} {_term('inchikey')} {_literal(inchikey)} .",
            f"{metabolite} {_term('structure')} {structure} .",
            f"{structure} {_RDF_TYPE} {_term('Structure')} .",
            f"{structure} {_term('inchikeyFirstBlock')} {_literal(first_block)} .",
            f"{structure} {_term('annotatedInTaxa')} {_integer(annotated_in.get(first_block, '0'))} .",
        }
        if inchikey in first_smiles:
            triples.add(f"{metabolite} {_term('smiles')} {_literal(first_smiles[inchikey])} .")
        if inchikey in chemicals:
            item, how = chemicals[inchikey]
            triples |= {
                f"{metabolite} {_term('wikidata')} {bracketed_iri(item)} .",
                f"{metabolite} {_term('wikidataMatch')} {_literal(how)} .",
            }
        if int(row["featuresSameStructure"]) > 0:
            observation = _observation(row["enpkgTaxon"], first_block)
            triples |= {
                f"{observation} {_RDF_TYPE} {_term('Observation')} .",
                f"{observation} {_term('taxon')} {taxon} .",
                f"{observation} {_term('structure')} {structure} .",
                f"{observation} {_term('features')} {_integer(row['featuresSameStructure'])} .",
            }

    for row in occurrences:
        first_block = row["inchikey"][:14]
        if first_block not in first_blocks:
            continue
        for name in names_of_item.get(row["taxon"], ()):
            report = f"<{BASE}report/{_slug(name)}/{first_block}>"
            triples |= {
                f"{report} {_RDF_TYPE} {_term('Report')} .",
                f"{report} {_term('taxon')} {_taxon(name)} .",
                f"{report} {_term('structure')} {_structure(first_block)} .",
                f"{report} {_term('wikidata')} {bracketed_iri(row['compound'])} .",
            }

    unmatched_blocks = {
        row["inchikey"][:14] for row in metabolite_rows if row["inchikey"] not in chemicals
    }
    for row in stereoisomers:
        first_block = row["inchikey"][:14]
        if first_block not in unmatched_blocks:
            continue
        item = bracketed_iri(row["item"])
        triples |= {
            f"{_structure(first_block)} {_term('stereoisomer')} {item} .",
            f"{item} {_RDF_TYPE} {_term('Stereoisomer')} .",
            f"{item} {_term('inchikey')} {_literal(row['inchikey'])} .",
        }
        if row["label"]:
            triples.add(f"{item} {_RDFS_LABEL} {_literal(row['label'])} .")

    for row in descriptions:
        if row["pathway"] in pathways:
            triples.add(
                f"{bracketed_iri(row['pathway'])} {_DESCRIPTION} {_literal(plain_description(row['description']))} ."
            )

    for row in features:
        feature = bracketed_iri(row["feature"])
        annotation = bracketed_iri(row["annotation"])
        tool = _ANNOTATION_TOOLS[row["annotationType"].rsplit("/", 1)[-1]]
        triples |= {
            f"{annotation} {_RDF_TYPE} {_term('Annotation')} .",
            f"{annotation} {_term('feature')} {feature} .",
            f"{annotation} {_term('observation')} {_observation(row['enpkgTaxon'], row['firstBlock'])} .",
            f"{annotation} {_term('tool')} {_literal(tool)} .",
            f"{annotation} {_term('candidates')} {_integer(row['candidates'])} .",
            f"{feature} {_RDF_TYPE} {_term('Feature')} .",
            f"{feature} {_term('usi')} {_literal(row['usi'])} .",
            f"{feature} {_term('fileUsi')} {_literal(row['fileUsi'])} .",
            f"{feature} {_term('ionization')} {_literal(row['ionization'])} .",
            f"{feature} {_term('precursorMz')} {_double(row['precursorMz'])} .",
            f"{feature} {_term('retentionTime')} {_double(row['retentionTime'])} .",
            f"{feature} {_term('sample')} {_literal(row['sample'].removeprefix('Sample '))} .",
        }
        if row["organ"]:
            triples.add(f"{feature} {_term('organ')} {_literal(row['organ'])} .")
        if row["adduct"]:
            triples.add(f"{annotation} {_term('adduct')} {_literal(row['adduct'])} .")
        for score in _SCORES:
            if row[score]:
                triples.add(f"{annotation} {_term(score)} {_double(row[score])} .")

    for row in references:
        feature_name = urllib.parse.quote(row["feature"].rsplit("/", 1)[-1], safe="")
        comparison = f"<{BASE}comparison/{row['firstBlock']}/{feature_name}>"
        accession = row["accession"]
        triples |= {
            f"{comparison} {_RDF_TYPE} {_term('Comparison')} .",
            f"{comparison} {_term('feature')} {bracketed_iri(row['feature'])} .",
            f"{comparison} {_term('structure')} {_structure(row['firstBlock'])} .",
            f"{comparison} {_term('reference')} {bracketed_iri(_MASSBANK_RECORD + accession)} .",
            f"{comparison} {_term('referenceUsi')} {_literal('mzspec:MASSBANK::accession:' + accession)} .",
            f"{comparison} {_term('referenceTitle')} {_literal(row['title'])} .",
            f"{comparison} {_term('referenceLicence')} {_literal(row['licence'])} .",
            f"{comparison} {_term('cosine')} {_double(row['cosine'])} .",
            f"{comparison} {_term('matchedPeaks')} {_integer(row['matchedPeaks'])} .",
        }
    return sorted(triples)


def plain_description(markup: str) -> str:
    """Turn a PlantCyc pathway comment into plain text.

    `|FRAME: ID name|` keeps the name, or the identifier when there is none.
    A citation that is a PubMed number becomes `(PMID number)` and any other
    citation key is dropped. Tags are removed and character entities decoded.
    """
    text = _FRAME.sub(lambda frame: frame.group(2).strip() or frame.group(1), markup)
    text = _NUMBERED_CITATION.sub(r"(PMID \1)", text)
    text = _OTHER_CITATION.sub("", text)
    text = html.unescape(_TAG.sub("", text))
    return " ".join(text.split())


def _taxon(name: str) -> str:
    return f"<{BASE}taxon/{_slug(name)}>"


def _match(taxon_name: str, plantmetwiki_taxon: str) -> str:
    number = _TAXONOMY_NUMBER.search(plantmetwiki_taxon)
    if number is None:
        raise ValueError(f"not an NCBITaxon IRI: {plantmetwiki_taxon!r}")
    return f"<{BASE}match/{_slug(taxon_name)}/{number.group(1)}>"


def _structure(first_block: str) -> str:
    return f"<{BASE}structure/{first_block}>"


def _observation(taxon_name: str, first_block: str) -> str:
    if _FIRST_BLOCK.fullmatch(first_block) is None:
        raise ValueError(f"not a first InChIKey block: {first_block!r}")
    return f"<{BASE}observation/{_slug(taxon_name)}/{first_block}>"


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _term(name: str) -> str:
    return f"<{VOCABULARY}{name}>"


def _literal(text: str) -> str:
    return '"' + text.translate(_LITERAL_ESCAPES) + '"'


def _integer(text: str) -> str:
    return f'"{int(text)}"^^{_XSD_INTEGER}'


def _double(text: str) -> str:
    return f'"{float(text)!r}"^^{_XSD_DOUBLE}'
