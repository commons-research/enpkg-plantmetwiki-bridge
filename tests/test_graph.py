"""Offline tests of the RDF graph built from the survey tables."""

import csv
import importlib.util
import unittest
from pathlib import Path

from enpkg_plantmetwiki_bridge.graph import BASE, VOCABULARY, survey_triples
from enpkg_plantmetwiki_bridge.summary import taxon_coverage
from enpkg_plantmetwiki_bridge.reconcile import TaxonMatch

RDF_TYPE = "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>"
RDFS_LABEL = "<http://www.w3.org/2000/01/rdf-schema#label>"
INTEGER = "^^<http://www.w3.org/2001/XMLSchema#integer>"
PATHWAY = "http://rdf-plantmetwiki.bioinformatics.nl/pathways/PC1_r17"
SCOPOLAMINE = "STECJAGHUSJQJN-USLFZFAMSA-N"
SURVEY_DIRECTORY = Path(__file__).parent.parent / "results" / "species_level"


def coverage_row(taxon: str = "Datura stramonium", wikidata: str = "Q30959") -> dict[str, str]:
    return {
        "enpkg_taxon": taxon,
        "wikidata": "http://www.wikidata.org/entity/" + wikidata,
        "plantmetwiki_taxon": "http://purl.obolibrary.org/obo/NCBITaxon_4076",
        "plantmetwiki_name": "Datura stramonium",
        "enpkg_annotated_features": "3045",
    }


def metabolite_row(
    label: str = "scopolamine",
    inchikey: str = SCOPOLAMINE,
    features: int = 6,
    taxon: str = "Datura stramonium",
    npc_class: str = "",
) -> dict[str, str]:
    return {
        "enpkgTaxon": taxon,
        "pathway": PATHWAY,
        "pathwayTitle": "tropane alkaloids biosynthesis",
        "metaboliteLabel": label,
        "inchikey": inchikey,
        "npcClass": npc_class,
        "featuresSameStructure": str(features),
    }


def smiles_row(smiles: str, inchikey: str = SCOPOLAMINE) -> dict[str, str]:
    return {"inchikey": inchikey, "smiles": smiles}


def vocabulary(term: str) -> str:
    return f"<{VOCABULARY}{term}>"


class SurveyTriplesTest(unittest.TestCase):
    def test_one_annotated_metabolite_gives_the_whole_chain(self):
        taxon = f"<{BASE}taxon/datura-stramonium>"
        metabolite = f"<https://identifiers.org/inchikey/{SCOPOLAMINE}>"
        structure = f"<{BASE}structure/STECJAGHUSJQJN>"
        observation = f"<{BASE}observation/datura-stramonium/STECJAGHUSJQJN>"
        self.assertEqual(
            survey_triples(
                [coverage_row()],
                [metabolite_row()],
                [smiles_row("CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1")],
            ),
            sorted(
                [
                    f"{taxon} {RDF_TYPE} {vocabulary('Taxon')} .",
                    f'{taxon} {RDFS_LABEL} "Datura stramonium" .',
                    f"{taxon} {vocabulary('wikidata')} <http://www.wikidata.org/entity/Q30959> .",
                    f"{taxon} {vocabulary('plantmetwikiTaxon')} <http://purl.obolibrary.org/obo/NCBITaxon_4076> .",
                    f'{taxon} {vocabulary("plantmetwikiName")} "Datura stramonium" .',
                    f'{taxon} {vocabulary("annotatedFeatures")} "3045"{INTEGER} .',
                    f"{taxon} {vocabulary('pathway')} <{PATHWAY}> .",
                    f"<{PATHWAY}> {RDF_TYPE} {vocabulary('Pathway')} .",
                    f'<{PATHWAY}> {RDFS_LABEL} "tropane alkaloids biosynthesis" .',
                    f"<{PATHWAY}> {vocabulary('metabolite')} {metabolite} .",
                    f"{metabolite} {RDF_TYPE} {vocabulary('Metabolite')} .",
                    f'{metabolite} {RDFS_LABEL} "scopolamine" .',
                    f'{metabolite} {vocabulary("inchikey")} "{SCOPOLAMINE}" .',
                    f'{metabolite} {vocabulary("smiles")} "CN1C2CC(CC1C1OC21)OC(=O)C(CO)c1ccccc1" .',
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

    def test_backslashes_and_quotes_are_escaped_in_literals(self):
        triples = survey_triples(
            [coverage_row()],
            [metabolite_row(label='the "odd" one')],
            [smiles_row(r"C(/O)=C\C")],
        )
        self.assertIn(r'"the \"odd\" one"', "\n".join(triples))
        self.assertIn(r'"C(/O)=C\\C"', "\n".join(triples))

    def test_metabolite_without_feature_or_smiles_has_no_observation_and_no_smiles(self):
        triples = "\n".join(
            survey_triples([coverage_row()], [metabolite_row(features=0)], [])
        )
        self.assertNotIn("Observation", triples)
        self.assertNotIn(vocabulary("smiles"), triples)
        self.assertIn(vocabulary("Metabolite"), triples)

    def test_rows_repeated_per_class_add_no_triple(self):
        once = survey_triples([coverage_row()], [metabolite_row(npc_class="a")], [])
        twice = survey_triples(
            [coverage_row()],
            [metabolite_row(npc_class="a"), metabolite_row(npc_class="b")],
            [],
        )
        self.assertEqual(once, twice)

    def test_metabolite_with_two_recorded_smiles_keeps_the_first_in_sort_order(self):
        triples = "\n".join(
            survey_triples(
                [coverage_row()],
                [metabolite_row()],
                [smiles_row("C1(/NC=C/C(=O)C(/O)=1)"), smiles_row("C1(N=C/C(/O)=C(C=1)/O)")],
            )
        )
        self.assertIn('"C1(/NC=C/C(=O)C(/O)=1)"', triples)
        self.assertNotIn('"C1(N=C/C(/O)=C(C=1)/O)"', triples)

    def test_stereoisomers_are_two_metabolites_on_one_structure(self):
        triples = survey_triples(
            [coverage_row()],
            [
                metabolite_row("(3R)-linalool", "CDOSHBSSFJOMGT-JTQLQIEISA-N", 1),
                metabolite_row("(3S)-linalool", "CDOSHBSSFJOMGT-SNVBAGLBSA-N", 1),
            ],
            [],
        )
        text = "\n".join(triples)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Metabolite')}"), 2)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Structure')}"), 1)
        self.assertEqual(text.count(f"{RDF_TYPE} {vocabulary('Observation')}"), 1)

    def test_malformed_inchikey_is_refused(self):
        with self.assertRaises(ValueError):
            survey_triples([coverage_row()], [metabolite_row(inchikey="NOT> <A-KEY")], [])


@unittest.skipUnless(importlib.util.find_spec("rete_graph"), "needs the rete-graph package")
class RoundTripTest(unittest.TestCase):
    def test_sparql_over_the_built_file_agrees_with_the_coverage_summary(self):
        import rete_graph

        with (SURVEY_DIRECTORY / "coverage.tsv").open(newline="", encoding="utf-8") as handle:
            coverage_rows = list(csv.DictReader(handle, delimiter="\t"))
        with (SURVEY_DIRECTORY / "metabolites.tsv").open(newline="", encoding="utf-8") as handle:
            metabolite_rows = list(csv.DictReader(handle, delimiter="\t"))
        graph = rete_graph.open(
            rete_graph.build("\n".join(survey_triples(coverage_rows, metabolite_rows, [])) + "\n", "nt")
        )
        rows = graph.query(
            f"""
            SELECT ?name (COUNT(DISTINCT ?pathway) AS ?pathways)
                   (COUNT(DISTINCT ?structure) AS ?structures)
                   (COUNT(DISTINCT ?annotated) AS ?annotatedStructures)
            WHERE {{
              ?taxon a <{VOCABULARY}Taxon> ; <http://www.w3.org/2000/01/rdf-schema#label> ?name .
              OPTIONAL {{
                ?taxon <{VOCABULARY}pathway> ?pathway .
                ?pathway <{VOCABULARY}metabolite> ?metabolite .
                ?metabolite <{VOCABULARY}structure> ?structure .
                OPTIONAL {{
                  ?observation <{VOCABULARY}taxon> ?taxon ; <{VOCABULARY}structure> ?structure .
                  BIND(?structure AS ?annotated)
                }}
              }}
            }} GROUP BY ?name
            """
        )
        from_graph = {
            row["name"].value: (
                int(row["pathways"].value),
                int(row["structures"].value),
                int(row["annotatedStructures"].value),
            )
            for row in rows
        }
        matches = [
            TaxonMatch(
                enpkg_taxon=row["enpkg_taxon"],
                wikidata=row["wikidata"],
                enpkg_materials=0,
                ncbi_taxon="",
                genus_name="",
                ncbi_genus="",
                match_level="species",
                plantmetwiki_taxon=row["plantmetwiki_taxon"],
                plantmetwiki_name=row["plantmetwiki_name"],
            )
            for row in coverage_rows
        ]
        from_tables = {
            row.enpkg_taxon: (row.pathways, row.pathway_structures, row.annotated_structures)
            for row in taxon_coverage(matches, metabolite_rows, [])
        }
        self.assertEqual(from_graph, from_tables)


if __name__ == "__main__":
    unittest.main()
