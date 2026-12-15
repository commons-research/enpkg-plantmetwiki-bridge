"""Offline tests of the taxon reconciliation and of the query rendering."""

import unittest

from enpkg_plantmetwiki_bridge.reconcile import (
    TaxonMatch,
    iri_list,
    reconcile_taxa,
    render_query,
    taxon_pair_rows,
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
