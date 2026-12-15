"""Offline tests of the survey summaries."""

import unittest

from enpkg_plantmetwiki_bridge.reconcile import TaxonMatch
from enpkg_plantmetwiki_bridge.summary import (
    AnnotatedMetabolite,
    EvidenceCount,
    TaxonCoverage,
    annotated_metabolites,
    evidence_counts,
    taxon_coverage,
)

WIKIDATA = "http://www.wikidata.org/entity/"
NCBI = "http://purl.obolibrary.org/obo/NCBITaxon_"
DATURA = NCBI + "4076"
SPINDLE = NCBI + "4307"


def metabolite_row(
    label: str,
    inchikey: str,
    pathway: str,
    features: int,
    taxon: str = "Datura stramonium",
    plantmetwiki_taxon: str = DATURA,
    npc_class: str = "",
    level: str = "species",
) -> dict[str, str]:
    return {
        "enpkgTaxon": taxon,
        "matchLevel": level,
        "plantmetwikiTaxon": plantmetwiki_taxon,
        "pathway": "http://rdf-plantmetwiki.bioinformatics.nl/pathways/" + pathway.replace(" ", "_"),
        "pathwayTitle": pathway,
        "metaboliteLabel": label,
        "inchikey": inchikey,
        "npcClass": npc_class,
        "featuresSameStructure": str(features),
        "featuresSameClass": "0",
        "structuresSameClass": "0",
    }


def species_match(taxon: str, wikidata: str, plantmetwiki_taxon: str, level: str = "species") -> TaxonMatch:
    return TaxonMatch(
        enpkg_taxon=taxon,
        wikidata=WIKIDATA + wikidata,
        enpkg_materials=1,
        ncbi_taxon=plantmetwiki_taxon,
        genus_name="",
        ncbi_genus="",
        match_level=level,
        plantmetwiki_taxon=plantmetwiki_taxon,
        plantmetwiki_name=taxon,
    )


SCOPOLAMINE = "STECJAGHUSJQJN-USLFZFAMSA-N"
ATROPINE = "RKUNBYITZUJHSG-FXUDXRNXSA-N"
WATER = "XLYOFNOQVPJJNP-UHFFFAOYSA-N"


class AnnotatedMetabolitesTest(unittest.TestCase):
    def test_metabolite_met_in_several_pathways_and_classes_is_listed_once(self):
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6, npc_class="a"),
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6, npc_class="b"),
            metabolite_row("scopolamine", SCOPOLAMINE, "scopolamine superpathway", 6, npc_class="a"),
        ]
        self.assertEqual(
            annotated_metabolites(rows),
            [
                AnnotatedMetabolite(
                    enpkg_taxon="Datura stramonium",
                    match_level="species",
                    inchikey_first_block="STECJAGHUSJQJN",
                    metabolites="scopolamine",
                    features=6,
                    pathways="scopolamine superpathway | tropane alkaloids biosynthesis",
                )
            ],
        )

    def test_stereoisomers_share_one_row_that_names_them_all(self):
        rows = [
            metabolite_row("(3S)-linalool", "CDOSHBSSFJOMGT-SNVBAGLBSA-N", "linalool biosynthesis", 1),
            metabolite_row("(3R)-linalool", "CDOSHBSSFJOMGT-JTQLQIEISA-N", "linalool biosynthesis", 1),
        ]
        annotated = annotated_metabolites(rows)
        self.assertEqual(
            [(row.inchikey_first_block, row.metabolites, row.features) for row in annotated],
            [("CDOSHBSSFJOMGT", "(3R)-linalool | (3S)-linalool", 1)],
        )

    def test_metabolite_without_annotated_feature_is_left_out(self):
        rows = [
            metabolite_row("H₂O", WATER, "tropane alkaloids biosynthesis", 0),
            metabolite_row("(S)-atropine", ATROPINE, "tropane alkaloids biosynthesis", 4),
        ]
        self.assertEqual(
            [row.metabolites for row in annotated_metabolites(rows)], ["(S)-atropine"]
        )

    def test_structure_is_genus_level_only_when_no_pathway_of_the_species_holds_it(self):
        congener = NCBI + "4075"
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6),
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6, plantmetwiki_taxon=congener, level="genus"),
            metabolite_row("(S)-atropine", ATROPINE, "tropane alkaloids biosynthesis", 4, plantmetwiki_taxon=congener, level="genus"),
        ]
        self.assertEqual(
            [(row.metabolites, row.match_level) for row in annotated_metabolites(rows)],
            [("(S)-atropine", "genus"), ("scopolamine", "species")],
        )


class TaxonCoverageTest(unittest.TestCase):
    def test_counts_pathways_structures_and_annotated_structures(self):
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6),
            metabolite_row("scopolamine", SCOPOLAMINE, "scopolamine superpathway", 6),
            metabolite_row("H₂O", WATER, "tropane alkaloids biosynthesis", 0),
        ]
        feature_rows = [
            {"wikidata": WIKIDATA + "Q30959", "taxon": "Datura stramonium", "annotatedFeatures": "3045"}
        ]
        self.assertEqual(
            taxon_coverage(
                [species_match("Datura stramonium", "Q30959", DATURA)], rows, feature_rows
            ),
            [
                TaxonCoverage(
                    enpkg_taxon="Datura stramonium",
                    wikidata=WIKIDATA + "Q30959",
                    plantmetwiki_taxon=DATURA,
                    plantmetwiki_name="Datura stramonium",
                    match_level="species",
                    pathways=2,
                    pathway_structures=2,
                    annotated_structures=1,
                    enpkg_annotated_features=3045,
                )
            ],
        )

    def test_genus_level_match_is_counted_apart_from_the_species_match(self):
        congener = NCBI + "4075"
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, "tropane alkaloids biosynthesis", 6),
            metabolite_row("(S)-atropine", ATROPINE, "tropane alkaloids biosynthesis", 4, plantmetwiki_taxon=congener, level="genus"),
            metabolite_row("H₂O", WATER, "tropane alkaloids biosynthesis", 0, plantmetwiki_taxon=congener, level="genus"),
        ]
        coverage = taxon_coverage(
            [
                species_match("Datura stramonium", "Q30959", DATURA),
                species_match("Datura stramonium", "Q30959", congener, level="genus"),
            ],
            rows,
            [],
        )
        self.assertEqual(
            [(row.match_level, row.pathway_structures, row.annotated_structures) for row in coverage],
            [("species", 1, 1), ("genus", 2, 1)],
        )

    def test_taxon_without_any_row_is_kept_with_zero_counts(self):
        coverage = taxon_coverage([species_match("Zea mays", "Q11575", NCBI + "4577")], [], [])
        self.assertEqual(
            [
                (row.enpkg_taxon, row.pathways, row.pathway_structures, row.annotated_structures, row.enpkg_annotated_features)
                for row in coverage
            ],
            [("Zea mays", 0, 0, 0, 0)],
        )

    def test_two_enpkg_names_on_one_wikidata_item_keep_their_own_counts(self):
        matches = [
            species_match("Euonymus alatus", "Q160578", SPINDLE),
            species_match("Euonymus indicus", "Q160578", SPINDLE),
        ]
        rows = [
            metabolite_row("(S)-atropine", ATROPINE, "pathway", 0, taxon="Euonymus alatus", plantmetwiki_taxon=SPINDLE),
            metabolite_row("(S)-atropine", ATROPINE, "pathway", 2, taxon="Euonymus indicus", plantmetwiki_taxon=SPINDLE),
        ]
        feature_rows = [
            {"wikidata": WIKIDATA + "Q160578", "taxon": "Euonymus alatus", "annotatedFeatures": "40"},
            {"wikidata": WIKIDATA + "Q160578", "taxon": "Euonymus indicus", "annotatedFeatures": "700"},
        ]
        self.assertEqual(
            [
                (row.enpkg_taxon, row.annotated_structures, row.enpkg_annotated_features)
                for row in taxon_coverage(matches, rows, feature_rows)
            ],
            [("Euonymus alatus", 0, 40), ("Euonymus indicus", 1, 700)],
        )


class EvidenceCountsTest(unittest.TestCase):
    def test_pairs_are_counted_per_combination_of_pathway_level_report_and_annotation(self):
        congener = NCBI + "4075"
        pathway = "tropane alkaloids biosynthesis"
        matches = [
            species_match("Datura stramonium", "Q30959", DATURA),
            species_match("Datura metel", "Q161755", congener, level="genus"),
        ]
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, pathway, 6),
            metabolite_row("(S)-atropine", ATROPINE, pathway, 0),
            metabolite_row("H₂O", WATER, pathway, 0),
            metabolite_row("scopolamine", SCOPOLAMINE, pathway, 1, taxon="Datura metel", plantmetwiki_taxon=congener, level="genus"),
        ]
        occurrences = [
            {"taxon": WIKIDATA + "Q30959", "compound": WIKIDATA + "Q337188", "inchikey": "STECJAGHUSJQJN-UHFFFAOYSA-N"},
            {"taxon": WIKIDATA + "Q30959", "compound": WIKIDATA + "Q26841227", "inchikey": ATROPINE},
            {"taxon": WIKIDATA + "Q30959", "compound": WIKIDATA + "Q2", "inchikey": "ZZZZZZZZZZZZZZ-UHFFFAOYSA-N"},
        ]
        self.assertEqual(
            evidence_counts(matches, rows, occurrences),
            [
                EvidenceCount("species", True, True, 1),
                EvidenceCount("species", True, False, 1),
                EvidenceCount("species", False, True, 0),
                EvidenceCount("species", False, False, 1),
                EvidenceCount("genus", True, True, 0),
                EvidenceCount("genus", True, False, 0),
                EvidenceCount("genus", False, True, 1),
                EvidenceCount("genus", False, False, 0),
            ],
        )

    def test_structure_held_at_both_levels_counts_once_at_species_level(self):
        congener = NCBI + "4075"
        pathway = "tropane alkaloids biosynthesis"
        matches = [
            species_match("Datura stramonium", "Q30959", DATURA),
            species_match("Datura stramonium", "Q30959", congener, level="genus"),
        ]
        rows = [
            metabolite_row("scopolamine", SCOPOLAMINE, pathway, 6, plantmetwiki_taxon=congener, level="genus"),
            metabolite_row("scopolamine", SCOPOLAMINE, pathway, 6),
        ]
        counted = {(row.match_level, row.reported, row.annotated): row.pairs for row in evidence_counts(matches, rows, [])}
        self.assertEqual(counted["species", False, True], 1)
        self.assertEqual(sum(counted.values()), 1)


if __name__ == "__main__":
    unittest.main()
