/** The dashboard, every view answered by a SPARQL query the rete engine runs in the browser on `survey.rete`. */

import {
  BASE,
  SPREAD_POSITIONS,
  annotatedGallery,
  compoundOf,
  curationList,
  curationOf,
  depictionUrl,
  descriptionParts,
  enpkgStructureUrl,
  enpkgTaxonUrl,
  evidenceOf,
  featuresOf,
  foundInTaxonUrl,
  galleryView,
  issueUrl,
  lcmsDashboardUrl,
  lotusCurationUrl,
  matchesOf,
  massbankPeaks,
  massbankRecordUrl,
  mirrorPageUrl,
  pageOf,
  plantmetwikiMetaboliteUrl,
  plantmetwikiTaxonUrl,
  spectrumDrawing,
  spectrumPageUrl,
  spreadCaption,
  spreadCeiling,
  stereoisomersOf,
  taxaOf,
  wikidataSkeletonUrl,
} from "./dashboard-data.js";

const PREFIXES = `PREFIX v: <${BASE}vocab.ttl#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX dcterms: <http://purl.org/dc/terms/>
`;
const STRUCTURE_SIZE = 260;
const IMAGE_CONCURRENCY = 4;
const IMAGE_ATTEMPTS = 4;
const RETRY_MILLISECONDS = 1500;
const HYPOTHESIS = "Hypothesis";
const SHOWN_ROWS = 500;
const WIKIDATA_ICON =
  '<svg viewBox="0 0 20 14" width="14" height="10" aria-hidden="true"><path fill="currentColor" d="M0 0h2v14H0zM3 0h1v14H3zM6 0h3v14H6zM10 0h1v14h-1zM12 0h2v14h-2zM15 0h1v14h-1zM17 0h3v14h-3z"/></svg>';

const COUNTS_QUERY = `${PREFIXES}
SELECT ?taxon ?name ?wikidata ?annotatedFeatures ?level
       (COUNT(DISTINCT ?pathway) AS ?pathways) (COUNT(DISTINCT ?structure) AS ?structures)
WHERE {
  ?taxon a v:Taxon ; rdfs:label ?name ; v:wikidata ?wikidata ; v:annotatedFeatures ?annotatedFeatures .
  ?match a v:Match ; v:taxon ?taxon ; v:level ?level .
  OPTIONAL {
    ?match v:pathway ?pathway .
    ?pathway v:metabolite ?metabolite .
    ?metabolite v:structure ?structure .
  }
}
GROUP BY ?taxon ?name ?wikidata ?annotatedFeatures ?level`;

const OBSERVATIONS_QUERY = `${PREFIXES}
SELECT ?firstBlock ?name ?smiles ?wikidata ?wikidataMatch ?taxon ?taxonName ?features ?level ?report ?annotatedInTaxa
WHERE {
  ?observation a v:Observation ; v:taxon ?taxon ; v:structure ?structure ; v:features ?features .
  ?taxon rdfs:label ?taxonName .
  ?match a v:Match ; v:taxon ?taxon ; v:level ?level ; v:pathway ?pathway .
  ?pathway v:metabolite ?metabolite .
  ?metabolite v:structure ?structure ; rdfs:label ?name .
  ?structure v:inchikeyFirstBlock ?firstBlock ; v:annotatedInTaxa ?annotatedInTaxa .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?metabolite v:wikidata ?wikidata ; v:wikidataMatch ?wikidataMatch }
  OPTIONAL { ?report a v:Report ; v:taxon ?taxon ; v:structure ?structure }
}`;

const STRUCTURES_QUERY = `${PREFIXES}
SELECT (COUNT(DISTINCT ?structure) AS ?structures) WHERE { ?structure a v:Structure }`;

const ENPKG_TAXA_QUERY = `${PREFIXES}
SELECT ?taxa WHERE { <${BASE}survey.rete> v:taxaWithAnnotations ?taxa }`;

const taxonQuery = (taxon) => `${PREFIXES}
SELECT ?match ?level ?plantmetwikiName ?plantmetwikiTaxon ?pathway ?pathwayTitle
       ?name ?firstBlock ?smiles ?wikidata ?wikidataMatch ?features ?report ?annotatedInTaxa
WHERE {
  ?match a v:Match ; v:taxon <${taxon}> ; v:level ?level ; v:plantmetwikiName ?plantmetwikiName ;
         v:plantmetwikiTaxon ?plantmetwikiTaxon ; v:pathway ?pathway .
  ?pathway rdfs:label ?pathwayTitle ; v:metabolite ?metabolite .
  ?metabolite rdfs:label ?name ; v:structure ?structure .
  ?structure v:inchikeyFirstBlock ?firstBlock ; v:annotatedInTaxa ?annotatedInTaxa .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?metabolite v:wikidata ?wikidata ; v:wikidataMatch ?wikidataMatch }
  OPTIONAL { ?observation a v:Observation ; v:taxon <${taxon}> ; v:structure ?structure ; v:features ?features }
  OPTIONAL { ?report a v:Report ; v:taxon <${taxon}> ; v:structure ?structure }
}`;

const descriptionQuery = (pathway) => `${PREFIXES}
SELECT ?description WHERE { <${pathway}> dcterms:description ?description }`;

const featuresQuery = (observation) => `${PREFIXES}
SELECT DISTINCT ?feature ?usi ?fileUsi ?ionization ?precursorMz ?retentionTime ?sample ?organ
WHERE {
  ?annotation v:observation <${observation}> ; v:feature ?feature .
  ?feature v:usi ?usi ; v:fileUsi ?fileUsi ; v:ionization ?ionization ;
           v:precursorMz ?precursorMz ; v:retentionTime ?retentionTime ; v:sample ?sample .
  OPTIONAL { ?feature v:organ ?organ }
}`;

const annotationsQuery = (observation) => `${PREFIXES}
SELECT ?annotation ?feature ?tool ?candidates ?adduct ?siriusScore ?zodiacScore ?cosmicScore
       ?spectralScore ?taxonomicScore ?consistencyScore ?finalScore
WHERE {
  ?annotation v:observation <${observation}> ; v:feature ?feature ; v:tool ?tool ; v:candidates ?candidates .
  OPTIONAL { ?annotation v:adduct ?adduct }
  OPTIONAL { ?annotation v:siriusScore ?siriusScore }
  OPTIONAL { ?annotation v:zodiacScore ?zodiacScore }
  OPTIONAL { ?annotation v:cosmicScore ?cosmicScore }
  OPTIONAL { ?annotation v:spectralScore ?spectralScore }
  OPTIONAL { ?annotation v:taxonomicScore ?taxonomicScore }
  OPTIONAL { ?annotation v:consistencyScore ?consistencyScore }
  OPTIONAL { ?annotation v:finalScore ?finalScore }
}`;

const comparisonsQuery = (observation, structure) => `${PREFIXES}
SELECT DISTINCT ?feature ?reference ?referenceUsi ?referenceTitle ?cosine ?matchedPeaks
WHERE {
  ?annotation v:observation <${observation}> ; v:feature ?feature .
  ?comparison v:feature ?feature ; v:structure <${structure}> ; v:reference ?reference ;
              v:referenceUsi ?referenceUsi ; v:referenceTitle ?referenceTitle ;
              v:cosine ?cosine ; v:matchedPeaks ?matchedPeaks .
}`;

const compoundQuery = (structure) => `${PREFIXES}
SELECT ?name ?inchikey ?smiles ?wikidata ?wikidataMatch ?pathway ?pathwayTitle ?plantmetwikiName ?plantmetwikiTaxon ?annotatedInTaxa
WHERE {
  <${structure}> v:annotatedInTaxa ?annotatedInTaxa .
  ?metabolite v:structure <${structure}> ; rdfs:label ?name ; v:inchikey ?inchikey .
  ?pathway v:metabolite ?metabolite ; rdfs:label ?pathwayTitle .
  ?match v:pathway ?pathway ; v:plantmetwikiName ?plantmetwikiName ; v:plantmetwikiTaxon ?plantmetwikiTaxon .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  OPTIONAL { ?metabolite v:wikidata ?wikidata ; v:wikidataMatch ?wikidataMatch }
}`;

const CURATION_QUERY = `${PREFIXES}
SELECT ?name ?inchikey ?smiles ?firstBlock ?annotatedInTaxa
WHERE {
  ?metabolite a v:Metabolite ; rdfs:label ?name ; v:inchikey ?inchikey ; v:structure ?structure .
  ?structure v:inchikeyFirstBlock ?firstBlock ; v:annotatedInTaxa ?annotatedInTaxa .
  OPTIONAL { ?metabolite v:smiles ?smiles }
  FILTER NOT EXISTS { ?metabolite v:wikidata ?item }
}`;

const STEREOISOMERS_QUERY = `${PREFIXES}
SELECT ?firstBlock ?item ?inchikey ?label
WHERE {
  ?structure v:inchikeyFirstBlock ?firstBlock ; v:stereoisomer ?item .
  ?item v:inchikey ?inchikey .
  OPTIONAL { ?item rdfs:label ?label }
}`;

const reportsQuery = (structure) => `${PREFIXES}
SELECT ?taxon ?item WHERE { ?report a v:Report ; v:structure <${structure}> ; v:taxon ?taxon ; v:wikidata ?item } ORDER BY ?item`;

const SHOWN_STEREOISOMERS = 3;
const SPECTRA_FILE = "spectra.json";
const READ_MILLISECONDS = 20000;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const AXIS_CAPTION_WIDTH = 40;
const state = {
  graph: undefined,
  taxa: [],
  observations: [],
  curation: [],
  stereoisomers: new Map(),
  read: new Map(),
  enpkgTaxa: 0,
  selected: undefined,
  examples: undefined,
};
const element = (id) => document.getElementById(id);
const slug = (taxon) => taxon.split("/").pop();
const showHypotheses = () => element("show-hypotheses").checked;
const mostTaxa = () => spreadCeiling(Number(element("spread").value));

/** Run a SELECT and return plain objects, numbers for numeric literals. */
function select(query) {
  return state.graph.query(query).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([name, term]) => {
        const value = term.toJS();
        return [name, typeof value === "bigint" ? Number(value) : value];
      }),
    ),
  );
}

function node(tag, attributes = {}, children = []) {
  const created = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "text") created.textContent = value;
    else created.setAttribute(name, value);
  }
  created.append(...children);
  return created;
}

const hypothesisTag = (title) => node("span", { class: "tag hypothesis", title, text: HYPOTHESIS });

function svgNode(name, attributes, children) {
  const created = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) created.setAttribute(attribute, value);
  created.append(...children);
  return created;
}

/**
 * Read JSON once per URL, giving up after `READ_MILLISECONDS`. A failed read is forgotten,
 * so that asking again tries again.
 */
function readOnce(url) {
  if (!state.read.has(url)) {
    const reading = fetch(url, { signal: AbortSignal.timeout(READ_MILLISECONDS) }).then((response) => {
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return response.json();
    });
    state.read.set(url, reading);
    reading.catch(() => state.read.delete(url));
  }
  return state.read.get(url);
}

/**
 * Images load only once they near the viewport, a few at a time, and a failed one is tried
 * again. The depiction API answers 502 when a whole view asks for its drawings at once.
 * An image that still fails leaves a button to try again.
 */
const images = { waiting: [], loading: 0 };
const nearViewport = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      nearViewport.unobserve(entry.target);
      images.waiting.push(entry.target);
    }
    loadWaitingImages();
  },
  { rootMargin: "300px" },
);

function loadWaitingImages() {
  while (images.loading < IMAGE_CONCURRENCY && images.waiting.length > 0) {
    const image = images.waiting.shift();
    if (!image.isConnected) continue;
    images.loading += 1;
    loadImage(image, 1);
  }
}

function loadImage(image, attempt) {
  const finished = () => {
    images.loading -= 1;
    loadWaitingImages();
  };
  image.onload = finished;
  image.onerror = () => {
    if (attempt < IMAGE_ATTEMPTS && image.isConnected) {
      setTimeout(() => loadImage(image, attempt + 1), RETRY_MILLISECONDS * attempt);
      return;
    }
    const again = node("button", { type: "button", text: "Try again" });
    const notice = node("p", { class: "no-drawing" }, ["The image service did not answer. ", again]);
    again.addEventListener("click", () => {
      notice.replaceWith(image);
      nearViewport.observe(image);
    });
    image.replaceWith(notice);
    finished();
  };
  image.removeAttribute("src");
  image.src = image.dataset.source;
}

function queuedImage(source, attributes) {
  const image = node("img", { "data-source": source, ...attributes });
  nearViewport.observe(image);
  return image;
}

/** The small external link to a Wikidata item that sits beside a name. */
function wikidataLink(item, title) {
  const link = node("a", { class: "wikidata", href: item, target: "_blank", rel: "noopener", title, "aria-label": title });
  link.innerHTML = WIKIDATA_ICON;
  return link;
}

/** A small external link that opens a molecule or a taxon in one of the two source graphs. */
function sourceLink(label, href, title) {
  return node("a", { class: "source", href, target: "_blank", rel: "noopener", title, text: `${label} ↗` });
}

/** The link to a Wikidata item of the same skeleton, named by its label, which a long systematic name may cut. */
function stereoisomerLink(item) {
  const link = sourceLink(item.label, item.iri, `${item.label}, ${item.iri.split("/").pop()}, InChIKey ${item.inchikey}`);
  link.classList.add("item");
  return link;
}

/** The Wikidata link of a metabolite and its note, empty when Wikidata holds no item for it. */
function metaboliteWikidata(metabolite) {
  if (!metabolite.wikidata) return [];
  if (metabolite.wikidataMatch !== "neutral form") return [" ", wikidataLink(metabolite.wikidata, `${metabolite.name} in Wikidata`)];
  return [
    " ",
    wikidataLink(metabolite.wikidata, `Neutral form of ${metabolite.name} in Wikidata. PlantMetWiki records a charged form.`),
    " ",
    node("span", { class: "form", text: "neutral form" }),
  ];
}

/**
 * What is offered for a metabolite Wikidata does not hold, by its state from `curationOf`.
 * Where Wikidata holds the skeleton, its items are named, since one of them is often the
 * compound itself. Otherwise a structure without added or removed proton goes to the LOTUS
 * Explorer as it is, and a charged form is left to the curator, who mints the neutral compound.
 */
function missingFromWikidata(metabolite, firstBlock) {
  const held = state.stereoisomers.get(firstBlock) ?? [];
  const needed = curationOf(metabolite, held);
  if (!needed) return [];
  const others = sourceLink(
    needed === "check" && held.length > SHOWN_STEREOISOMERS ? `${held.length - SHOWN_STEREOISOMERS} more` : "search Wikidata",
    wikidataSkeletonUrl(firstBlock),
    "Search Wikidata now for the items with the same connectivity.",
  );
  if (needed === "check") {
    return [
      " ",
      node("span", { class: "form", text: "same skeleton in Wikidata, check the stereochemistry" }),
      ...held.slice(0, SHOWN_STEREOISOMERS).flatMap((item) => [" ", stereoisomerLink(item)]),
      ...(held.length > SHOWN_STEREOISOMERS ? [" ", others] : []),
    ];
  }
  if (needed === "mint") {
    return [
      " ",
      sourceLink(
        "mint in Wikidata",
        lotusCurationUrl(metabolite),
        "Wikidata holds no item with this InChIKey. Opens the LOTUS Explorer with this compound queued. Press Generate QuickStatements there. It checks Wikidata again and writes the statements that create the compound.",
      ),
      " ",
      others,
    ];
  }
  const why = needed === "charged" ? "charged form, not in Wikidata" : "no SMILES recorded, not in Wikidata";
  return [" ", node("span", { class: "form", text: why }), " ", others];
}

/** The mark a card puts beside a metabolite Wikidata does not hold under its InChIKey. */
function curationMark(metabolite, firstBlock) {
  if (metabolite.wikidata) return [];
  const mark = state.stereoisomers.has(firstBlock)
    ? { text: "to check", title: "Wikidata holds this skeleton under another stereochemistry. The compound page names the items." }
    : { text: "to curate", title: "Wikidata holds no item of this skeleton. The compound page says what can be done." };
  return [" ", node("span", { class: "tag curate", ...mark })];
}

/** The name of a metabolite, opening the page of its structure, with its Wikidata link beside it. */
function metaboliteLine(metabolite, firstBlock) {
  return node("li", {}, [
    node("a", { href: `#structure=${firstBlock}`, text: metabolite.name }),
    ...metaboliteWikidata(metabolite),
    ...curationMark(metabolite, firstBlock),
  ]);
}

/** Three stars, one per line of evidence in the order of `evidenceOf`, filled when the line is met. */
function evidenceStars(evidence, context = "") {
  const summary = `${context}${evidence.stars} of ${evidence.lines.length} lines of evidence. ${evidence.lines.map((line) => line.text).join(". ")}.`;
  return node(
    "span",
    { class: "evidence", role: "img", title: summary, "aria-label": summary },
    evidence.lines.map((line) => node("span", { class: line.met ? "met" : "unmet", text: "★" })),
  );
}

/** In how many ENPKG plants a structure is annotated, the measure the widespread structures are hidden on. */
function spreadLine(annotatedInTaxa, extra = []) {
  return node(
    "p",
    {
      class: "spread",
      title: "Number of ENPKG plants with a feature annotated as this structure. A structure annotated in most plants says little about a pathway.",
    },
    [
      annotatedInTaxa > 0
        ? `annotated in ${annotatedInTaxa.toLocaleString("en-US")} of ${state.enpkgTaxa.toLocaleString("en-US")} ENPKG plants`
        : "annotated in no ENPKG plant",
      ...extra,
    ],
  );
}

function featuresButton(taxon, structure, count) {
  const button = node("button", {
    type: "button",
    class: "badge",
    title: "Show the LC-MS features and their spectra",
    text: `${count} feature${count > 1 ? "s" : ""}`,
  });
  button.addEventListener("click", () => showFeatures(taxon, structure));
  return button;
}

/**
 * A card of one structure, with the stars of `evidence`. `taxon` is set in a taxon view, where
 * the feature count opens the features.
 */
function structureCard(structure, { taxon, evidence, extra = [] }) {
  const drawing = structure.smiles
    ? queuedImage(depictionUrl(structure.smiles, STRUCTURE_SIZE), {
        alt: `Structure of ${structure.metabolites[0].name}`,
        width: STRUCTURE_SIZE,
        height: STRUCTURE_SIZE,
      })
    : node("p", { class: "no-drawing", text: "No SMILES recorded" });
  let badge = node("span", { class: "badge muted", text: "not annotated" });
  if (structure.features > 0) {
    badge = taxon
      ? featuresButton(taxon, structure, structure.features)
      : node("span", { class: "badge", text: `${structure.features} feature${structure.features > 1 ? "s" : ""}` });
  }
  return node("article", { class: structure.features > 0 ? "card annotated" : "card" }, [
    node("div", { class: "drawing" }, [drawing]),
    node("ul", { class: "names" }, structure.metabolites.map((metabolite) => metaboliteLine(metabolite, structure.firstBlock))),
    node("p", { class: "key", text: structure.firstBlock }),
    node("p", { class: "support" }, [badge, evidence]),
    spreadLine(structure.annotatedInTaxa),
    ...extra,
  ]);
}

function annotationLine(annotation) {
  const tied = annotation.candidates > 1 ? [`tied with ${annotation.candidates - 1} other candidate${annotation.candidates > 2 ? "s" : ""}`] : [];
  return node("li", {}, [
    node("strong", { text: annotation.tool }),
    ` ${[...annotation.adducts, ...annotation.scores.map((score) => `${score.label} ${score.value}`), ...tied].join(" · ")}`,
  ]);
}

/**
 * The SVG of a spectrum from the geometry `spectrumDrawing` gives. A tick too close to the
 * right end keeps its mark and gives up its number to the m/z caption.
 */
function spectrumSvg(drawing, description) {
  const { plot, axis } = drawing;
  const scale = drawing.height - 12;
  return svgNode("svg", { viewBox: `0 0 ${drawing.width} ${drawing.height}`, role: "img", "aria-label": description }, [
    svgNode("line", { class: "axis", x1: plot.left, x2: plot.right, y1: axis, y2: axis }, []),
    ...drawing.ticks.flatMap((tick) => [
      svgNode("line", { class: "axis", x1: tick.x, x2: tick.x, y1: scale - 14, y2: scale - 10 }, []),
      ...(tick.x > plot.right - AXIS_CAPTION_WIDTH ? [] : [svgNode("text", { class: "tick", x: tick.x, y: scale, "text-anchor": "middle" }, [tick.label])]),
    ]),
    svgNode("text", { class: "tick", x: plot.right, y: scale, "text-anchor": "end" }, ["m/z"]),
    ...drawing.sticks.map((stick) =>
      svgNode("line", { class: `stick${stick.reference ? " reference" : ""}${stick.matched ? " matched" : ""}`, x1: stick.x, x2: stick.x, y1: axis, y2: stick.tip }, [
        svgNode("title", {}, [`m/z ${stick.mz.toFixed(4)}, ${stick.percent.toFixed(1)} % of the base peak`]),
      ]),
    ),
    ...drawing.sticks
      .filter((stick) => stick.label)
      .map((stick) => svgNode("text", { class: "peak", x: stick.x, y: stick.reference ? stick.tip + 11 : stick.tip - 4, "text-anchor": "middle" }, [stick.label])),
  ]);
}

/**
 * The drawing of the spectrum of a feature, from the peaks of `spectra.json`. With a
 * reference, MassBank is asked for its record and the two are drawn as a mirror plot.
 * When MassBank does not answer, the spectrum is drawn alone with a button to ask again.
 */
function spectrumFigure(feature) {
  const figure = node("div", { class: "spectrum" });
  const retry = (message) => {
    const again = node("button", { type: "button", text: "Try again" });
    again.addEventListener("click", draw);
    return node("p", { class: "no-drawing" }, [message, " ", again]);
  };
  const draw = async () => {
    figure.replaceChildren(node("p", { class: "no-drawing", text: "Drawing the spectrum…" }));
    let peaks;
    try {
      peaks = (await readOnce(SPECTRA_FILE))[feature.usi];
    } catch {
      figure.replaceChildren(retry("The spectra could not be loaded."));
      return;
    }
    if (!peaks) {
      figure.replaceChildren(node("p", { class: "no-drawing", text: "ENPKG holds no fragmentation spectrum for this feature." }));
      return;
    }
    const { reference, precursorMz } = feature;
    let referencePeaks;
    const notices = [];
    if (reference) {
      try {
        referencePeaks = massbankPeaks(await readOnce(massbankRecordUrl(reference.usi)));
      } catch {
        notices.push(retry("MassBank did not answer, so the reference is not drawn."));
      }
    }
    const description = referencePeaks ? `Mirror plot of ${feature.usi} above ${reference.usi}` : `Fragmentation spectrum ${feature.usi}`;
    figure.replaceChildren(spectrumSvg(spectrumDrawing({ peaks, referencePeaks, precursorMz }), description), ...notices);
  };
  draw();
  return figure;
}

/** The spectrum of a feature, mirrored against its MassBank reference when it has one. */
function spectrumOf(feature) {
  const links = (spectrumPage) =>
    node("p", { class: "links" }, [
      node("a", { href: spectrumPage, target: "_blank", rel: "noopener", text: "Spectrum in GNPS2" }),
      " · ",
      node("a", { href: lcmsDashboardUrl(feature), target: "_blank", rel: "noopener", text: "LC-MS file in the GNPS2 dashboard, on this ion" }),
    ]);
  if (!feature.reference) {
    return [
      spectrumFigure(feature),
      node("p", { class: "caption", text: "MassBank holds no reference spectrum of this structure for this ion." }),
      links(spectrumPageUrl(feature.usi)),
    ];
  }
  const { reference } = feature;
  return [
    spectrumFigure(feature),
    node("p", { class: "caption" }, [
      "Below the axis, the most similar MassBank reference, ",
      node("a", { href: reference.page, target: "_blank", rel: "noopener", text: reference.title }),
      `. Cosine ${reference.cosine.toFixed(2)} on ${reference.matchedPeaks} shared fragment${reference.matchedPeaks === 1 ? "" : "s"}, precursor region left out. Fragments found in both within 0.1 m/z are drawn in colour.`,
    ]),
    links(mirrorPageUrl(feature.usi, reference.usi)),
  ];
}

function showFeatures(taxon, structure) {
  const observation = `${BASE}observation/${slug(taxon.iri)}/${structure.firstBlock}`;
  const features = featuresOf(
    select(featuresQuery(observation)),
    select(annotationsQuery(observation)),
    select(comparisonsQuery(observation, `${BASE}structure/${structure.firstBlock}`)),
  );
  const names = structure.metabolites.map((metabolite) => metabolite.name).join(" / ");
  const close = node("button", { type: "button", class: "close", text: "Close" });
  close.addEventListener("click", () => element("features").close());
  element("features").replaceChildren(
    close,
    node("h2", { text: `${names} in ${taxon.name}` }),
    node("p", {
      class: "lead",
      text: `${features.length} LC-MS feature${features.length > 1 ? "s" : ""} of ENPKG annotated as this structure by SIRIUS or ISDB. The annotation is computational and ignores stereochemistry. COSMIC and ZODIAC run from 0 to 1. The ISDB spectral score is a cosine against an in-silico spectrum, and 0 means a match on the mass alone. Spectra are drawn from the peaks ENPKG holds, with the base peak at full height.`,
    }),
    ...features.map((feature) =>
      node("section", { class: "feature" }, [
        node("h3", {
          text: [
            feature.sample,
            feature.organ,
            `${feature.ionization} mode`,
            `m/z ${feature.precursorMz.toFixed(4)}`,
            `${feature.retentionTime.toFixed(2)} min`,
          ]
            .filter(Boolean)
            .join(" · "),
        }),
        node("ul", { class: "annotations" }, feature.annotations.map(annotationLine)),
        ...spectrumOf(feature),
        node("p", { class: "key", text: feature.usi }),
      ]),
    ),
  );
  element("features").showModal();
}

function renderTaxa() {
  const filter = element("taxon-filter").value.trim().toLowerCase();
  const onlyAnnotated = element("only-with-hits").checked;
  const visible = state.taxa.filter((taxon) => {
    if (!taxon.species && !showHypotheses()) return false;
    const annotated = (taxon.species?.annotatedStructures ?? 0) + (showHypotheses() ? (taxon.genus?.annotatedStructures ?? 0) : 0);
    return taxon.name.toLowerCase().includes(filter) && (!onlyAnnotated || annotated > 0);
  });
  const group = (heading, taxa) =>
    taxa.length === 0
      ? []
      : [
          node("li", { class: "group" }, [node("span", {}, heading), node("span", { class: "count", text: taxa.length })]),
          ...taxa.map((taxon) => {
            const counts = taxon.species ?? taxon.genus;
            return node("li", {}, [
              node("a", { href: `#taxon=${slug(taxon.iri)}`, class: taxon.iri === state.selected ? "selected" : "" }, [
                node("span", { class: "name", text: taxon.name }),
                node("span", { class: "count", text: `${counts.annotatedStructures} / ${counts.structures}` }),
              ]),
            ]);
          }),
        ];
  element("taxa").replaceChildren(
    ...group(["Same species in PlantMetWiki"], visible.filter((taxon) => taxon.species)),
    ...group(
      [hypothesisTag("Matched to PlantMetWiki through another species of the genus"), " Genus only"],
      visible.filter((taxon) => !taxon.species),
    ),
  );
}

function renderGallery() {
  const annotated = annotatedGallery(state.observations);
  const gallery = galleryView(annotated, { hypotheses: showHypotheses(), mostTaxa: mostTaxa() });
  const taxonOf = new Map(state.taxa.map((taxon) => [taxon.iri, taxon]));
  const foundIn = (structure) => {
    const row = (taxon) =>
      node("li", {}, [
        node("a", { href: `#taxon=${slug(taxon.iri)}`, title: taxon.name, text: taxon.name }),
        featuresButton(taxonOf.get(taxon.iri), structure, taxon.features),
      ]);
    const sameSpecies = structure.taxa.filter((taxon) => taxon.level === "species");
    const sameGenus = structure.taxa.filter((taxon) => taxon.level === "genus");
    const divider = node("li", { class: "divider" }, [
      hypothesisTag("In a pathway of another species of the genus"),
      " related species",
    ]);
    return node("ul", { class: "found-in" }, [...sameSpecies.map(row), ...(sameGenus.length > 0 ? [divider, ...sameGenus.map(row)] : [])]);
  };
  element("view").replaceChildren(
    node("h2", { text: "Pathway metabolites annotated in ENPKG" }),
    node("p", {
      class: "lead",
      text: `${gallery.length} of the ${annotated.length} structures of PlantMetWiki pathways annotated in ENPKG extracts. The best supported come first, and the stars of a card are those of its best supported plant. A plant under ${HYPOTHESIS} holds the structure in a pathway PlantMetWiki records for another species of the genus. Click a feature count to see the spectra, or pick a plant on the left.`,
    }),
    node(
      "div",
      { class: "cards" },
      gallery.map((structure) =>
        structureCard(structure, {
          evidence: evidenceStars(structure.best.evidence, `In ${structure.best.taxon.name}, its best supported plant. `),
          extra: [foundIn(structure)],
        }),
      ),
    ),
  );
}

/** The fold-out holding the description of a pathway, read from the graph when first opened. */
function aboutPathway(pathway) {
  const about = node("details", { class: "about" }, [node("summary", { text: "About this pathway" })]);
  about.addEventListener(
    "toggle",
    () => {
      const [found] = select(descriptionQuery(pathway.iri));
      about.append(
        node(
          "p",
          {},
          found
            ? descriptionParts(found.description).map((part) =>
                part.href ? node("a", { href: part.href, target: "_blank", rel: "noopener", text: part.text }) : part.text,
              )
            : ["PlantMetWiki records no description for this pathway."],
        ),
      );
    },
    { once: true },
  );
  return about;
}

function pathwaySection(pathway, taxon) {
  return node("section", {}, [
    node("h4", {}, [node("a", { href: pathway.iri, text: pathway.title })]),
    aboutPathway(pathway),
    node(
      "div",
      { class: "cards" },
      pathway.structures.map((structure) => structureCard(structure, { taxon, evidence: evidenceStars(evidenceOf(structure)) })),
    ),
  ]);
}

function renderCompound(firstBlock) {
  const back = node("p", { class: "back" }, [node("a", { href: "#", text: "← All annotated structures" })]);
  const compound = compoundOf(select(compoundQuery(`${BASE}structure/${firstBlock}`)));
  if (!compound) {
    element("view").replaceChildren(back, node("p", { class: "lead", text: `The graph holds no structure ${firstBlock}.` }));
    return;
  }
  const structure = { firstBlock, metabolites: compound.metabolites };
  const taxonOf = new Map(state.taxa.map((taxon) => [taxon.iri, taxon]));
  const reportedOn = new Map();
  for (const report of select(reportsQuery(`${BASE}structure/${firstBlock}`))) {
    if (!reportedOn.has(report.taxon)) reportedOn.set(report.taxon, report.item);
  }
  const [observed] = annotatedGallery(state.observations.filter((row) => row.firstBlock === firstBlock));
  const plants = (observed?.taxa ?? []).filter((taxon) => showHypotheses() || taxon.level === "species");
  const drawing = compound.smiles
    ? queuedImage(depictionUrl(compound.smiles, STRUCTURE_SIZE), {
        alt: `Structure of ${compound.metabolites[0].name}`,
        width: STRUCTURE_SIZE,
        height: STRUCTURE_SIZE,
      })
    : node("p", { class: "no-drawing", text: "No SMILES recorded" });
  element("view").replaceChildren(
    back,
    node("div", { class: "compound" }, [
      node("div", { class: "drawing" }, [drawing]),
      node("div", {}, [
        node(
          "ul",
          { class: "names title" },
          compound.metabolites.map((metabolite) =>
            node("li", {}, [
              node("span", { text: metabolite.name }),
              ...metaboliteWikidata(metabolite),
              ...missingFromWikidata(metabolite, firstBlock),
              " ",
              sourceLink("PlantMetWiki", plantmetwikiMetaboliteUrl(metabolite.inchikey), `The pathways of ${metabolite.name} in the PlantMetWiki endpoint`),
              node("span", { class: "key", text: metabolite.inchikey }),
            ]),
          ),
        ),
        node("p", {
          class: "lead",
          text: `One structure without stereochemistry, in ${compound.pathways.length} PlantMetWiki pathway${compound.pathways.length > 1 ? "s" : ""}, annotated in ${plants.length} of the plants shared with PlantMetWiki.`,
        }),
        spreadLine(compound.annotatedInTaxa, [
          " ",
          sourceLink("ENPKG", enpkgStructureUrl(firstBlock), "This structure in the ENPKG graph, where annotations point to it"),
        ]),
      ]),
    ]),
    node("h3", { text: "Annotated in these ENPKG plants" }),
    node("p", {
      class: "legend",
      text: `Plants of ENPKG with a feature annotated as this structure in their extracts. ${HYPOTHESIS} marks a plant for which PlantMetWiki holds the structure in a pathway of another species of the genus only.`,
    }),
    plants.length === 0
      ? node("p", { class: "legend", text: "No ENPKG extract of the matched plants carries a feature annotated as this structure." })
      : node(
          "ul",
          { class: "plants" },
          plants.map((taxon) =>
            node("li", {}, [
              node("a", { href: `#taxon=${slug(taxon.iri)}`, text: taxon.name }),
              ...(taxon.level === "genus" ? [hypothesisTag("In a pathway of another species of the genus")] : []),
              ...(reportedOn.has(taxon.iri)
                ? [
                    sourceLink(
                      "literature",
                      foundInTaxonUrl(reportedOn.get(taxon.iri)),
                      "The found in taxon statements of the Wikidata item, with their references",
                    ),
                  ]
                : []),
              evidenceStars(evidenceOf(taxon)),
              featuresButton(taxonOf.get(taxon.iri), structure, taxon.features),
            ]),
          ),
        ),
    node("h3", { text: "PlantMetWiki pathways holding it" }),
    node("p", {
      class: "legend",
      text: "The taxa named under a pathway are those of PlantMetWiki, which records a gene or protein of the pathway for them. Only the taxa matched to an ENPKG plant, as the same species or through the genus, are listed. Each name opens its pathways in the PlantMetWiki endpoint.",
    }),
    ...compound.pathways.map((pathway) =>
      node("section", { class: "pathway" }, [
        node("h4", {}, [node("a", { href: pathway.iri, text: pathway.title })]),
        node("p", { class: "legend" }, [
          "Recorded by PlantMetWiki for ",
          ...pathway.recordedFor.flatMap((taxon, index) => [
            index > 0 ? ", " : "",
            node("a", { href: plantmetwikiTaxonUrl(taxon.iri), target: "_blank", rel: "noopener", text: taxon.name }),
          ]),
        ]),
        aboutPathway(pathway),
      ]),
    ),
  );
}

/** A cell of a query result, an IRI as a link to its dashboard page when it has one. */
function resultCell(term) {
  if (term === undefined) return node("td");
  if (term.kind !== "iri") return node("td", { text: term.value });
  const page = pageOf(term.value);
  const label = term.value.startsWith(BASE) ? term.value.slice(BASE.length) : term.value;
  return node("td", {}, [node("a", page ? { href: page, text: label } : { href: term.value, target: "_blank", rel: "noopener", text: label })]);
}

function runQuery(text, status, output) {
  const started = performance.now();
  let rows;
  try {
    rows = state.graph.query(text);
  } catch (error) {
    status.textContent = "";
    output.replaceChildren(node("p", { class: "error", text: String(error?.message ?? error) }));
    return;
  }
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const shown = rows.slice(0, SHOWN_ROWS);
  status.textContent =
    `${rows.length.toLocaleString("en-US")} row${rows.length === 1 ? "" : "s"} in ${Math.round(performance.now() - started)} ms` +
    (rows.length > shown.length ? `, the first ${SHOWN_ROWS} shown` : "");
  output.replaceChildren(
    node("table", {}, [
      node("thead", {}, [node("tr", {}, columns.map((column) => node("th", { text: column })))]),
      node("tbody", {}, shown.map((row) => node("tr", {}, columns.map((column) => resultCell(row[column]))))),
    ]),
  );
}

/** The page listing every metabolite Wikidata does not hold, those annotated in a plant first. */
function renderCuration() {
  const annotated = state.curation.filter((entry) => entry.plants.length > 0);
  const absent = state.curation.filter((entry) => entry.state !== "check");
  const onlyAnnotated = node("input", { type: "checkbox", id: "curation-annotated" });
  onlyAnnotated.checked = true;
  const onlyAbsent = node("input", { type: "checkbox", id: "curation-absent" });
  const shown = node("span", { class: "legend" });
  const body = node("tbody");
  const line = (entry) =>
    node("tr", {}, [
      node("td", {}, [node("a", { href: `#structure=${entry.firstBlock}`, text: entry.name })]),
      node("td", { class: "key", text: entry.inchikey }),
      node(
        "td",
        {},
        entry.plants.length === 0
          ? ["none"]
          : entry.plants.flatMap((plant, index) => [index > 0 ? ", " : "", node("a", { href: `#taxon=${slug(plant.iri)}`, text: plant.name })]),
      ),
      node("td", { class: "actions" }, missingFromWikidata(entry, entry.firstBlock)),
    ]);
  const draw = () => {
    const entries = state.curation.filter(
      (entry) => (!onlyAnnotated.checked || entry.plants.length > 0) && (!onlyAbsent.checked || entry.state !== "check"),
    );
    shown.textContent = `${entries.length} of ${state.curation.length} listed`;
    body.replaceChildren(...entries.map(line));
  };
  onlyAnnotated.addEventListener("change", draw);
  onlyAbsent.addEventListener("change", draw);
  element("view").replaceChildren(
    node("p", { class: "back" }, [node("a", { href: "#", text: "← All annotated structures" })]),
    node("h2", { text: "Metabolites to curate in Wikidata" }),
    node("p", {
      class: "lead",
      text: `Wikidata holds no item for ${state.curation.length} pathway metabolites, under their InChIKey or its neutral form. For ${state.curation.length - absent.length} of them it holds the same skeleton, often the compound itself drawn with another stereochemistry, and names it here. The other ${absent.length} are absent from Wikidata. ${annotated.length} are annotated in a plant shown here and come first.`,
    }),
    node("p", { class: "run-line" }, [
      node("label", { class: "toggle" }, [onlyAnnotated, " Annotated in a plant only"]),
      " ",
      node("label", { class: "toggle" }, [onlyAbsent, " Absent from Wikidata only"]),
      " ",
      shown,
    ]),
    node("div", { class: "results" }, [
      node("table", { class: "curation" }, [
        node("thead", {}, [node("tr", {}, ["Metabolite", "InChIKey", "Annotated in", "What can be done"].map((title) => node("th", { text: title })))]),
        body,
      ]),
    ]),
  );
  draw();
}

async function renderQuery() {
  state.examples ??= await (await fetch("query-examples.json")).json();
  const editor = node("textarea", { id: "sparql", spellcheck: "false", rows: "16", "aria-label": "SPARQL query" });
  const status = node("span", { class: "legend" });
  const output = node("div", { class: "results" });
  const run = node("button", { type: "button", class: "run", text: "Run" });
  const launch = () => runQuery(editor.value, status, output);
  run.addEventListener("click", launch);
  editor.addEventListener("keydown", (pressed) => {
    if (pressed.key === "Enter" && (pressed.ctrlKey || pressed.metaKey)) launch();
  });
  const examples = state.examples.map((example) => {
    const button = node("button", { type: "button", class: "example" }, [
      node("strong", { text: example.title }),
      node("span", { text: example.description }),
    ]);
    button.addEventListener("click", () => {
      editor.value = `${PREFIXES}\n${example.query}`;
      launch();
    });
    return node("li", {}, [button]);
  });
  element("view").replaceChildren(
    node("p", { class: "back" }, [node("a", { href: "#", text: "← All annotated structures" })]),
    node("h2", { text: "Query the graph" }),
    node("p", { class: "lead" }, [
      "The whole dashboard is one RDF graph, queried with SPARQL in this page. Pick an example, change it, and run it with the button or Ctrl+Enter. The terms are described in the ",
      node("a", { href: "vocab.ttl", text: "vocabulary" }),
      ".",
    ]),
    node("div", { class: "query" }, [
      node("ul", { class: "examples" }, examples),
      node("div", {}, [editor, node("p", { class: "run-line" }, [run, " ", status]), output]),
    ]),
  );
  examples[0].firstChild.click();
}

function renderTaxon(taxon) {
  const matches = matchesOf(select(taxonQuery(taxon.iri)));
  const onlyAnnotated = node("input", { type: "checkbox", id: "only-annotated" });
  onlyAnnotated.checked = (taxon.species?.annotatedStructures ?? 0) + (taxon.genus?.annotatedStructures ?? 0) > 0;
  const sections = node("div");
  const draw = () => {
    const shown = matches
      .filter((match) => showHypotheses() || match.level === "species")
      .map((match) => ({
        ...match,
        pathways: match.pathways
          .map((pathway) => ({
            ...pathway,
            structures: pathway.structures.filter(
              (structure) => (!onlyAnnotated.checked || structure.features > 0) && structure.annotatedInTaxa <= mostTaxa(),
            ),
          }))
          .filter((pathway) => pathway.structures.length > 0),
      }));
    sections.replaceChildren(
      ...shown.map((match) => {
        const source = node("a", {
          href: plantmetwikiTaxonUrl(match.plantmetwikiTaxon),
          target: "_blank",
          rel: "noopener",
          title: `The pathways of ${match.plantmetwikiName} in the PlantMetWiki endpoint`,
          text: `${match.plantmetwikiName} ↗`,
        });
        const heading =
          match.level === "species"
            ? node("h3", {}, ["Pathways PlantMetWiki records for this species, as ", source])
            : node("h3", {}, [hypothesisTag("Transferred from another species of the genus"), " Pathways PlantMetWiki records for ", source]);
        const note =
          match.level === "species"
            ? []
            : [
                node("p", {
                  class: "note",
                  text: `These pathways are established for ${match.plantmetwikiName}, another species of the genus. Their presence in ${taxon.name} is a hypothesis, even where a metabolite is annotated.`,
                }),
              ];
        const body =
          match.pathways.length > 0
            ? match.pathways.map((pathway) => pathwaySection(pathway, taxon))
            : [node("p", { class: "legend", text: "No structure of these pathways passes the filters. Untick the box above or move the slider on the left back." })];
        return node("section", { class: match.level === "species" ? "match" : "match hypothesis" }, [heading, ...note, ...body]);
      }),
    );
  };
  onlyAnnotated.addEventListener("change", draw);
  const counts = [];
  if (taxon.species) {
    counts.push(`${taxon.species.annotatedStructures} of ${taxon.species.structures} pathway structures of the species annotated. `);
  }
  if (taxon.genus && showHypotheses()) {
    counts.push(
      taxon.species
        ? `${taxon.genus.annotatedStructures} more among ${taxon.genus.structures} structures of pathways from other species of the genus. `
        : `PlantMetWiki holds no pathway for this species. ${taxon.genus.annotatedStructures} of ${taxon.genus.structures} structures of pathways from other species of the genus are annotated. `,
    );
  }
  element("view").replaceChildren(
    node("p", { class: "back" }, [node("a", { href: "#", text: "← All annotated structures" })]),
    node("h2", {}, [
      node("em", { text: taxon.name }),
      " ",
      wikidataLink(taxon.wikidata, `${taxon.name} in Wikidata`),
      " ",
      sourceLink("ENPKG", enpkgTaxonUrl(taxon.wikidata), `The raw materials of ${taxon.name} in the ENPKG graph`),
    ]),
    node("p", { class: "lead" }, [
      ...counts,
      `ENPKG holds ${taxon.annotatedFeatures.toLocaleString("en-US")} annotated features for this taxon.`,
    ]),
    node("label", { class: "toggle" }, [onlyAnnotated, " Annotated structures only"]),
    sections,
  );
  draw();
}

function route() {
  const wanted = new URLSearchParams(location.hash.slice(1));
  const taxon = state.taxa.find((candidate) => slug(candidate.iri) === wanted.get("taxon"));
  state.selected = taxon?.iri;
  element("report").href = issueUrl(location.href);
  renderTaxa();
  if (taxon) renderTaxon(taxon);
  else if (wanted.has("structure")) renderCompound(wanted.get("structure"));
  else if (wanted.has("query")) renderQuery();
  else if (wanted.has("curation")) renderCuration();
  else renderGallery();
}

function renderTotals() {
  const [{ structures }] = select(STRUCTURES_QUERY);
  const sameSpecies = state.taxa.filter((taxon) => taxon.species);
  const gallery = annotatedGallery(state.observations);
  const count = (level) => gallery.filter((structure) => structure.taxa.some((taxon) => taxon.level === level)).length;
  const withHits = (level) => state.taxa.filter((taxon) => (taxon[level]?.annotatedStructures ?? 0) > 0).length;
  const figure = (value, label, kind = "stat") =>
    node("div", { class: kind }, [node("strong", { text: value.toLocaleString("en-US") }), node("span", { text: label })]);
  element("totals").replaceChildren(
    figure(sameSpecies.length, "species in both graphs"),
    figure(state.taxa.length - sameSpecies.length, "more taxa through their genus"),
    figure(structures, "pathway structures"),
    figure(count("species"), `annotated in the same species, in ${withHits("species")} species`),
    figure(count("genus"), `annotated as genus-level hypotheses, in ${withHits("genus")} taxa`, "stat hypothesis"),
  );
}

/**
 * The day and night switch. Without a choice the page follows the system. A choice is kept in
 * the browser and applied by the page head before the first paint.
 */
function watchTheme() {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const night = () => (document.documentElement.dataset.theme || (system.matches ? "dark" : "light")) === "dark";
  const label = () => {
    const offer = night() ? "Switch to day colours" : "Switch to night colours";
    element("theme").textContent = night() ? "☀" : "☾";
    element("theme").title = offer;
    element("theme").setAttribute("aria-label", offer);
  };
  element("theme").addEventListener("click", () => {
    const chosen = night() ? "light" : "dark";
    document.documentElement.dataset.theme = chosen;
    localStorage.setItem("theme", chosen);
    label();
  });
  system.addEventListener("change", label);
  label();
}

async function start() {
  watchTheme();
  try {
    const response = await fetch("survey.rete");
    if (!response.ok) throw new Error(`survey.rete answered HTTP ${response.status}`);
    state.graph = await rete.open(new Uint8Array(await response.arrayBuffer()));
    state.observations = select(OBSERVATIONS_QUERY);
    state.taxa = taxaOf(select(COUNTS_QUERY), state.observations);
    [{ taxa: state.enpkgTaxa }] = select(ENPKG_TAXA_QUERY);
    state.stereoisomers = stereoisomersOf(select(STEREOISOMERS_QUERY));
    state.curation = curationList(select(CURATION_QUERY), state.observations, state.stereoisomers);
    element("curation-count").textContent = state.curation.length;
    renderTotals();
    element("taxon-filter").addEventListener("input", renderTaxa);
    element("only-with-hits").addEventListener("change", renderTaxa);
    element("show-hypotheses").addEventListener("change", route);
    const describeSpread = () => {
      element("spread-caption").textContent = spreadCaption(mostTaxa(), state.enpkgTaxa);
    };
    element("spread").max = SPREAD_POSITIONS - 1;
    element("spread").addEventListener("input", () => {
      describeSpread();
      route();
    });
    describeSpread();
    window.addEventListener("hashchange", () => {
      route();
      window.scrollTo(0, 0);
    });
    route();
  } catch (error) {
    element("view").replaceChildren(node("p", { class: "error", text: `The graph could not be loaded. ${error.message}` }));
  }
}

start();
