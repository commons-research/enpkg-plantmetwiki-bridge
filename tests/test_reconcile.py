"""Offline tests of the taxon reconciliation and of the query rendering."""

import unittest

from enpkg_plantmetwiki_bridge.reconcile import (
    TaxonMatch,
    candidate_inchikeys,
    iri_list,
    reconcile_taxa,
    render_query,
    taxon_pair_rows,
    unmatched_first_blocks,
    wikidata_chemicals,
)

WIKIDATA = "http://www.wikidata.org/entity/"
NCBI = "http://purl.obolibrary.org/obo/NCBITaxon_"

DESMODIUM_ENPKG = {
    "taxon": "Desmodium heterophyllum",
    "wikidata": WIKIDATA + "Q10770714",
    "materials": "2",
}
DESMODIUM_WIKIDATA = {
    "taxon": WIKIDATA + "Q10770714",
    "ncbi": "",
    "genus": WIKIDATA + "Q258623",
    "genusName": "Desmodium",
    "genusNcbi": "53866",
}
DESMODIUM_PLANTMETWIKI = {
    "taxon": NCBI + "225101",
    "name": "Desmodium uncinatum",
    "genus": NCBI + "53866",
}
TOBACCO_ENPKG = {
    "taxon": "Nicotiana tabacum",
    "wikidata": WIKIDATA + "Q181095",
    "materials": "1",
}
TOBACCO_WIKIDATA = {
    "taxon": WIKIDATA + "Q181095",
    "ncbi": "4097",
    "genus": WIKIDATA + "Q12527",
    "genusName": "Nicotiana",
    "genusNcbi": "4085",
}
TOBACCO_PLANTMETWIKI = [
    {"taxon": NCBI + "4097", "name": "Nicotiana tabacum", "genus": NCBI + "4085"},
    {"taxon": NCBI + "4096", "name": "Nicotiana sylvestris", "genus": NCBI + "4085"},
]


class ReconcileTaxaTest(unittest.TestCase):
    def test_species_absent_from_plantmetwiki_matches_through_its_genus(self):
        matches = reconcile_taxa(
            [DESMODIUM_ENPKG], [DESMODIUM_WIKIDATA], [DESMODIUM_PLANTMETWIKI]
        )
        self.assertEqual(
            matches,
            [
                TaxonMatch(
                    enpkg_taxon="Desmodium heterophyllum",
                    wikidata=WIKIDATA + "Q10770714",
                    enpkg_materials=2,
                    ncbi_taxon="",
                    genus_name="Desmodium",
                    ncbi_genus=NCBI + "53866",
                    match_level="genus",
                    plantmetwiki_taxon=NCBI + "225101",
                    plantmetwiki_name="Desmodium uncinatum",
                )
            ],
        )

    def test_same_species_matches_at_species_level_and_congeners_at_genus_level(self):
        matches = reconcile_taxa(
            [TOBACCO_ENPKG], [TOBACCO_WIKIDATA], TOBACCO_PLANTMETWIKI
        )
        self.assertEqual(
            [(match.match_level, match.plantmetwiki_name) for match in matches],
            [("species", "Nicotiana tabacum"), ("genus", "Nicotiana sylvestris")],
        )

    def test_genus_absent_from_plantmetwiki_gives_one_unmatched_row(self):
        matches = reconcile_taxa(
            [DESMODIUM_ENPKG], [DESMODIUM_WIKIDATA], TOBACCO_PLANTMETWIKI
        )
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0].match_level, "none")
        self.assertEqual(matches[0].plantmetwiki_taxon, "")
        self.assertEqual(matches[0].genus_name, "Desmodium")

    def test_taxon_unknown_to_wikidata_is_kept_as_unmatched(self):
        matches = reconcile_taxa([DESMODIUM_ENPKG], [], [DESMODIUM_PLANTMETWIKI])
        self.assertEqual(
            [(match.enpkg_taxon, match.match_level) for match in matches],
            [("Desmodium heterophyllum", "none")],
        )

    def test_plantmetwiki_taxon_without_genus_never_matches_at_genus_level(self):
        higher_taxon = {"taxon": NCBI + "33090", "name": "Viridiplantae", "genus": ""}
        genus_without_ncbi = dict(DESMODIUM_WIKIDATA, genusNcbi="")
        matches = reconcile_taxa(
            [DESMODIUM_ENPKG], [genus_without_ncbi], [higher_taxon]
        )
        self.assertEqual([match.match_level for match in matches], ["none"])


class WikidataChemicalsTest(unittest.TestCase):
    LITTORINE_CATION = "FNRXUEYLFZLOEZ-FXUDXRNXSA-O"
    LITTORINE = "FNRXUEYLFZLOEZ-FXUDXRNXSA-N"
    SCOPOLAMINE = "STECJAGHUSJQJN-USLFZFAMSA-N"

    def test_candidates_add_the_neutral_form_of_charged_keys(self):
        self.assertEqual(
            candidate_inchikeys([self.LITTORINE_CATION, self.SCOPOLAMINE]),
            [self.LITTORINE, self.LITTORINE_CATION, self.SCOPOLAMINE],
        )

    def test_exact_item_wins_over_the_neutral_form(self):
        rows = [
            {"inchikey": self.LITTORINE_CATION, "item": WIKIDATA + "Q1"},
            {"inchikey": self.LITTORINE, "item": WIKIDATA + "Q2"},
        ]
        self.assertEqual(
            wikidata_chemicals([self.LITTORINE_CATION], rows),
            {self.LITTORINE_CATION: (WIKIDATA + "Q1", "exact")},
        )

    def test_charged_key_falls_back_to_the_item_of_its_neutral_form(self):
        rows = [{"inchikey": self.LITTORINE, "item": WIKIDATA + "Q2"}]
        self.assertEqual(
            wikidata_chemicals([self.LITTORINE_CATION], rows),
            {self.LITTORINE_CATION: (WIKIDATA + "Q2", "neutral form")},
        )

    def test_several_items_for_one_key_keep_the_oldest_item(self):
        rows = [
            {"inchikey": self.SCOPOLAMINE, "item": WIKIDATA + "Q1000"},
            {"inchikey": self.SCOPOLAMINE, "item": WIKIDATA + "Q99"},
        ]
        self.assertEqual(
            wikidata_chemicals([self.SCOPOLAMINE], rows),
            {self.SCOPOLAMINE: (WIKIDATA + "Q99", "exact")},
        )

    def test_key_unknown_to_wikidata_is_left_out(self):
        self.assertEqual(wikidata_chemicals([self.SCOPOLAMINE], []), {})


class UnmatchedFirstBlocksTest(unittest.TestCase):
    def test_a_skeleton_is_unmatched_as_soon_as_one_of_its_metabolites_has_no_item(self):
        keys = [
            "STECJAGHUSJQJN-USLFZFAMSA-N",
            "FNRXUEYLFZLOEZ-FXUDXRNXSA-O",
            "JCGXIYQLRYPHDG-ZBYJLJTQSA-N",
            "KWVISVAMQJWJSZ-INULWVDGSA-N",
            "KWVISVAMQJWJSZ-GPXMTLFMSA-O",
        ]
        wikidata_rows = [
            {"inchikey": "STECJAGHUSJQJN-USLFZFAMSA-N", "item": WIKIDATA + "Q337188"},
            {"inchikey": "FNRXUEYLFZLOEZ-FXUDXRNXSA-N", "item": WIKIDATA + "Q27106226"},
            {"inchikey": "KWVISVAMQJWJSZ-INULWVDGSA-N", "item": WIKIDATA + "Q27105243"},
        ]
        self.assertEqual(unmatched_first_blocks(keys, wikidata_rows), ["JCGXIYQLRYPHDG", "KWVISVAMQJWJSZ"])


class RenderingTest(unittest.TestCase):
    def test_taxon_pair_rows_skip_unmatched_taxa(self):
        matches = reconcile_taxa(
            [DESMODIUM_ENPKG, TOBACCO_ENPKG],
            [DESMODIUM_WIKIDATA],
            [DESMODIUM_PLANTMETWIKI],
        )
        self.assertEqual(
            taxon_pair_rows(matches),
            f'(<{WIKIDATA}Q10770714> <{NCBI}225101> "genus")',
        )

    def test_taxon_pair_rows_refuse_an_empty_selection(self):
        with self.assertRaises(ValueError):
            taxon_pair_rows([])

    def test_iri_list_refuses_text_that_would_escape_the_iri(self):
        with self.assertRaises(ValueError):
            iri_list([WIKIDATA + "Q1> } DROP ALL ; {"])

    def test_iri_list_joins_bracketed_iris(self):
        self.assertEqual(
            iri_list([WIKIDATA + "Q1", WIKIDATA + "Q2"]),
            f"<{WIKIDATA}Q1> <{WIKIDATA}Q2>",
        )

    def test_render_query_fills_the_placeholder(self):
        self.assertEqual(
            render_query("VALUES ?taxon { {{taxa}} }", taxa="<http://example.org/a>"),
            "VALUES ?taxon { <http://example.org/a> }",
        )

    def test_render_query_refuses_a_placeholder_the_template_lacks(self):
        with self.assertRaises(ValueError):
            render_query("SELECT * WHERE { ?s ?p ?o }", taxa="<http://example.org/a>")

    def test_render_query_refuses_an_unfilled_placeholder(self):
        with self.assertRaises(ValueError):
            render_query("VALUES ?taxon { {{taxa}} } {{other}}", taxa="x")


if __name__ == "__main__":
    unittest.main()
