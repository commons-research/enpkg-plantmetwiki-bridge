"""Offline tests of the RDF graph built from the survey tables."""

import importlib.util
import json
import unittest
from pathlib import Path

from enpkg_plantmetwiki_bridge.__main__ import read_table
from enpkg_plantmetwiki_bridge.graph import (
    BASE,
    VOCABULARY,
    plain_description,
    survey_triples,
)

RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
RDFS_LABEL = "<http://www.w3.org/2000/01/rdf-schema#label>"
DESCRIPTION = "<http://purl.org/dc/terms/description>"
INTEGER = "^^<http://www.w3.org/2001/XMLSchema#integer>"
DOUBLE = "^^<http://www.w3.org/2001/XMLSchema#double>"
PATHWAY = "http://rdf-plantmetwiki.bioinformatics.nl/pathways/PC1_r17"
SCOPOLAMINE = "STECJAGHUSJQJN-USLFZFAMSA-N"
FEATURE = "https://enpkg.commons-lab.org/kg/lcms_feature_mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4"
DATURA = "http://purl.obolibrary.org/obo/NCBITaxon_4076"
SURVEY_DIRECTORY = Path(__file__).parent.parent / "results" / "survey"
DASHBOARD_DIRECTORY = Path(__file__).parent.parent / "docs"
EXAMPLE_PREFIXES = f"""PREFIX v: <{VOCABULARY}>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX dcterms: <http://purl.org/dc/terms/>
"""


def coverage_row(
    taxon: str = "Datura stramonium",
    level: str = "species",
    plantmetwiki_taxon: str = DATURA,
    plantmetwiki_name: str = "Datura stramonium",
) -> dict[str, str]:
    return {
        "enpkg_taxon": taxon,
        "wikidata": "http://www.wikidata.org/entity/Q30959",
        "plantmetwiki_taxon": plantmetwiki_taxon,
        "plantmetwiki_name": plantmetwiki_name,
        "match_level": level,
        "enpkg_annotated_features": "3045",
    }


def metabolite_row(
    label: str = "scopolamine",
    inchikey: str = SCOPOLAMINE,
    features: int = 6,
    taxon: str = "Datura stramonium",
    plantmetwiki_taxon: str = DATURA,
    npc_class: str = "",
) -> dict[str, str]:
    return {
        "enpkgTaxon": taxon,
        "plantmetwikiTaxon": plantmetwiki_taxon,
        "pathway": PATHWAY,
        "pathwayTitle": "tropane alkaloids biosynthesis",
        "metaboliteLabel": label,
        "inchikey": inchikey,
        "npcClass": npc_class,
        "featuresSameStructure": str(features),
    }


SCORE_COLUMNS = ("siriusScore", "zodiacScore", "cosmicScore", "spectralScore", "taxonomicScore", "consistencyScore", "finalScore")


def feature_row(annotation: str = "SiriusStructureAnnotation", organ: str = "leaves", **scores: str) -> dict[str, str]:
    tool = "sirius" if annotation.startswith("Sirius") else "isdb"
    return dict.fromkeys(SCORE_COLUMNS, "") | scores | {
        "annotation": f"https://enpkg.commons-lab.org/kg/{tool}_mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4",
        "adduct": "[M+H]+",
        "candidates": "1",
        "enpkgTaxon": "Datura stramonium",
        "firstBlock": "STECJAGHUSJQJN",
        "feature": FEATURE,
        "usi": "mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4",
        "ionization": "pos",
        "precursorMz": "304.1539001464844",
        "retentionTime": "1.01405",
        "annotationType": "https://enpkg.commons-lab.org/kg/" + annotation,
        "sample": "Sample VGF151_E05",
        "organ": organ,
        "fileUsi": "mzspec:MSV000087728:VGF151_E05_pos.mzXML",
    }


def occurrence_row(item: str, inchikey: str, taxon: str = "http://www.wikidata.org/entity/Q30959") -> dict[str, str]:
    return {"taxon": taxon, "compound": "http://www.wikidata.org/entity/" + item, "inchikey": inchikey}


def triples(**tables) -> list[str]:
    tables.setdefault("coverage", [coverage_row()])
    tables.setdefault("metabolites", [metabolite_row()])
    for name in ("smiles", "features", "descriptions", "wikidata", "references", "structure_taxa", "occurrences", "stereoisomers"):
        tables.setdefault(name, [])
    return survey_triples(**tables)


def vocabulary(term: str) -> str:
    return f"<{VOCABULARY}{term}>"


class SurveyTriplesTest(unittest.TestCase):
    def test_one_annotated_metabolite_gives_the_whole_chain(self):
        taxon = f"<{BASE}taxon/datura-stramonium>"
        match = f"<{BASE}match/datura-stramonium/4076>"
        metabolite = f"<https://identifiers.org/inchikey/{SCOPOLAMINE}>"
        structure = f"<{BASE}structure/STECJAGHUSJQJN>"
        observation = f"<{BASE}observation/datura-stramonium/STECJAGHUSJQJN>"
        self.assertEqual(
            triples(structure_taxa=[{"firstBlock": "STECJAGHUSJQJN", "taxa": "3", "allTaxa": "1023"}]),
            sorted(
                [
                    f'<{BASE}survey.rete> {vocabulary("taxaWithAnnotations")} "1023"{INTEGER} .',
                    f'{structure} {vocabulary("annotatedInTaxa")} "3"{INTEGER} .',
                    f"{taxon} {RDF_TYPE} {vocabulary('Taxon')} .",
                    f'{taxon} {RDFS_LABEL} "Datura stramonium" .',
                    f"{taxon} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q30959> .",
                    f'{taxon} {vocabulary("annotatedFeatures")} "3045"{INTEGER} .',
                    f"{match} {RDF_TYPE} {vocabulary('Match')} .",
                    f"{match} {vocabulary('taxon')} {taxon} .",
                    f'{match} {vocabulary("level")} "species" .',
                    f"{match} {vocabulary('plantmetwikiTaxon')} <{DATURA}> .",
                    f'{match} {vocabulary("plantmetwikiName")} "Datura stramonium" .',
                    f"{match} {vocabulary('pathway')} <{PATHWAY}> .",
                    f"<{PATHWAY}> {RDF_TYPE} {vocabulary('Pathway')} .",
                    f'<{PATHWAY}> {RDFS_LABEL} "tropane alkaloids biosynthesis" .',
                    f"<{PATHWAY}> {vocabulary('metabolite')} {metabolite} .",
                    f"{metabolite} {RDF_TYPE} {vocabulary('Metabolite')} .",
                    f'{metabolite} {RDFS_LABEL} "scopolamine" .',
                    f'{metabolite} {vocabulary("inchikey")} "{SCOPOLAMINE}" .',
                    f"{metabolite} {vocabulary('structure')} {structure} .",
                    f"{structure} {RDF_TYPE} {vocabulary('Structure')} .",
                    f'{structure} {vocabulary("inchikeyFirstBlock")} "STECJAGHUSJQJN" .',
                    f"{observation} {RDF_TYPE} {vocabulary('Observation')} .",
                    f"{observation} {vocabulary('taxon')} {taxon} .",
                    f"{observation} {vocabulary('structure')} {structure} .",
                    f'{observation} {vocabulary("features")} "6"{INTEGER} .',
                ]
            ),
        )

    def test_genus_level_match_is_its_own_node_pointing_to_the_other_species(self):
        congener = "http://purl.obolibrary.org/obo/NCBITaxon_4075"
        text = "\n".join(
            triples(
                coverage=[coverage_row(), coverage_row(level="genus", plantmetwiki_taxon=congener, plantmetwiki_name="Datura metel")],
                metabolites=[metabolite_row(), metabolite_row(plantmetwiki_taxon=congener)],
            )
        )
        match = f"<{BASE}match/datura-stramonium/4075>"
        self.assertIn(f'{match} {vocabulary("level")} "genus" .', text)
        self.assertIn(f'{match} {vocabulary("plantmetwikiName")} "Datura metel" .', text)
        self.assertIn(f"{match} {vocabulary('pathway')} <{PATHWAY}> .", text)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Taxon')}"), 1)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Observation')}"), 1)

    def test_structure_annotated_nowhere_in_enpkg_counts_zero_taxa(self):
        text = "\n".join(
            triples(
                metabolites=[metabolite_row(features=0)],
                structure_taxa=[{"firstBlock": "RKUNBYITZUJHSG", "taxa": "9", "allTaxa": "1023"}],
            )
        )
        self.assertIn(f'<{BASE}structure/STECJAGHUSJQJN> {vocabulary("annotatedInTaxa")} "0"{INTEGER} .', text)
        self.assertNotIn("RKUNBYITZUJHSG", text)

    def test_wikidata_occurrence_becomes_a_report_whatever_the_stereoisomer(self):
        text = "\n".join(
            triples(
                occurrences=[
                    occurrence_row("Q337188", SCOPOLAMINE),
                    occurrence_row("Q27106226", "STECJAGHUSJQJN-UHFFFAOYSA-N"),
                ]
            )
        )
        report = f"<{BASE}report/datura-stramonium/STECJAGHUSJQJN>"
        for line in (
            f"{report} {RDF_TYPE} {vocabulary('Report')} .",
            f"{report} {vocabulary('taxon')} <{BASE}taxon/datura-stramonium> .",
            f"{report} {vocabulary('structure')} <{BASE}structure/STECJAGHUSJQJN> .",
            f"{report} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q337188> .",
            f"{report} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q27106226> .",
        ):
            self.assertIn(line, text)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Report')}"), 1)

    def test_occurrence_in_another_taxon_or_of_another_structure_adds_no_report(self):
        text = "\n".join(
            triples(
                occurrences=[
                    occurrence_row("Q337188", SCOPOLAMINE, taxon="http://www.wikidata.org/entity/Q1"),
                    occurrence_row("Q407592", "RKUNBYITZUJHSG-FXUDXRNXSA-N"),
                ]
            )
        )
        self.assertNotIn("Report", text)

    def test_taxa_sharing_one_wikidata_item_each_get_the_report(self):
        text = "\n".join(
            triples(
                coverage=[coverage_row(), coverage_row(taxon="Datura tatula")],
                metabolites=[metabolite_row(), metabolite_row(taxon="Datura tatula", features=0)],
                occurrences=[occurrence_row("Q337188", SCOPOLAMINE)],
            )
        )
        self.assertIn(f"<{BASE}report/datura-stramonium/STECJAGHUSJQJN> {RDF_TYPE} {vocabulary('Report')} .", text)
        self.assertIn(f"<{BASE}report/datura-tatula/STECJAGHUSJQJN> {RDF_TYPE} {vocabulary('Report')} .", text)

    def test_metabolite_without_item_points_to_the_wikidata_items_of_its_skeleton(self):
        amyrin = "JCGXIYQLRYPHDG-ZBYJLJTQSA-N"
        text = "\n".join(
            triples(
                metabolites=[metabolite_row(), metabolite_row("30-hydroxy-11-oxo-β-amyrin", amyrin, 0)],
                wikidata=[{"inchikey": SCOPOLAMINE, "item": "http://www.wikidata.org/entity/Q337188"}],
                stereoisomers=[
                    {"item": "http://www.wikidata.org/entity/Q27139724", "inchikey": "JCGXIYQLRYPHDG-DQOTWGJISA-N", "label": "30-hydroxy-11-oxo-beta-amyrin"},
                    {"item": "http://www.wikidata.org/entity/Q105124815", "inchikey": "JCGXIYQLRYPHDG-UHFFFAOYSA-N", "label": ""},
                    {"item": "http://www.wikidata.org/entity/Q999", "inchikey": "STECJAGHUSJQJN-UHFFFAOYSA-N", "label": "flat scopolamine"},
                    {"item": "http://www.wikidata.org/entity/Q998", "inchikey": "ZZZZZZZZZZZZZZ-UHFFFAOYSA-N", "label": "found by the search by chance"},
                ],
            )
        )
        structure = f"<{BASE}structure/JCGXIYQLRYPHDG>"
        item = "<http://www.wikidata.org/entity/Q27139724>"
        flat = "<http://www.wikidata.org/entity/Q105124815>"
        for line in (
            f"{structure} {vocabulary('stereoisomer')} {item} .",
            f"{structure} {vocabulary('stereoisomer')} {flat} .",
            f"{item} {RDF_TYPE} {vocabulary('Stereoisomer')} .",
            f'{item} {RDFS_LABEL} "30-hydroxy-11-oxo-beta-amyrin" .',
            f'{item} {vocabulary("inchikey")} "JCGXIYQLRYPHDG-DQOTWGJISA-N" .',
            f'{flat} {vocabulary("inchikey")} "JCGXIYQLRYPHDG-UHFFFAOYSA-N" .',
        ):
            self.assertIn(line, text)
        self.assertNotIn(f"{flat} {RDFS_LABEL}", text)
        self.assertNotIn("Q999", text)
        self.assertNotIn("Q998", text)

    def test_feature_carries_what_the_gnps_links_need(self):
        text = "\n".join(triples(features=[feature_row(), feature_row("IsdbAnnotation")]))
        feature = f"<{FEATURE}>"
        for line in (
            f"{feature} {RDF_TYPE} {vocabulary('Feature')} .",
            f'{feature} {vocabulary("usi")} "mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4" .',
            f'{feature} {vocabulary("fileUsi")} "mzspec:MSV000087728:VGF151_E05_pos.mzXML" .',
            f'{feature} {vocabulary("ionization")} "pos" .',
            f'{feature} {vocabulary("precursorMz")} "304.1539001464844"{DOUBLE} .',
            f'{feature} {vocabulary("retentionTime")} "1.01405"{DOUBLE} .',
            f'{feature} {vocabulary("sample")} "VGF151_E05" .',
            f'{feature} {vocabulary("organ")} "leaves" .',
        ):
            self.assertIn(line, text)

    def test_annotation_carries_its_tool_its_scores_and_what_it_supports(self):
        text = "\n".join(
            triples(
                features=[
                    feature_row(siriusScore="84.98", zodiacScore="0.995", cosmicScore="0.914"),
                    feature_row("IsdbAnnotation", spectralScore="0.687", taxonomicScore="8.0", consistencyScore="3.0", finalScore="12.25"),
                ]
            )
        )
        sirius = "<https://enpkg.commons-lab.org/kg/sirius_mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4>"
        isdb = "<https://enpkg.commons-lab.org/kg/isdb_mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4>"
        observation = f"<{BASE}observation/datura-stramonium/STECJAGHUSJQJN>"
        for line in (
            f"{sirius} {RDF_TYPE} {vocabulary('Annotation')} .",
            f"{sirius} {vocabulary('feature')} <{FEATURE}> .",
            f"{sirius} {vocabulary('observation')} {observation} .",
            f'{sirius} {vocabulary("tool")} "SIRIUS" .',
            f'{sirius} {vocabulary("adduct")} "[M+H]+" .',
            f'{sirius} {vocabulary("candidates")} "1"{INTEGER} .',
            f'{sirius} {vocabulary("siriusScore")} "84.98"{DOUBLE} .',
            f'{sirius} {vocabulary("zodiacScore")} "0.995"{DOUBLE} .',
            f'{sirius} {vocabulary("cosmicScore")} "0.914"{DOUBLE} .',
            f'{isdb} {vocabulary("tool")} "ISDB" .',
            f'{isdb} {vocabulary("spectralScore")} "0.687"{DOUBLE} .',
            f'{isdb} {vocabulary("taxonomicScore")} "8.0"{DOUBLE} .',
            f'{isdb} {vocabulary("consistencyScore")} "3.0"{DOUBLE} .',
            f'{isdb} {vocabulary("finalScore")} "12.25"{DOUBLE} .',
        ):
            self.assertIn(line, text)
        self.assertNotIn(f"{isdb} {vocabulary('siriusScore')}", text)

    def test_reference_match_becomes_a_comparison_of_the_feature_with_a_massbank_record(self):
        text = "\n".join(
            triples(
                features=[feature_row()],
                references=[
                    {
                        "feature": FEATURE,
                        "firstBlock": "STECJAGHUSJQJN",
                        "accession": "MSBNK-ACES_SU-AS000770",
                        "title": "Scopolamine; LC-ESI-QFT; MS2; [M+H]+",
                        "licence": "CC BY",
                        "cosine": "0.8312",
                        "matchedPeaks": "7",
                    }
                ],
            )
        )
        comparison = f"<{BASE}comparison/STECJAGHUSJQJN/lcms_feature_mzspec%3AMSV000087728%3AVGF151_E05_features_ms2_pos.mgf%3Ascan%3A4>"
        for line in (
            f"{comparison} {RDF_TYPE} {vocabulary('Comparison')} .",
            f"{comparison} {vocabulary('feature')} <{FEATURE}> .",
            f"{comparison} {vocabulary('structure')} <{BASE}structure/STECJAGHUSJQJN> .",
            f"{comparison} {vocabulary('reference')} <https://massbank.eu/MassBank/RecordDisplay?id=MSBNK-ACES_SU-AS000770> .",
            f'{comparison} {vocabulary("referenceUsi")} "mzspec:MASSBANK::accession:MSBNK-ACES_SU-AS000770" .',
            f'{comparison} {vocabulary("referenceTitle")} "Scopolamine; LC-ESI-QFT; MS2; [M+H]+" .',
            f'{comparison} {vocabulary("referenceLicence")} "CC BY" .',
            f'{comparison} {vocabulary("cosine")} "0.8312"{DOUBLE} .',
            f'{comparison} {vocabulary("matchedPeaks")} "7"{INTEGER} .',
        ):
            self.assertIn(line, text)

    def test_feature_without_organ_has_no_organ_triple(self):
        text = "\n".join(triples(features=[feature_row(organ="")]))
        self.assertNotIn(vocabulary("organ"), text)

    def test_metabolite_links_to_wikidata_exactly_or_through_its_neutral_form(self):
        littorine = "FNRXUEYLFZLOEZ-FXUDXRNXSA-O"
        text = "\n".join(
            triples(
                metabolites=[metabolite_row(), metabolite_row("littorine", littorine, 4)],
                wikidata=[
                    {"inchikey": SCOPOLAMINE, "item": "http://www.wikidata.org/entity/Q337188"},
                    {"inchikey": "FNRXUEYLFZLOEZ-FXUDXRNXSA-N", "item": "http://www.wikidata.org/entity/Q27106226"},
                ],
            )
        )
        scopolamine = f"<https://identifiers.org/inchikey/{SCOPOLAMINE}>"
        charged = f"<https://identifiers.org/inchikey/{littorine}>"
        self.assertIn(f"{scopolamine} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q337188> .", text)
        self.assertIn(f'{scopolamine} {vocabulary("wikidataMatch")} "exact" .', text)
        self.assertIn(f"{charged} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q27106226> .", text)
        self.assertIn(f'{charged} {vocabulary("wikidataMatch")} "neutral form" .', text)

    def test_pathway_description_is_stored_as_plain_text(self):
        text = "\n".join(
            triples(
                descriptions=[
                    {"pathway": PATHWAY, "description": "Found in |FRAME: TAX-4076 <i>Datura</i>| |CITS: [123]|."},
                    {"pathway": "http://example.org/other", "description": "Not in the survey."},
                ]
            )
        )
        self.assertIn(f'<{PATHWAY}> {DESCRIPTION} "Found in Datura (PMID 123)." .', text)
        self.assertNotIn("Not in the survey.", text)

    def test_backslashes_and_quotes_are_escaped_in_literals(self):
        text = "\n".join(
            triples(
                metabolites=[metabolite_row(label='the "odd" one')],
                smiles=[{"inchikey": SCOPOLAMINE, "smiles": r"C(/O)=C\C"}],
            )
        )
        self.assertIn(r'"the \"odd\" one"', text)
        self.assertIn(r'"C(/O)=C\\C"', text)

    def test_metabolite_without_feature_or_smiles_has_no_observation_and_no_smiles(self):
        text = "\n".join(triples(metabolites=[metabolite_row(features=0)]))
        self.assertNotIn("Observation", text)
        self.assertNotIn(vocabulary("smiles"), text)
        self.assertIn(vocabulary("Metabolite"), text)

    def test_rows_repeated_per_class_add_no_triple(self):
        once = triples(metabolites=[metabolite_row(npc_class="a")])
        twice = triples(metabolites=[metabolite_row(npc_class="a"), metabolite_row(npc_class="b")])
        self.assertEqual(once, twice)

    def test_metabolite_with_two_recorded_smiles_keeps_the_first_in_sort_order(self):
        text = "\n".join(
            triples(
                smiles=[
                    {"inchikey": SCOPOLAMINE, "smiles": "C1(/NC=C/C(=O)C(/O)=1)"},
                    {"inchikey": SCOPOLAMINE, "smiles": "C1(N=C/C(/O)=C(C=1)/O)"},
                ]
            )
        )
        self.assertIn('"C1(/NC=C/C(=O)C(/O)=1)"', text)
        self.assertNotIn('"C1(N=C/C(/O)=C(C=1)/O)"', text)

    def test_stereoisomers_are_two_metabolites_on_one_structure(self):
        text = "\n".join(
            triples(
                metabolites=[
                    metabolite_row("(3R)-linalool", "CDOSHBSSFJOMGT-JTQLQIEISA-N", 1),
                    metabolite_row("(3S)-linalool", "CDOSHBSSFJOMGT-SNVBAGLBSA-N", 1),
                ]
            )
        )
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Metabolite')}"), 2)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Structure')}"), 1)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Observation')}"), 1)

    def test_malformed_inchikey_is_refused(self):
        with self.assertRaises(ValueError):
            triples(metabolites=[metabolite_row(inchikey="NOT> <A-KEY")])


class PlainDescriptionTest(unittest.TestCase):
    def test_plantcyc_markup_becomes_plain_text(self):
        self.assertEqual(
            plain_description(
                "CO<sub>2</sub> and |FRAME: CPD-7994 N-methyl-&Delta;<sup>1</sup>-pyrrolinium| "
                "in |FRAME: TAX-4097 <i>Nicotiana  tabacum</i>| |CITS: [15734728]| |CITS: [Leete67]|."
            ),
            "CO2 and N-methyl-Δ1-pyrrolinium in Nicotiana tabacum (PMID 15734728).",
        )

    def test_frame_without_a_name_keeps_its_identifier(self):
        self.assertEqual(plain_description("made from |FRAME: NICOTINE|"), "made from NICOTINE")


@unittest.skipUnless(importlib.util.find_spec("rete_graph"), "needs the rete-graph package")
class ExampleQueriesTest(unittest.TestCase):
    def test_every_example_of_the_dashboard_finds_rows_in_the_published_graph(self):
        import rete_graph

        graph = rete_graph.open(str(DASHBOARD_DIRECTORY / "survey.rete"))
        examples = json.loads((DASHBOARD_DIRECTORY / "query-examples.json").read_text(encoding="utf-8"))
        self.assertGreater(len(examples), 0)
        for example in examples:
            with self.subTest(example["title"]):
                self.assertGreater(len(graph.query(EXAMPLE_PREFIXES + example["query"])), 0)


@unittest.skipUnless(importlib.util.find_spec("rete_graph"), "needs the rete-graph package")
class RoundTripTest(unittest.TestCase):
    def test_sparql_over_the_built_file_agrees_with_the_coverage_table(self):
        import rete_graph

        coverage_rows = read_table(SURVEY_DIRECTORY / "coverage.tsv")
        graph = rete_graph.open(
            rete_graph.build(
                "\n".join(
                    survey_triples(
                        coverage=coverage_rows,
                        metabolites=read_table(SURVEY_DIRECTORY / "metabolites.tsv.gz"),
                        smiles=[],
                        features=read_table(SURVEY_DIRECTORY / "features.tsv"),
                        descriptions=[],
                        wikidata=[],
                        references=read_table(SURVEY_DIRECTORY / "reference_matches.tsv"),
                        structure_taxa=read_table(SURVEY_DIRECTORY / "enpkg_structure_taxa.tsv"),
                        occurrences=read_table(SURVEY_DIRECTORY / "wikidata_occurrences.tsv.gz"),
                        stereoisomers=read_table(SURVEY_DIRECTORY / "wikidata_stereoisomers.tsv"),
                    )
                )
                + "\n",
                "nt",
            )
        )
        match = f"""
              ?match a <{VOCABULARY}Match> ; <{VOCABULARY}taxon> ?taxon ;
                     <{VOCABULARY}plantmetwikiTaxon> ?plantmetwikiTaxon ; <{VOCABULARY}level> ?level .
              ?taxon <http://www.w3.org/2000/01/rdf-schema#label> ?name ."""
        structures = f"""
              ?match <{VOCABULARY}pathway> ?pathway .
              ?pathway <{VOCABULARY}metabolite> ?metabolite .
              ?metabolite <{VOCABULARY}structure> ?structure ."""
        counted = graph.query(
            f"""
            SELECT ?name ?plantmetwikiTaxon ?level (COUNT(DISTINCT ?pathway) AS ?pathways)
                   (COUNT(DISTINCT ?structure) AS ?structures)
            WHERE {{ {match} OPTIONAL {{ {structures} }} }}
            GROUP BY ?name ?plantmetwikiTaxon ?level
            """
        )
        annotated = {
            (row["name"].value, row["plantmetwikiTaxon"].value, row["level"].value): int(row["annotated"].value)
            for row in graph.query(
                f"""
                SELECT ?name ?plantmetwikiTaxon ?level (COUNT(DISTINCT ?structure) AS ?annotated)
                WHERE {{
                  {match} {structures}
                  ?observation a <{VOCABULARY}Observation> ; <{VOCABULARY}taxon> ?taxon ; <{VOCABULARY}structure> ?structure .
                }} GROUP BY ?name ?plantmetwikiTaxon ?level
                """
            )
        }
        from_graph = {}
        for row in counted:
            key = (row["name"].value, row["plantmetwikiTaxon"].value, row["level"].value)
            from_graph[key] = (int(row["pathways"].value), int(row["structures"].value), annotated.get(key, 0))
        from_table = {
            (row["enpkg_taxon"], row["plantmetwiki_taxon"], row["match_level"]): (
                int(row["pathways"]),
                int(row["pathway_structures"]),
                int(row["annotated_structures"]),
            )
            for row in coverage_rows
        }
        self.assertEqual(from_graph, from_table)

        observations = graph.query(
            f"""
            SELECT ?observation ?declared (COUNT(DISTINCT ?feature) AS ?listed)
            WHERE {{
              ?observation a <{VOCABULARY}Observation> ; <{VOCABULARY}features> ?declared .
              OPTIONAL {{ ?annotation <{VOCABULARY}observation> ?observation ; <{VOCABULARY}feature> ?feature }}
            }} GROUP BY ?observation ?declared
            """
        )
        self.assertGreater(len(observations), 0)
        self.assertEqual(
            [row["observation"].value for row in observations if row["declared"].value != row["listed"].value],
            [],
        )

        observed_in = graph.query(
            f"""
            SELECT ?structure ?annotatedInTaxa (COUNT(DISTINCT ?item) AS ?matchedTaxa)
            WHERE {{
              ?observation a <{VOCABULARY}Observation> ; <{VOCABULARY}structure> ?structure ; <{VOCABULARY}taxon> ?taxon .
              ?taxon <{VOCABULARY}wikidata> ?item .
              ?structure <{VOCABULARY}annotatedInTaxa> ?annotatedInTaxa .
            }} GROUP BY ?structure ?annotatedInTaxa
            """
        )
        self.assertGreater(len(observed_in), 0)
        self.assertEqual(
            [row["structure"].value for row in observed_in if int(row["matchedTaxa"].value) > int(row["annotatedInTaxa"].value)],
            [],
        )


if __name__ == "__main__":
    unittest.main()
