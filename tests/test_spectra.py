"""Offline tests of the comparison between ENPKG spectra and reference spectra."""

import unittest

from enpkg_plantmetwiki_bridge.spectra import (
    Reference,
    best_reference,
    cosine_similarity,
    dashboard_spectra,
    fragmentation_spectrum,
    massbank_reference,
    parse_peaks,
    reference_matches,
)

FEATURE = "https://enpkg.commons-lab.org/kg/lcms_feature_mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4"
ISOTOPE_PATTERN = "((304.1539, 1.0), (305.1571, 0.18))"
FRAGMENTS = "((138.0913, 1.0), (156.1019, 0.5), (304.1539, 0.8))"


def reference(accession: str, peaks, precursor_mz: float = 304.154) -> Reference:
    return Reference(accession, f"Scopolamine; {accession}", "CC BY", precursor_mz, tuple(peaks))


class PeaksTest(unittest.TestCase):
    def test_enpkg_spectrum_text_is_read_as_peaks(self):
        self.assertEqual(
            parse_peaks("((50.1644, 0.0024), (304.1539001464844, 1.0), (305.15, 2e-05))"),
            [(50.1644, 0.0024), (304.1539001464844, 1.0), (305.15, 2e-05)],
        )

    def test_fragmentation_spectrum_is_the_one_reaching_the_lowest_mass(self):
        self.assertEqual(
            fragmentation_spectrum([ISOTOPE_PATTERN, FRAGMENTS]),
            [(138.0913, 1.0), (156.1019, 0.5), (304.1539, 0.8)],
        )

    def test_feature_without_spectrum_has_no_peaks(self):
        self.assertEqual(fragmentation_spectrum([]), [])


class CosineTest(unittest.TestCase):
    def test_same_fragments_give_one_whatever_the_precursor_peak(self):
        score, matched = cosine_similarity(
            [(138.0913, 1.0), (156.1019, 0.5), (304.1539, 0.8)],
            [(138.0913, 200.0), (156.1019, 100.0)],
            304.154,
        )
        self.assertAlmostEqual(score, 1.0)
        self.assertEqual(matched, 2)

    def test_no_shared_fragment_gives_zero(self):
        self.assertEqual(
            cosine_similarity([(138.09, 1.0)], [(121.06, 1.0)], 304.154), (0.0, 0)
        )

    def test_fragments_match_within_the_tolerance_and_only_once(self):
        score, matched = cosine_similarity(
            [(138.09, 1.0), (138.15, 1.0)], [(138.10, 1.0)], 304.154
        )
        self.assertEqual(matched, 1)
        self.assertAlmostEqual(score, 2**-0.5)

    def test_fragment_outside_the_tolerance_does_not_match(self):
        self.assertEqual(
            cosine_similarity([(138.09, 1.0)], [(138.30, 1.0)], 304.154), (0.0, 0)
        )


class BestReferenceTest(unittest.TestCase):
    QUERY = [(138.0913, 1.0), (156.1019, 0.5)]

    def test_the_most_similar_reference_of_the_same_ion_wins(self):
        best = best_reference(
            self.QUERY,
            304.1539,
            [
                reference("MSBNK-A", [(138.0913, 1.0), (110.0, 1.0)]),
                reference("MSBNK-B", [(138.0913, 1.0), (156.1019, 0.5)]),
                reference("MSBNK-SODIUM", [(138.0913, 1.0), (156.1019, 0.5)], precursor_mz=326.136),
            ],
        )
        self.assertEqual(best[0].accession, "MSBNK-B")
        self.assertAlmostEqual(best[1], 1.0)
        self.assertEqual(best[2], 2)

    def test_no_reference_of_the_same_ion_gives_nothing(self):
        self.assertIsNone(
            best_reference(self.QUERY, 304.1539, [reference("MSBNK-SODIUM", self.QUERY, precursor_mz=326.136)])
        )

    def test_equal_scores_fall_back_to_the_accession_order(self):
        best = best_reference(
            self.QUERY, 304.1539, [reference("MSBNK-Z", self.QUERY), reference("MSBNK-A", self.QUERY)]
        )
        self.assertEqual(best[0].accession, "MSBNK-A")


class MassBankRecordTest(unittest.TestCase):
    RECORD = {
        "accession": "MSBNK-ACES_SU-AS000770",
        "title": "Scopolamine; LC-ESI-QFT; MS2; Ramp 20%-70% (nominal); 30000; [M+H]+",
        "license": "CC BY",
        "mass_spectrometry": {
            "focused_ion": [
                {"subtag": "BASE_PEAK", "value": "304.15387"},
                {"subtag": "PRECURSOR_M/Z", "value": "304.154"},
                {"subtag": "PRECURSOR_TYPE", "value": "[M+H]+"},
            ]
        },
        "peak": {"peak": {"values": [{"mz": 138.0913, "intensity": 240274, "rel": 999}, {"mz": 156.1019, "intensity": 1200, "rel": 5}]}},
    }

    def test_record_gives_its_precursor_and_peaks(self):
        self.assertEqual(
            massbank_reference(self.RECORD),
            Reference(
                "MSBNK-ACES_SU-AS000770",
                "Scopolamine; LC-ESI-QFT; MS2; Ramp 20%-70% (nominal); 30000; [M+H]+",
                "CC BY",
                304.154,
                ((138.0913, 240274.0), (156.1019, 1200.0)),
            ),
        )

    def test_record_without_a_numeric_precursor_is_left_out(self):
        record = dict(self.RECORD, mass_spectrometry={"focused_ion": [{"subtag": "PRECURSOR_M/Z", "value": "304.154/326.136"}]})
        self.assertIsNone(massbank_reference(record))
        self.assertIsNone(massbank_reference(dict(self.RECORD, mass_spectrometry={})))


class ReferenceMatchesTest(unittest.TestCase):
    def test_each_annotated_feature_gets_its_best_reference_once(self):
        feature_row = {"feature": FEATURE, "firstBlock": "STECJAGHUSJQJN", "ionization": "pos", "precursorMz": "304.1539"}
        rows = reference_matches(
            [feature_row, dict(feature_row)],
            [{"feature": FEATURE, "spectrum": ISOTOPE_PATTERN}, {"feature": FEATURE, "spectrum": FRAGMENTS}],
            {("STECJAGHUSJQJN", "pos"): [reference("MSBNK-B", [(138.0913, 1.0), (156.1019, 0.5)])]},
        )
        self.assertEqual(
            rows,
            [(FEATURE, "STECJAGHUSJQJN", "MSBNK-B", "Scopolamine; MSBNK-B", "CC BY", "1.0000", 2)],
        )

    def test_feature_without_reference_gets_no_row(self):
        feature_row = {"feature": FEATURE, "firstBlock": "STECJAGHUSJQJN", "ionization": "neg", "precursorMz": "302.14"}
        self.assertEqual(
            reference_matches([feature_row], [{"feature": FEATURE, "spectrum": FRAGMENTS}], {}), []
        )


class DashboardSpectraTest(unittest.TestCase):
    def test_each_feature_gets_its_fragmentation_spectrum_as_percent_of_the_base_peak(self):
        usi = "mzspec:MSV000087728:VGF151_E05_features_ms2_pos.mgf:scan:4"
        other = FEATURE.replace("scan:4", "scan:9")
        self.assertEqual(
            dashboard_spectra(
                [{"feature": FEATURE, "usi": usi}, {"feature": FEATURE, "usi": usi}],
                [
                    {"feature": FEATURE, "spectrum": ISOTOPE_PATTERN},
                    {"feature": FEATURE, "spectrum": "((138.09131, 0.5), (156.1019, 0.25), (304.1539, 0.0004))"},
                    {"feature": other, "spectrum": FRAGMENTS},
                ],
            ),
            {usi: [(138.0913, 100.0), (156.1019, 50.0), (304.1539, 0.08)]},
        )


if __name__ == "__main__":
    unittest.main()
