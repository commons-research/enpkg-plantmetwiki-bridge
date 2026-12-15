# enpkg-plantmetwiki-bridge

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Open the dashboard](https://commons-research.github.io/enpkg-plantmetwiki-bridge/)** to browse the species-level results with drawn structures.

Reconciles the taxa of the [ENPKG](https://enpkg.commons-lab.org/graphdb/) knowledge graph (LC-MS features and their annotations, per plant extract) with those of [PlantMetWiki](https://plantmetwiki.bioinformatics.nl/) (PlantCyc pathways, enzymes and biosynthetic gene clusters), then runs federated SPARQL queries across both. For a plant in ENPKG it returns the pathways, genes and gene clusters PlantMetWiki knows for the same species or genus, and tells which pathway metabolites were annotated in the extracts.

## How the two graphs are joined

| Link | ENPKG | PlantMetWiki | Bridge |
|---|---|---|---|
| Taxon | Wikidata item (`enpkg:has_wd_id`) | NCBITaxon IRI (`wp:organism`) | Wikidata `P685` (NCBI taxonomy ID), climbing `P171` to the genus when the species differ |
| Structure | `enpkg:InChIkey2D`, the first InChIKey block | `https://identifiers.org/inchikey/<key>` | first 14 characters of the InChIKey |
| Chemical class | `enpkg:has_npc_class` (NPClassifier) | none | class of the pathway metabolite, looked up in ENPKG |

A match is `species` when both graphs hold the same NCBI taxon and `genus` when PlantMetWiki holds another species of the same genus. Matching on identifiers also catches synonyms, for example ENPKG `Panicum maximum` and PlantMetWiki `Megathyrsus maximus`.

Both endpoints accept the SPARQL `SERVICE` keyword towards each other, so the pathway and metabolite queries are single federated queries sent to ENPKG. The Wikidata step runs from the client, because the Wikidata Query Service rejects requests relayed by GraphDB (no user agent).

## Use

Python 3.10 or later, standard library only.

```sh
python -m enpkg_plantmetwiki_bridge map                      # all ENPKG taxa against PlantMetWiki
python -m enpkg_plantmetwiki_bridge query --taxon Desmodium  # one taxon, by start of its ENPKG name
python -m enpkg_plantmetwiki_bridge survey                   # every taxon matched at species level
uv run --extra dashboard python -m enpkg_plantmetwiki_bridge graph   # the file the dashboard reads
```

`map` writes `mappings/taxon_mapping.tsv`, one row per pair of ENPKG taxon and PlantMetWiki taxon. `query` reads it and writes to `results/<taxon>/`.

| File | Content |
|---|---|
| `pathways.tsv` | pathways, genes and proteins PlantMetWiki records for the matched taxon |
| `metabolites.tsv` | metabolites of those pathways, with the number of ENPKG features annotated as the same structure and as the same NPClassifier class |
| `gene_clusters.tsv` | MIBiG and plantiSMASH clusters of the matched taxon, or with a gene in one of its pathways |
| `*.rq` | the exact queries that were sent. Paste them into the endpoint named on their first line to rerun them by hand |
| `provenance.json` | date, endpoints, hash of each query and row counts |

`survey` writes to `results/species_level/`. `annotated_metabolites.tsv` lists the pathway structures annotated in ENPKG extracts of the same species, and `coverage.tsv` gives the counts per taxon.

`graph` turns the survey tables into `docs/survey.rete`, one RDF graph in a [rete](https://github.com/caviri/rete) file. The dashboard in `docs/` is a static page that queries this file with SPARQL in the browser and draws each structure through the [naturalproducts.net cheminformatics API](https://api.naturalproducts.net/latest/docs). Serve it locally with `python -m http.server -d docs`.

`BRIDGE_LIVE=1 python -m unittest discover -s tests` reruns the Desmodium reference case against the live endpoints.

## Results (15 December 2026)

**Desmodium, genus-level match.** ENPKG holds two extracts of *Desmodium heterophyllum*, PlantMetWiki holds *Desmodium uncinatum*. PlantMetWiki records one enzyme for it, leucoanthocyanidin reductase (gene `LAR`), in two pathways, "2,3-trans-flavanols biosynthesis" and "proanthocyanidins biosynthesis from flavanols". None of the six flavanols and leucoanthocyanidins of these pathways was annotated in the ENPKG extracts. At class level the extracts carry 7 features annotated as flavan-3-ols (the products of the enzyme) and 16 as leucoanthocyanidins (its substrates). No gene cluster is returned.

**Datura stramonium, species-level match.** Five pathways are returned, among them tropane alkaloid biosynthesis. Scopolamine (6 features), atropine (4), littorine (4) and 6-hydroxyhyoscyamine (1) are annotated as such in the ENPKG extracts.

**All species-level matches.** Across all 1,026 ENPKG taxa, 56 have the same species in PlantMetWiki, 144 only another species of their genus, and 826 nothing. For the species-level matches, 72 of the 1,428 pathway structures are annotated in ENPKG extracts of the same species, across 28 taxa. They are mostly the known specialised metabolites of each plant, such as benzylisoquinoline alkaloids in *Argemone mexicana* and isoflavones in *Pueraria montana*.

## Limits

- PlantMetWiki holds gene clusters for *Arabidopsis thaliana* only, and ENPKG holds no *Arabidopsis*. A cluster is therefore reachable only through a pathway it shares with the queried taxon.
- A genus-level match transfers knowledge from another species. Read it as a hypothesis.
- Structures are compared without stereochemistry, and ENPKG annotations are computational (SIRIUS, ISDB).
- Class-level counts are unreliable for primary metabolites. ENPKG classes β-D-glucopyranose under flavones, which inflates its count.
- Pathway metabolites that PlantMetWiki identifies by ChEBI or MetaNetX only (generic compounds such as "a proanthocyanidin") are left out.
- ENPKG taxa whose genus has no NCBI ID in Wikidata stay unmatched (3 taxa have no genus at all, 3 more a genus without NCBI ID).
- The taxon resolution is ENPKG's own. It maps `Euonymus indicus` to the Wikidata item of *Euonymus alatus*.

## Licence and data sources

The code is under the [MIT licence](LICENSE). The files under `mappings/` and `results/` are data derived from the sources below and stay under their terms.

| Source | What is taken from it | Terms |
|---|---|---|
| [PlantCyc 17.0.0](https://plantcyc.org/), Plant Metabolic Network, title held by the Carnegie Institution and its licensors. Served as RDF by [PlantMetWiki](https://plantmetwiki.bioinformatics.nl/) ([conversion pipeline](https://doi.org/10.5281/zenodo.18404067)) | pathway titles, gene, protein and metabolite names and identifiers | [PMN open database licence](https://plantcyc.org/?webform=license-agreement) |
| MIBiG 4.0 and plantiSMASH v2, served by PlantMetWiki | gene cluster and gene identifiers | CC BY 4.0 and GPL 3.0 |
| [ENPKG](https://enpkg.commons-lab.org/graphdb/) | taxon names, Wikidata items, counts of annotated features | vocabulary under CC BY-NC-SA 4.0 |
| [Wikidata](https://www.wikidata.org/) | NCBI taxonomy IDs and genus of each taxon | CC0 |

Modifications to the PlantCyc data are limited to selecting the rows of the matched taxa and adding ENPKG taxon names and feature counts beside them.
