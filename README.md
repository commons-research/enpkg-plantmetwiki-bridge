# enpkg-plantmetwiki-bridge

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Open the dashboard](https://commons-research.github.io/enpkg-plantmetwiki-bridge/)** to browse the results per plant or per compound, with drawn structures, pathway descriptions, the scores and the spectrum behind each annotation, stars for the lines of evidence, and ready-made SPARQL queries.

Reconciles the taxa of the [ENPKG](https://enpkg.commons-lab.org/graphdb/) knowledge graph (LC-MS features and their annotations, per plant extract) with those of [PlantMetWiki](https://plantmetwiki.bioinformatics.nl/) (PlantCyc pathways, enzymes and biosynthetic gene clusters), then runs federated SPARQL queries across both. For a plant in ENPKG it returns the pathways, genes and gene clusters PlantMetWiki knows for the same species or genus, and tells which pathway metabolites were annotated in the extracts.

## How the two graphs are joined

| Link | ENPKG | PlantMetWiki | Bridge |
|---|---|---|---|
| Taxon | Wikidata item (`enpkg:has_wd_id`) | NCBITaxon IRI (`wp:organism`) | Wikidata `P685` (NCBI taxonomy ID), climbing `P171` to the genus when the species differ |
| Structure | `enpkg:InChIkey2D`, the first InChIKey block | `https://identifiers.org/inchikey/<key>` | first 14 characters of the InChIKey |
| Chemical class | `enpkg:has_npc_class` (NPClassifier) | none | class of the pathway metabolite, looked up in ENPKG |
| Literature | Wikidata item of the taxon | none | Wikidata `P703` (found in taxon) on any chemical sharing the first InChIKey block |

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
| `wikidata_stereoisomers.tsv` | the Wikidata items sharing the first InChIKey block of a metabolite Wikidata does not hold under its own key, found through the Wikidata search |
| `metabolite_smiles.tsv` | the SMILES the structures are drawn from |
| `wikidata_occurrences.tsv.gz` | every chemical Wikidata states as found in a matched taxon (`P703`), with its InChIKey. Most of these statements were contributed by [LOTUS](https://lotus.naturalproducts.net/) with their literature reference |
| `evidence_counts.tsv` | pairs of taxon and pathway structure per combination of three lines of evidence, a pathway of the species or of the genus only, a report in Wikidata, an annotation in ENPKG |
| `enpkg_structure_taxa.tsv` | for each pathway structure, the number of ENPKG taxa with a feature annotated as it, over the whole of ENPKG |

`graph` turns the survey tables into `docs/survey.rete`, one RDF graph in a [rete](https://github.com/caviri/rete) file, and writes the fragmentation spectra of the features to `docs/spectra.json`. The dashboard in `docs/` is a static page that queries the graph with SPARQL in the browser. It draws each structure through the [naturalproducts.net cheminformatics API](https://api.naturalproducts.net/latest/docs). It draws each fragmentation spectrum itself from `docs/spectra.json`, as a mirror plot against its MassBank reference when there is one, reading the reference record from MassBank when the plot is shown, and links each feature to its LC-MS file in the [GNPS2 dashboard](https://dashboard.gnps2.org/), opened on the ion of the feature. Genus-level results carry a `Hypothesis` tag and can be hidden. Each card carries three stars, one per line of evidence for the structure in the plant, and a slider hides the structures annotated in many ENPKG plants. A plant page and a compound page link to the same plant or molecule in the ENPKG workbench and in the PlantMetWiki endpoint. For a metabolite Wikidata does not hold under its InChIKey, the compound page names the Wikidata items of the same skeleton, one of which is often the compound itself drawn with another stereochemistry. Where Wikidata holds no such item either, it links to the curation page of the [LOTUS Explorer](https://lotus-initiative.github.io/lotus-explore-rs/), which builds the QuickStatements that create the compound. Such metabolites are marked on the cards and listed on the "To curate" page, those annotated in a plant first. A switch sets day or night colours. "Query the graph" runs SPARQL on the file in the page, starting from the examples of `docs/query-examples.json`. Serve the page locally with `python -m http.server -d docs`.

The cosine of `reference_matches.tsv` is computed on square-rooted intensities, with fragments paired within 0.1 m/z and the peaks from 17 m/z below the precursor upwards left out. A reference is compared only when its precursor lies within 1 m/z of that of the feature.

`BRIDGE_LIVE=1 python -m unittest discover -s tests` reruns the Desmodium reference case against the live endpoints.

## Results (15 December 2026)

**Desmodium, genus-level match.** ENPKG holds two extracts of *Desmodium heterophyllum*, PlantMetWiki holds *Desmodium uncinatum*. PlantMetWiki records one enzyme for it, leucoanthocyanidin reductase (gene `LAR`), in two pathways, "2,3-trans-flavanols biosynthesis" and "proanthocyanidins biosynthesis from flavanols". None of the six flavanols and leucoanthocyanidins of these pathways was annotated in the ENPKG extracts. At class level the extracts carry 7 features annotated as flavan-3-ols (the products of the enzyme) and 16 as leucoanthocyanidins (its substrates). No gene cluster is returned.

**Datura stramonium, species-level match.** Five pathways are returned, among them tropane alkaloid biosynthesis. Scopolamine (6 features), atropine (4), littorine (4) and 6-hydroxyhyoscyamine (1) are annotated as such in the ENPKG extracts.

**All species-level matches.** Across all 1,029 ENPKG taxa, 57 have the same species in PlantMetWiki, 144 only another species of their genus, and 828 nothing. For the species-level matches, 72 of the 1,428 pathway structures are annotated in ENPKG extracts of the same species, across 28 taxa, on 179 features. They are mostly the known specialised metabolites of each plant, such as benzylisoquinoline alkaloids in *Argemone mexicana* and isoflavones in *Pueraria montana*.

**Reference spectra.** MassBank holds a reference of the same structure and ion for 745 of the 1,336 annotated pairs of feature and structure. The cosine reaches 0.7 for 456 of them. Scopolamine in *Datura stramonium* matches its reference with a cosine of 0.98 on 24 fragments.

**Three lines of evidence.** A pathway recorded for the species, a report of the structure in the taxon in Wikidata, and an annotation in ENPKG are compared for each of the 19,112 pairs of taxon and pathway structure.

| Pathway recorded for | Reported in Wikidata | Annotated in ENPKG | Pairs |
|---|---|---|---|
| the species | yes | yes | 55 |
| the species | yes | no | 427 |
| the species | no | yes | 19 |
| the species | no | no | 3,185 |
| another species of the genus | yes | yes | 70 |
| another species of the genus | yes | no | 414 |
| another species of the genus | no | yes | 342 |
| another species of the genus | no | no | 14,600 |

The 55 pairs with all three include scopolamine in *Datura stramonium* and piperine in *Piper nigrum*. The 19 annotated but unreported pairs are candidates for a new occurrence report, for example narirutin in *Citrus aurantium*. The 70 genus-level pairs that are both reported and annotated, such as catharanthine in *Catharanthus ovalis* and quinidine in *Cinchona calisaya*, are the best candidates for extending a pathway to the species.

**Widespread structures.** 978 of the 2,300 pathway structures are annotated somewhere in ENPKG, which holds annotations for 1,023 taxa. α-Linolenate is annotated in 793 of them, scopolamine in 3. Of the 230 structures annotated in a matched taxon, 90 are annotated in at most 10 ENPKG taxa. The dashboard hides the widespread ones on request.

**All genus-level matches, as hypotheses.** Pathways of another species of the genus bring 2,102 structures. 194 of them are annotated in an ENPKG taxon whose own species pathways do not hold them, across 70 taxa, on 1,157 features. *Solanum* dominates, because PlantMetWiki holds tomato and potato pathways and ENPKG holds many other *Solanum* species (*S. melongena* 54 structures, *S. macrocarpon* 51). Many of these structures are widespread metabolites such as α-linolenate and naringenin, whose annotation says little about the pathway.

## Limits

- PlantMetWiki holds gene clusters for *Arabidopsis thaliana* only, and ENPKG holds no *Arabidopsis*. A cluster is therefore reachable only through a pathway it shares with the queried taxon.
- A genus-level match transfers knowledge from another species. Read it as a hypothesis.
- Structures are compared without stereochemistry, and ENPKG annotations are computational (SIRIUS, ISDB).
- A report and an annotation are not fully independent. ISDB rewards candidates already reported in the taxon of the extract, so an ISDB annotation partly echoes the literature. SIRIUS and the MassBank cosine do not use it.
- A report is read on the Wikidata item of the taxon itself. A report made on a synonym, a subspecies or a variety with its own item is missed.
- The number of ENPKG taxa a structure is annotated in also grows with annotation errors. A structure proposed for many unrelated extracts is hidden by the same filter as a truly widespread one.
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
| [ENPKG](https://enpkg.commons-lab.org/graphdb/) | taxon names, Wikidata items, annotated features with their USI, m/z, retention time, sample, organ, annotation scores and spectra, which the dashboard draws | vocabulary under CC BY-NC-SA 4.0 |
| [Wikidata](https://www.wikidata.org/) | NCBI taxonomy IDs and genus of each taxon, item of each metabolite, items of the same skeleton for the metabolites without one, chemicals found in each taxon | CC0 |
| [GNPS2](https://gnps2.org/) and [MassIVE](https://massive.ucsd.edu/) datasets `MSV000087728` and `MSV000093464` | nothing is copied. The dashboard links to the spectrum pages and to the LC-MS files | terms of the datasets |
| [MassBank](https://massbank.eu/) | accession, title and licence of the reference record chosen for a feature. The reference spectra themselves are read to compute the cosine, and by the dashboard to draw a mirror plot, and are not copied | licence of each record, listed in `reference_matches.tsv` (CC BY, CC BY-SA, CC BY-NC, CC BY-NC-SA or CC0) |

Modifications to the PlantCyc data are limited to selecting the rows of the matched taxa, adding ENPKG taxon names and feature counts beside them, and stripping the markup of the pathway descriptions shown in the dashboard.
