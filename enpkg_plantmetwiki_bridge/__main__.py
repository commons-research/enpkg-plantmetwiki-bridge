"""Command line of the bridge. Run `python -m enpkg_plantmetwiki_bridge --help`."""

from __future__ import annotations

import argparse
import csv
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
from dataclasses import astuple
from datetime import datetime, timezone
from pathlib import Path

from . import __version__
from .graph import survey_triples
from .reconcile import (
    MATCH_FIELDS,
    TaxonMatch,
    iri_list,
    reconcile_taxa,
    render_query,
    taxon_pair_rows,
)
from .summary import (
    ANNOTATED_FIELDS,
    COVERAGE_FIELDS,
    annotated_metabolites,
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
SURVEY_DIRECTORY = Path("results") / "species_level"
GRAPH_PATH = Path("docs") / "survey.rete"
VOCABULARY_PATH = Path("docs") / "vocab.ttl"
REPOSITORY = "https://github.com/commons-research/enpkg-plantmetwiki-bridge"
REQUEST_SECONDS = 180
WIKIDATA_BATCH_SIZE = 150


class EndpointError(Exception):
    """An endpoint refused a query or did not answer within the time bound."""


def run_select(endpoint: str, query: str) -> tuple[list[str], list[dict[str, str]]]:
    """Run a SPARQL `SELECT` on a named endpoint and return its columns and rows.

    The whole exchange is bounded by `REQUEST_SECONDS`. Raises `EndpointError`
    on an HTTP error, a network failure or an overrun.
    """
    deadline = time.monotonic() + REQUEST_SECONDS
    request = urllib.request.Request(
        ENDPOINTS[endpoint],
        data=urllib.parse.urlencode({"query": query}).encode(),
        headers={"Accept": "text/csv", "User-Agent": USER_AGENT},
    )
    chunks: list[bytes] = []
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_SECONDS) as response:
            while chunk := response.read(1 << 16):
                chunks.append(chunk)
                if time.monotonic() > deadline:
                    raise EndpointError(
                        f"{endpoint} did not finish within {REQUEST_SECONDS} s"
                    )
    except urllib.error.HTTPError as error:
        detail = error.read(600).decode("utf-8", "replace").strip()
        raise EndpointError(f"{endpoint} answered HTTP {error.code}. {detail}") from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise EndpointError(f"{endpoint} could not be reached. {error}") from error
    reader = csv.DictReader(io.StringIO(b"".join(chunks).decode("utf-8")))
    return list(reader.fieldnames or []), list(reader)


def build_mapping(arguments: argparse.Namespace) -> None:
    """Write the taxon mapping between the two graphs to `MAPPING_PATH`."""
    record = RunRecord("map")
    enpkg_rows = record.run("enpkg_taxa", "enpkg")
    plantmetwiki_rows = record.run("plantmetwiki_taxa", "plantmetwiki")

    wikidata_taxa = sorted({row["wikidata"] for row in enpkg_rows})
    wikidata_rows: list[dict[str, str]] = []
    for start in range(0, len(wikidata_taxa), WIKIDATA_BATCH_SIZE):
        batch = wikidata_taxa[start : start + WIKIDATA_BATCH_SIZE]
        wikidata_rows += record.run(
            "wikidata_taxon_identifiers", "wikidata", taxa=iri_list(batch)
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


def survey_species(arguments: argparse.Namespace) -> None:
    """List the pathway metabolites ENPKG annotated, for every species-level match."""
    species = [match for match in read_mapping() if match.match_level == "species"]
    try:
        pairs = taxon_pair_rows(species)
    except ValueError:
        sys.exit(f"{MAPPING_PATH} holds no species-level match.")

    directory = SURVEY_DIRECTORY
    record = RunRecord("survey", directory)
    metabolite_rows = record.run("metabolites", "enpkg", taxon_pairs=pairs)
    feature_rows = record.run(
        "enpkg_annotated_features",
        "enpkg",
        taxa=iri_list(sorted({match.wikidata for match in species})),
    )
    record.run("metabolite_smiles", "plantmetwiki")
    annotated = annotated_metabolites(metabolite_rows)
    coverage = taxon_coverage(species, metabolite_rows, feature_rows)
    write_table(
        directory / "annotated_metabolites.tsv",
        ANNOTATED_FIELDS,
        (astuple(row) for row in annotated),
    )
    write_table(
        directory / "coverage.tsv", COVERAGE_FIELDS, (astuple(row) for row in coverage)
    )
    record.write(directory)

    pathway_structures = {row["inchikey"][:14] for row in metabolite_rows}
    print(
        f"{len(coverage)} species-level taxa, {len(pathway_structures)} pathway structures. "
        f"Annotated in ENPKG: {len({row.inchikey_first_block for row in annotated})} structures "
        f"across {len({row.enpkg_taxon for row in annotated})} taxa."
    )
    print(f"Results written to {directory}/")


def build_graph(arguments: argparse.Namespace) -> None:
    """Write the survey tables as one RDF file that the dashboard queries."""
    try:
        import rete_graph
    except ImportError:
        sys.exit(
            "The `graph` command needs the rete-graph package. Run it as\n"
            "uv run --extra dashboard python -m enpkg_plantmetwiki_bridge graph"
        )
    triples = survey_triples(
        read_survey_table("coverage"),
        read_survey_table("metabolites"),
        read_survey_table("metabolite_smiles"),
    )
    builder = (
        rete_graph.Builder()
        .add("\n".join(triples) + "\n", "nt")
        .add_file(str(VOCABULARY_PATH))
        .card(
            title="Pathway metabolites annotated in ENPKG, for species shared with PlantMetWiki",
            description=(
                "For every taxon that ENPKG and PlantMetWiki hold as the same species, "
                "the PlantMetWiki pathways of that species, their metabolites, and the "
                "ones annotated on LC-MS features in ENPKG extracts. Pathways and "
                "metabolites come from PlantCyc 17.0.0 (Plant Metabolic Network), "
                "served as RDF by PlantMetWiki, and are selected by taxon without "
                f"other change. Terms of each source are listed at {REPOSITORY}."
            ),
            source=REPOSITORY,
        )
    )
    GRAPH_PATH.parent.mkdir(parents=True, exist_ok=True)
    builder.export(str(GRAPH_PATH))
    print(f"{len(triples)} triples written to {GRAPH_PATH}")


def read_survey_table(name: str) -> list[dict[str, str]]:
    """Read a table written by the `survey` command, or exit when it is missing."""
    path = SURVEY_DIRECTORY / f"{name}.tsv"
    if not path.exists():
        sys.exit(f"{path} is missing. Run the `survey` command first.")
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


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
    `<name>.rq` and `<name>.tsv`.
    """

    def __init__(self, command: str, directory: Path | None = None) -> None:
        self.command = command
        self.directory = directory
        self.queries: list[dict[str, object]] = []

    def run(self, name: str, endpoint: str, **blocks: str) -> list[dict[str, str]]:
        """Render the template `name`, run it on `endpoint` and return its rows."""
        template = (QUERY_DIRECTORY / f"{name}.rq").read_text(encoding="utf-8")
        query = render_query(template, **blocks)
        columns, rows = run_select(endpoint, query)
        self.queries.append(
            {
                "query": f"{name}.rq",
                "endpoint": ENDPOINTS[endpoint],
                "rendered_sha256": hashlib.sha256(query.encode()).hexdigest(),
                "rows": len(rows),
            }
        )
        if self.directory is not None:
            self.directory.mkdir(parents=True, exist_ok=True)
            (self.directory / f"{name}.rq").write_text(query, encoding="utf-8")
            write_table(
                self.directory / f"{name}.tsv", columns, (row.values() for row in rows)
            )
        return rows

    def write(self, directory: Path) -> None:
        """Save the record as `provenance.json` in `directory`."""
        provenance = {
            "command": self.command,
            "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "tool_version": __version__,
            "python": platform.python_version(),
            "queries": self.queries,
        }
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "provenance.json").write_text(
            json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
        )


def write_table(path: Path, header, rows) -> None:
    """Write rows as a tab-separated file with a header line."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, delimiter="\t", lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)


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
        help="list the pathway metabolites annotated in ENPKG for every species-level match",
    )
    survey_command.set_defaults(handler=survey_species)
    graph_command = commands.add_parser(
        "graph", help="write the survey as docs/survey.rete, the file the dashboard queries"
    )
    graph_command.set_defaults(handler=build_graph)
    arguments = parser.parse_args()
    try:
        arguments.handler(arguments)
    except EndpointError as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
