"""Command line of the bridge. Run `python -m enpkg_plantmetwiki_bridge --help`."""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import platform
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import astuple
from datetime import datetime, timezone
from pathlib import Path

from . import __version__
from .graph import survey_triples
from .reconcile import (
    MATCH_FIELDS,
    TaxonMatch,
    bracketed_iri,
    candidate_inchikeys,
    iri_list,
    reconcile_taxa,
    render_query,
    string_literal,
    taxon_pair_rows,
    unmatched_first_blocks,
)
from .spectra import (
    REFERENCE_FIELDS,
    Reference,
    dashboard_spectra,
    massbank_reference,
    reference_matches,
)
from .summary import (
    ANNOTATED_FIELDS,
    COVERAGE_FIELDS,
    EVIDENCE_FIELDS,
    annotated_metabolites,
    evidence_counts,
    taxon_coverage,
)

ENDPOINTS = {
    "enpkg": "https://enpkg.commons-lab.org/graphdb/repositories/ENPKG",
    "plantmetwiki": "https://plantmetwiki.bioinformatics.nl/sparql",
    "wikidata": "https://query.wikidata.org/sparql",
}
USER_AGENT = (
    f"enpkg-plantmetwiki-bridge/{__version__} "
    "(https://github.com/commons-research/enpkg-plantmetwiki-bridge)"
)
QUERY_DIRECTORY = Path(__file__).parent / "queries"
MAPPING_PATH = Path("mappings") / "taxon_mapping.tsv"
SURVEY_DIRECTORY = Path("results") / "survey"
GRAPH_PATH = Path("docs") / "survey.rete"
SPECTRA_PATH = Path("docs") / "spectra.json"
VOCABULARY_PATH = Path("docs") / "vocab.ttl"
REPOSITORY = "https://github.com/commons-research/enpkg-plantmetwiki-bridge"
ENPKG_NAMESPACE = "https://enpkg.commons-lab.org/kg/"
MASSBANK_RECORDS = "https://massbank.eu/MassBank-api/records"
MASSBANK_ION_MODES = {"pos": "POSITIVE", "neg": "NEGATIVE"}
MASSBANK_WORKERS = 4
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
WIKIDATA_ENTITY = "http://www.wikidata.org/entity/"
WIKIDATA_SEARCH_LIMIT = 500
WIKIDATA_SEARCH_BATCH_SIZE = 15
WIKIDATA_SEARCH_PAUSE_SECONDS = 2
REQUEST_SECONDS = 180
WIKIDATA_BATCH_SIZE = 150
WIKIDATA_CHEMICAL_BATCH_SIZE = 300
SURVEY_BATCH_SIZE = 50
STRUCTURE_BATCH_SIZE = 400
OCCURRENCE_BATCH_SIZE = 25


class EndpointError(Exception):
    """An endpoint refused a query or did not answer within the time bound."""


def run_select(endpoint: str, query: str) -> tuple[list[str], list[dict[str, str]]]:
    """Run a SPARQL `SELECT` on a named endpoint and return its columns and rows.

    Raises `EndpointError` as `fetch` does.
    """
    request = urllib.request.Request(
        ENDPOINTS[endpoint],
        data=urllib.parse.urlencode({"query": query}).encode(),
        headers={"Accept": "text/csv", "User-Agent": USER_AGENT},
    )
    reader = csv.DictReader(io.StringIO(fetch(request, endpoint).decode("utf-8")))
    return list(reader.fieldnames or []), list(reader)


def fetch(request: urllib.request.Request, source: str) -> bytes:
    """Return the body answered to a request, `source` naming the service in errors.

    The whole exchange is bounded by `REQUEST_SECONDS`. Raises `EndpointError`
    on an HTTP error, a network failure or an overrun.
    """
    deadline = time.monotonic() + REQUEST_SECONDS
    chunks: list[bytes] = []
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_SECONDS) as response:
            while chunk := response.read(1 << 16):
                chunks.append(chunk)
                if time.monotonic() > deadline:
                    raise EndpointError(
                        f"{source} did not finish within {REQUEST_SECONDS} s"
                    )
    except urllib.error.HTTPError as error:
        detail = error.read(600).decode("utf-8", "replace").strip()
        raise EndpointError(f"{source} answered HTTP {error.code}. {detail}") from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise EndpointError(f"{source} could not be reached. {error}") from error
    return b"".join(chunks)


def massbank_json(path: str) -> dict:
    """Return the JSON document MassBank answers for a path below `MASSBANK_RECORDS`."""
    request = urllib.request.Request(
        MASSBANK_RECORDS + path,
        headers={"Accept": "application/json", "User-Agent": USER_AGENT},
    )
    return json.loads(fetch(request, "massbank"))


def massbank_references(
    record: RunRecord, pairs: list[tuple[str, str]]
) -> dict[tuple[str, str], list[Reference]]:
    """Fetch the MassBank fragmentation spectra of each pair of first InChIKey block and ionization mode.

    A record is kept only when one of its InChIKeys starts with the block.
    """
    accessions: dict[tuple[str, str], list[str]] = {}
    for first_block, ionization in pairs:
        search = urllib.parse.urlencode(
            {
                "inchi_key": first_block,
                "ion_mode": MASSBANK_ION_MODES[ionization],
                "ms_type": "MS2",
            }
        )
        found = massbank_json(f"/search?{search}").get("data") or []
        accessions[first_block, ionization] = sorted(entry["accession"] for entry in found)
    wanted = sorted({accession for group in accessions.values() for accession in group})
    with ThreadPoolExecutor(MASSBANK_WORKERS) as pool:
        fetched = dict(
            zip(
                wanted,
                pool.map(
                    lambda accession: massbank_json("/" + urllib.parse.quote(accession)),
                    wanted,
                ),
            )
        )
    references: dict[tuple[str, str], list[Reference]] = {}
    for (first_block, ionization), group in accessions.items():
        references[first_block, ionization] = [
            reference
            for accession in group
            if first_block in massbank_first_blocks(fetched[accession])
            and (reference := massbank_reference(fetched[accession])) is not None
        ]
    record.services.append(
        {
            "service": MASSBANK_RECORDS,
            "searches": len(pairs),
            "records": len(wanted),
            "references": len(
                {reference.accession for group in references.values() for reference in group}
            ),
        }
    )
    return references


def wikidata_skeleton_items(record: RunRecord, first_blocks: list[str]) -> list[str]:
    """Return the IRIs of the Wikidata items whose text holds one of the first InChIKey blocks, sorted.

    The full-text search of Wikidata is asked, because its query service
    cannot look an InChIKey up by its beginning. Blocks are searched several
    at a time, joined by `OR`, with a pause between requests, since the search
    refuses a client that asks too often. A hit is a candidate only.
    `wikidata_stereoisomers.rq` then reads the InChIKey of each one.
    """
    items: set[str] = set()
    requests = 0
    for batch in batched(first_blocks, WIKIDATA_SEARCH_BATCH_SIZE):
        offset = 0
        while offset is not None:
            if requests:
                time.sleep(WIKIDATA_SEARCH_PAUSE_SECONDS)
            parameters = urllib.parse.urlencode(
                {
                    "action": "query",
                    "list": "search",
                    "srsearch": " OR ".join(batch),
                    "srlimit": WIKIDATA_SEARCH_LIMIT,
                    "sroffset": offset,
                    "format": "json",
                }
            )
            request = urllib.request.Request(
                f"{WIKIDATA_API}?{parameters}", headers={"User-Agent": USER_AGENT}
            )
            answer = json.loads(fetch(request, "wikidata search"))
            requests += 1
            items |= {
                WIKIDATA_ENTITY + hit["title"]
                for hit in answer["query"]["search"]
                if re.fullmatch(r"Q\d+", hit["title"])
            }
            offset = answer.get("continue", {}).get("sroffset")
    record.services.append(
        {
            "service": WIKIDATA_API,
            "first_blocks": len(first_blocks),
            "requests": requests,
            "items": len(items),
        }
    )
    return sorted(items)


def massbank_first_blocks(massbank_record: dict) -> set[str]:
    """Return the first InChIKey blocks a MassBank record states for its compound."""
    return {
        link["identifier"][:14]
        for link in massbank_record["compound"].get("link") or []
        if link["database"] == "INCHIKEY"
    }


def build_mapping(arguments: argparse.Namespace) -> None:
    """Write the taxon mapping between the two graphs to `MAPPING_PATH`."""
    record = RunRecord("map")
    enpkg_rows = record.run("enpkg_taxa", "enpkg")
    plantmetwiki_rows = record.run("plantmetwiki_taxa", "plantmetwiki")

    wikidata_taxa = sorted({row["wikidata"] for row in enpkg_rows})
    wikidata_rows = record.run_batches(
        "wikidata_taxon_identifiers",
        "wikidata",
        "taxa",
        [iri_list(batch) for batch in batched(wikidata_taxa, WIKIDATA_BATCH_SIZE)],
    )

    matches = reconcile_taxa(enpkg_rows, wikidata_rows, plantmetwiki_rows)
    write_table(MAPPING_PATH, MATCH_FIELDS, (astuple(match) for match in matches))
    record.write(MAPPING_PATH.parent)

    best_level: dict[str, str] = {}
    for match in matches:
        if best_level.get(match.wikidata) != "species":
            best_level[match.wikidata] = match.match_level
    counts = Counter(best_level.values())
    print(
        f"{len(best_level)} ENPKG taxa. Same species in PlantMetWiki: {counts['species']}. "
        f"Same genus only: {counts['genus']}. No counterpart: {counts['none']}."
    )
    print(f"Mapping written to {MAPPING_PATH}")


def query_taxon(arguments: argparse.Namespace) -> None:
    """Query both graphs for the ENPKG taxa whose name starts with a prefix."""
    prefix = arguments.taxon.lower()
    selected = [
        match
        for match in read_mapping()
        if match.enpkg_taxon.lower().startswith(prefix)
    ]
    if not selected:
        sys.exit(f"ENPKG holds no taxon whose name starts with {arguments.taxon!r}.")
    try:
        pairs = taxon_pair_rows(selected)
    except ValueError:
        names = ", ".join(sorted({match.enpkg_taxon for match in selected}))
        sys.exit(f"PlantMetWiki holds nothing from the genus of {names}.")

    plantmetwiki_taxa = iri_list(
        sorted({match.plantmetwiki_taxon for match in selected if match.plantmetwiki_taxon})
    )
    directory = Path("results") / re.sub(r"[^a-z0-9]+", "_", prefix).strip("_")
    record = RunRecord(f"query --taxon {arguments.taxon}", directory)
    for name, endpoint, blocks in (
        ("pathways", "enpkg", {"taxon_pairs": pairs}),
        ("metabolites", "enpkg", {"taxon_pairs": pairs}),
        ("gene_clusters", "plantmetwiki", {"plantmetwiki_taxa": plantmetwiki_taxa}),
    ):
        rows = record.run(name, endpoint, **blocks)
        print(f"{name}: {len(rows)} rows")
    record.write(directory)
    print(f"Results written to {directory}/")


def survey_matches(arguments: argparse.Namespace) -> None:
    """List the pathway metabolites ENPKG annotated, for every species- and genus-level match."""
    matched = [match for match in read_mapping() if match.match_level != "none"]
    if not matched:
        sys.exit(f"{MAPPING_PATH} holds no matched taxon.")

    directory = SURVEY_DIRECTORY
    record = RunRecord("survey", directory)
    metabolite_rows = record.run_batches(
        "metabolites",
        "enpkg",
        "taxon_pairs",
        [taxon_pair_rows(batch) for batch in batched(matched, SURVEY_BATCH_SIZE)],
        compress=True,
    )
    count_rows = record.run(
        "enpkg_annotated_features",
        "enpkg",
        taxa=iri_list(sorted({match.wikidata for match in matched})),
    )
    record.run("metabolite_smiles", "plantmetwiki")
    record.run_batches(
        "pathway_descriptions",
        "plantmetwiki",
        "pathways",
        [
            iri_list(batch)
            for batch in batched(sorted({row["pathway"] for row in metabolite_rows}), 200)
        ],
    )
    chemical_rows = record.run_batches(
        "wikidata_chemicals",
        "wikidata",
        "inchikeys",
        [
            " ".join(string_literal(key) for key in batch)
            for batch in batched(
                candidate_inchikeys(row["inchikey"] for row in metabolite_rows),
                WIKIDATA_CHEMICAL_BATCH_SIZE,
            )
        ],
    )
    skeleton_items = wikidata_skeleton_items(
        record,
        unmatched_first_blocks((row["inchikey"] for row in metabolite_rows), chemical_rows),
    )
    stereoisomer_rows = record.run_batches(
        "wikidata_stereoisomers",
        "wikidata",
        "items",
        [iri_list(batch) for batch in batched(skeleton_items, WIKIDATA_CHEMICAL_BATCH_SIZE)],
    )

    record.run_batches(
        "enpkg_structure_taxa",
        "enpkg",
        "structures",
        [
            iri_list(ENPKG_NAMESPACE + first_block for first_block in batch)
            for batch in batched(
                sorted({row["inchikey"][:14] for row in metabolite_rows}), STRUCTURE_BATCH_SIZE
            )
        ],
    )
    occurrence_rows = record.run_batches(
        "wikidata_occurrences",
        "wikidata",
        "taxa",
        [
            iri_list(batch)
            for batch in batched(sorted({match.wikidata for match in matched}), OCCURRENCE_BATCH_SIZE)
        ],
        compress=True,
    )

    annotated = annotated_metabolites(metabolite_rows)
    wikidata_of = {match.enpkg_taxon: match.wikidata for match in matched}
    feature_rows = record.run_batches(
        "features",
        "enpkg",
        "observations",
        [
            "\n    ".join(
                f"({bracketed_iri(wikidata_of[row.enpkg_taxon])} {string_literal(row.enpkg_taxon)} "
                f"{bracketed_iri(ENPKG_NAMESPACE + row.inchikey_first_block)})"
                for row in batch
            )
            for batch in batched(annotated, 200)
        ],
    )
    listed = Counter(
        (taxon, first_block)
        for taxon, first_block, _ in {
            (row["enpkgTaxon"], row["firstBlock"], row["feature"]) for row in feature_rows
        }
    )
    for row in annotated:
        if listed[row.enpkg_taxon, row.inchikey_first_block] != row.features:
            sys.exit(
                f"ENPKG lists {listed[row.enpkg_taxon, row.inchikey_first_block]} features for "
                f"{row.inchikey_first_block} in {row.enpkg_taxon}, where the survey counted {row.features}."
            )
    spectrum_rows = record.run_batches(
        "feature_spectra",
        "enpkg",
        "features",
        [
            iri_list(batch)
            for batch in batched(sorted({row["feature"] for row in feature_rows}), 200)
        ],
        compress=True,
    )
    references = massbank_references(
        record, sorted({(row["firstBlock"], row["ionization"]) for row in feature_rows})
    )
    matches = reference_matches(feature_rows, spectrum_rows, references)
    write_table(directory / "reference_matches.tsv", REFERENCE_FIELDS, matches)

    coverage = taxon_coverage(matched, metabolite_rows, count_rows)
    write_table(
        directory / "annotated_metabolites.tsv",
        ANNOTATED_FIELDS,
        (astuple(row) for row in annotated),
    )
    write_table(
        directory / "coverage.tsv", COVERAGE_FIELDS, (astuple(row) for row in coverage)
    )
    evidence = evidence_counts(matched, metabolite_rows, occurrence_rows)
    write_table(
        directory / "evidence_counts.tsv", EVIDENCE_FIELDS, (astuple(row) for row in evidence)
    )
    record.write(directory)

    for level, meaning in (("species", "same species"), ("genus", "same genus only")):
        rows = [row for row in annotated if row.match_level == level]
        print(
            f"{meaning}: {len({row.inchikey_first_block for row in rows})} structures annotated "
            f"across {len({row.enpkg_taxon for row in rows})} taxa, on "
            f"{sum(row.features for row in rows)} features"
        )
    print(
        f"MassBank reference found for {len(matches)} of "
        f"{len({(row['feature'], row['firstBlock']) for row in feature_rows})} annotated features"
    )
    print(
        f"Wikidata holds {len({row['item'] for row in stereoisomer_rows})} items sharing a skeleton "
        "with a metabolite it does not hold under its InChIKey"
    )
    for row in evidence:
        print(
            f"pathway of the {'species' if row.match_level == 'species' else 'genus only'}, "
            f"{'reported' if row.reported else 'not reported'} in Wikidata, "
            f"{'annotated' if row.annotated else 'not annotated'} in ENPKG: {row.pairs} pairs of taxon and structure"
        )
    print(f"Results written to {directory}/")


def build_graph(arguments: argparse.Namespace) -> None:
    """Write the survey tables as one RDF file that the dashboard queries, and the spectra it draws."""
    try:
        import rete_graph
    except ImportError:
        sys.exit(
            "The `graph` command needs the rete-graph package. Run it as\n"
            "uv run --extra dashboard python -m enpkg_plantmetwiki_bridge graph"
        )
    triples = survey_triples(
        coverage=read_survey_table("coverage.tsv"),
        metabolites=read_survey_table("metabolites.tsv.gz"),
        smiles=read_survey_table("metabolite_smiles.tsv"),
        features=read_survey_table("features.tsv"),
        descriptions=read_survey_table("pathway_descriptions.tsv"),
        wikidata=read_survey_table("wikidata_chemicals.tsv"),
        references=read_survey_table("reference_matches.tsv"),
        structure_taxa=read_survey_table("enpkg_structure_taxa.tsv"),
        occurrences=read_survey_table("wikidata_occurrences.tsv.gz"),
        stereoisomers=read_survey_table("wikidata_stereoisomers.tsv"),
    )
    builder = (
        rete_graph.Builder()
        .add("\n".join(triples) + "\n", "nt")
        .add_file(str(VOCABULARY_PATH))
        .card(
            title="Pathway metabolites annotated in ENPKG, for taxa shared with PlantMetWiki",
            description=(
                "For every taxon ENPKG shares with PlantMetWiki as the same species or "
                "the same genus, the PlantMetWiki pathways, their metabolites, and the "
                "LC-MS features of ENPKG extracts annotated as one of them. A match of "
                "level genus transfers pathways from another species and is a "
                "hypothesis. A report marks a structure Wikidata states as found in the "
                "taxon. Pathways and metabolites come from PlantCyc 17.0.0 (Plant "
                "Metabolic Network), served as RDF by PlantMetWiki, and are selected by "
                f"taxon without other change. Terms of each source are listed at {REPOSITORY}."
            ),
            source=REPOSITORY,
        )
    )
    GRAPH_PATH.parent.mkdir(parents=True, exist_ok=True)
    builder.export(str(GRAPH_PATH))
    print(f"{len(triples)} triples written to {GRAPH_PATH}")
    spectra = dashboard_spectra(
        read_survey_table("features.tsv"), read_survey_table("feature_spectra.tsv.gz")
    )
    SPECTRA_PATH.write_text(
        json.dumps(spectra, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8"
    )
    print(f"{len(spectra)} spectra written to {SPECTRA_PATH}")


def read_survey_table(file_name: str) -> list[dict[str, str]]:
    """Read a table written by the `survey` command, or exit when it is missing."""
    path = SURVEY_DIRECTORY / file_name
    if not path.exists():
        sys.exit(f"{path} is missing. Run the `survey` command first.")
    return read_table(path)


def read_table(path: Path) -> list[dict[str, str]]:
    """Read a tab-separated table with a header line, gzip-compressed when it ends in `.gz`."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def batched(items, size: int) -> list[list]:
    """Split items into consecutive lists of at most `size`."""
    items = list(items)
    return [items[start : start + size] for start in range(0, len(items), size)]


def read_mapping() -> list[TaxonMatch]:
    """Read the taxon mapping written by the `map` command, or exit when it is missing."""
    if not MAPPING_PATH.exists():
        sys.exit(f"{MAPPING_PATH} is missing. Run the `map` command first.")
    with MAPPING_PATH.open(newline="", encoding="utf-8") as handle:
        return [
            TaxonMatch(**row | {"enpkg_materials": int(row["enpkg_materials"])})
            for row in csv.DictReader(handle, delimiter="\t")
        ]


class RunRecord:
    """Runs query templates and keeps what is needed to reproduce the run.

    With a `directory`, every rendered query and its rows are saved there as
    `<name>.rq` and `<name>.tsv`, or `<name>.tsv.gz` when compressed.
    """

    def __init__(self, command: str, directory: Path | None = None) -> None:
        self.command = command
        self.directory = directory
        self.queries: list[dict[str, object]] = []
        self.services: list[dict[str, object]] = []

    def run(self, name: str, endpoint: str, **blocks: str) -> list[dict[str, str]]:
        """Render the template `name`, run it on `endpoint` and return its rows."""
        template = (QUERY_DIRECTORY / f"{name}.rq").read_text(encoding="utf-8")
        query = render_query(template, **blocks)
        columns, rows = self._send(name, endpoint, query)
        self._save(name, query, columns, rows, compress=False)
        return rows

    def run_batches(
        self,
        name: str,
        endpoint: str,
        block: str,
        batches: list[str],
        compress: bool = False,
    ) -> list[dict[str, str]]:
        """Run the template `name` once per batch of values and return all rows.

        `batches` are the successive contents of the `block` placeholder. The
        saved query holds every batch in that one block, which asks the same
        question in a single request.
        """
        template = (QUERY_DIRECTORY / f"{name}.rq").read_text(encoding="utf-8")
        columns: list[str] = []
        rows: list[dict[str, str]] = []
        for batch in batches:
            columns, batch_rows = self._send(
                name, endpoint, render_query(template, **{block: batch})
            )
            rows += batch_rows
        whole = render_query(template, **{block: "\n    ".join(batches)})
        self._save(name, whole, columns, rows, compress)
        return rows

    def _send(
        self, name: str, endpoint: str, query: str
    ) -> tuple[list[str], list[dict[str, str]]]:
        columns, rows = run_select(endpoint, query)
        self.queries.append(
            {
                "query": f"{name}.rq",
                "endpoint": ENDPOINTS[endpoint],
                "rendered_sha256": hashlib.sha256(query.encode()).hexdigest(),
                "rows": len(rows),
            }
        )
        return columns, rows

    def _save(
        self,
        name: str,
        query: str,
        columns: list[str],
        rows: list[dict[str, str]],
        compress: bool,
    ) -> None:
        if self.directory is None:
            return
        self.directory.mkdir(parents=True, exist_ok=True)
        (self.directory / f"{name}.rq").write_text(query, encoding="utf-8")
        suffix = ".tsv.gz" if compress else ".tsv"
        write_table(
            self.directory / f"{name}{suffix}", columns, (row.values() for row in rows)
        )

    def write(self, directory: Path) -> None:
        """Save the record as `provenance.json` in `directory`."""
        provenance = {
            "command": self.command,
            "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "tool_version": __version__,
            "python": platform.python_version(),
            "queries": self.queries,
            "services": self.services,
        }
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "provenance.json").write_text(
            json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
        )


def write_table(path: Path, header, rows) -> None:
    """Write rows as a tab-separated file with a header line, gzip-compressed when it ends in `.gz`.

    The compressed bytes carry no time stamp, so equal rows give an equal file.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    text = io.StringIO(newline="")
    writer = csv.writer(text, delimiter="\t", lineterminator="\n")
    writer.writerow(header)
    writer.writerows(rows)
    data = text.getvalue().encode("utf-8")
    if path.suffix == ".gz":
        compressed = io.BytesIO()
        with gzip.GzipFile(filename="", mode="wb", fileobj=compressed, mtime=0) as archive:
            archive.write(data)
        data = compressed.getvalue()
    path.write_bytes(data)


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="enpkg_plantmetwiki_bridge", description=__doc__
    )
    commands = parser.add_subparsers(required=True)
    map_command = commands.add_parser(
        "map", help="reconcile the taxa of both graphs into mappings/taxon_mapping.tsv"
    )
    map_command.set_defaults(handler=build_mapping)
    query_command = commands.add_parser(
        "query", help="retrieve pathways, metabolites and gene clusters for a taxon"
    )
    query_command.add_argument(
        "--taxon",
        required=True,
        help="start of an ENPKG taxon name, for example Desmodium",
    )
    query_command.set_defaults(handler=query_taxon)
    survey_command = commands.add_parser(
        "survey",
        help="list the pathway metabolites annotated in ENPKG for every species- and genus-level match",
    )
    survey_command.set_defaults(handler=survey_matches)
    graph_command = commands.add_parser(
        "graph",
        help="write the survey as docs/survey.rete, the file the dashboard queries, "
        "and docs/spectra.json, the spectra it draws",
    )
    graph_command.set_defaults(handler=build_graph)
    arguments = parser.parse_args()
    try:
        arguments.handler(arguments)
    except EndpointError as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
