# enpkg-plantmetwiki-bridge

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Open the dashboard](https://commons-research.github.io/enpkg-plantmetwiki-bridge/)** to browse the results per plant or per compound, with drawn structures, pathway descriptions, the scores and the spectrum behind each annotation, and ready-made SPARQL queries.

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
python -m enpkg_plantmetwiki_bridge survey                   # every taxon matched at species or genus level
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

`survey` writes to `results/survey/`. Every table carries the match level, so same-species results and genus-level hypotheses stay apart.

| File | Content |
|---|---|
| `coverage.tsv` | counts per pair of ENPKG taxon and PlantMetWiki taxon |
| `annotated_metabolites.tsv` | pathway structures annotated in ENPKG extracts of the taxon. A structure is listed at genus level only when no pathway of the same species holds it |
| `metabolites.tsv.gz` | every pathway metabolite of every match |
| `features.tsv` | one row per annotation of an LC-MS feature, with its [USI](https://www.psidev.info/usi), precursor m/z, retention time, sample, organ, tool, adduct and the SIRIUS (SIRIUS, ZODIAC, COSMIC) or ISDB (spectral, taxonomic, consistency, final) scores. `candidates` counts the structures tied on an ISDB annotation |
| `feature_spectra.tsv.gz` | the spectra ENPKG holds for these features |
| `reference_matches.tsv` | for each annotated feature, the [MassBank](https://massbank.eu/) record of the same structure and ion that resembles its fragmentation spectrum most, with the cosine and the number of shared fragments |
| `pathway_descriptions.tsv` | the PlantCyc description of each pathway |
| `wikidata_chemicals.tsv` | the Wikidata item of each metabolite, found by InChIKey. `neutral form` marks an item found for the uncharged form, because PlantCyc mostly records the charged one |
| `metabolite_smiles.tsv` | the SMILES the structures are drawn from |

`graph` turns the survey tables into `docs/survey.rete`, one RDF graph in a [rete](https://github.com/caviri/rete) file. The dashboard in `docs/` is a static page that queries this file with SPARQL in the browser. It draws each structure through the [naturalproducts.net cheminformatics API](https://api.naturalproducts.net/latest/docs) and each fragmentation spectrum through the [GNPS2 spectrum resolver](https://metabolomics-usi.gnps2.org/), as a mirror plot against its MassBank reference when there is one, and links each feature to its LC-MS file in the [GNPS2 dashboard](https://dashboard.gnps2.org/), opened on the ion of the feature. Genus-level results carry a `Hypothesis` tag and can be hidden. "Query the graph" runs SPARQL on the file in the page, starting from the examples of `docs/query-examples.json`. Serve the page locally with `python -m http.server -d docs`.

The cosine of `reference_matches.tsv` is computed on square-rooted intensities, with fragments paired within 0.1 m/z and the peaks from 17 m/z below the precursor upwards left out. A reference is compared only when its precursor lies within 1 m/z of that of the feature.

`BRIDGE_LIVE=1 python -m unittest discover -s tests` reruns the Desmodium reference case against the live endpoints.

## Results (15 December 2026)

**Desmodium, genus-level match.** ENPKG holds two extracts of *Desmodium heterophyllum*, PlantMetWiki holds *Desmodium uncinatum*. PlantMetWiki records one enzyme for it, leucoanthocyanidin reductase (gene `LAR`), in two pathways, "2,3-trans-flavanols biosynthesis" and "proanthocyanidins biosynthesis from flavanols". None of the six flavanols and leucoanthocyanidins of these pathways was annotated in the ENPKG extracts. At class level the extracts carry 7 features annotated as flavan-3-ols (the products of the enzyme) and 16 as leucoanthocyanidins (its substrates). No gene cluster is returned.

**Datura stramonium, species-level match.** Five pathways are returned, among them tropane alkaloid biosynthesis. Scopolamine (6 features), atropine (4), littorine (4) and 6-hydroxyhyoscyamine (1) are annotated as such in the ENPKG extracts.

**All species-level matches.** Across all 1,029 ENPKG taxa, 57 have the same species in PlantMetWiki, 144 only another species of their genus, and 828 nothing. For the species-level matches, 72 of the 1,428 pathway structures are annotated in ENPKG extracts of the same species, across 28 taxa, on 179 features. They are mostly the known specialised metabolites of each plant, such as benzylisoquinoline alkaloids in *Argemone mexicana* and isoflavones in *Pueraria montana*.

**Reference spectra.** MassBank holds a reference of the same structure and ion for 745 of the 1,336 annotated pairs of feature and structure. The cosine reaches 0.7 for 456 of them. Scopolamine in *Datura stramonium* matches its reference with a cosine of 0.98 on 24 fragments.

**All genus-level matches, as hypotheses.** Pathways of another species of the genus bring 2,102 structures. 194 of them are annotated in an ENPKG taxon whose own species pathways do not hold them, across 70 taxa, on 1,157 features. *Solanum* dominates, because PlantMetWiki holds tomato and potato pathways and ENPKG holds many other *Solanum* species (*S. melongena* 54 structures, *S. macrocarpon* 51). Many of these structures are widespread metabolites such as α-linolenate and naringenin, whose annotation says little about the pathway.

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
| [PlantCyc 17.0.0](https://plantcyc.org/), Plant Metabolic Network, title held by the Carnegie Institution and its licensors. Served as RDF by [PlantMetWiki](https://plantmetwiki.bioinformatics.nl/) ([conversion pipeline](https://doi.org/10.5281/zenodo.18404067)) | pathway titles and descriptions, gene, protein and metabolite names and identifiers | [PMN open database licence](https://plantcyc.org/?webform=license-agreement) |
| MIBiG 4.0 and plantiSMASH v2, served by PlantMetWiki | gene cluster and gene identifiers | CC BY 4.0 and GPL 3.0 |
| [ENPKG](https://enpkg.commons-lab.org/graphdb/) | taxon names, Wikidata items, annotated features with their USI, m/z, retention time, sample, organ, annotation scores and spectra | vocabulary under CC BY-NC-SA 4.0 |
| [Wikidata](https://www.wikidata.org/) | NCBI taxonomy IDs and genus of each taxon, item of each metabolite | CC0 |
| [GNPS2](https://gnps2.org/) and [MassIVE](https://massive.ucsd.edu/) datasets `MSV000087728` and `MSV000093464` | nothing is copied. The dashboard asks GNPS2 for the spectrum images and links to the LC-MS files | terms of the datasets |
| [MassBank](https://massbank.eu/) | accession, title and licence of the reference record chosen for a feature. The reference spectra themselves are read to compute the cosine and are not copied | licence of each record, listed in `reference_matches.tsv` (CC BY, CC BY-SA, CC BY-NC, CC BY-NC-SA or CC0) |

Modifications to the PlantCyc data are limited to selecting the rows of the matched taxa, adding ENPKG taxon names and feature counts beside them, and stripping the markup of the pathway descriptions shown in the dashboard.
