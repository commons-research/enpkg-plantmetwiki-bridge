"""Reference case against the live endpoints. Runs only with `BRIDGE_LIVE=1`."""

import os
import unittest

from enpkg_plantmetwiki_bridge.__main__ import QUERY_DIRECTORY, RunRecord, run_select, wikidata_skeleton_items
from enpkg_plantmetwiki_bridge.reconcile import iri_list, reconcile_taxa, render_query

DESMODIUM_HETEROPHYLLUM = "http://www.wikidata.org/entity/Q10770714"
DESMODIUM_UNCINATUM = "http://purl.obolibrary.org/obo/NCBITaxon_225101"


def run_template(name: str, endpoint: str, **blocks: str) -> list[dict[str, str]]:
    template = (QUERY_DIRECTORY / f"{name}.rq").read_text(encoding="utf-8")
    return run_select(endpoint, render_query(template, **blocks))[1]


@unittest.skipUnless(os.environ.get("BRIDGE_LIVE") == "1", "needs the live endpoints")
class DesmodiumReferenceCase(unittest.TestCase):
    def test_enpkg_desmodium_reaches_plantmetwiki_through_its_genus(self):
        enpkg_rows = [
            row
            for row in run_template("enpkg_taxa", "enpkg")
            if row["wikidata"] == DESMODIUM_HETEROPHYLLUM
        ]
        wikidata_rows = run_template(
            "wikidata_taxon_identifiers",
            "wikidata",
            taxa=iri_list([DESMODIUM_HETEROPHYLLUM]),
        )
        plantmetwiki_rows = run_template("plantmetwiki_taxa", "plantmetwiki")

        matches = reconcile_taxa(enpkg_rows, wikidata_rows, plantmetwiki_rows)

        self.assertEqual(
            [(match.match_level, match.plantmetwiki_taxon) for match in matches],
            [("genus", DESMODIUM_UNCINATUM)],
        )

    def test_federated_query_returns_the_leucoanthocyanidin_reductase_pathways(self):
        rows = run_template(
            "pathways",
            "enpkg",
            taxon_pairs=f'(<{DESMODIUM_HETEROPHYLLUM}> <{DESMODIUM_UNCINATUM}> "genus")',
        )

        self.assertEqual({row["enpkgTaxon"] for row in rows}, {"Desmodium heterophyllum"})
        self.assertIn(
            ("2,3-trans-flavanols biosynthesis", "leucoanthocyanidin reductase"),
            {(row["pathwayTitle"], row["geneOrProteinLabel"]) for row in rows},
        )


@unittest.skipUnless(os.environ.get("BRIDGE_LIVE") == "1", "needs the live endpoints")
class SkeletonReferenceCase(unittest.TestCase):
    def test_wikidata_holds_30_hydroxy_11_oxo_beta_amyrin_under_another_stereo_key(self):
        items = wikidata_skeleton_items(RunRecord("test"), ["CJDRUOGAGYHKKD", "JCGXIYQLRYPHDG"])
        self.assertIn("http://www.wikidata.org/entity/Q27139724", items)
        self.assertIn("http://www.wikidata.org/entity/Q385858", items)
        rows = run_template("wikidata_stereoisomers", "wikidata", items=iri_list(items))
        self.assertIn(
            ("http://www.wikidata.org/entity/Q27139724", "JCGXIYQLRYPHDG-DQOTWGJISA-N"),
            {(row["item"], row["inchikey"]) for row in rows},
        )


if __name__ == "__main__":
    unittest.main()
