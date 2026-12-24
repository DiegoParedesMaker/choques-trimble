"use strict";
// Código compartido por index.html (crear) y edificios.html (consultar).

// Subir a la vez aquí, en version.json y en el «comun.js?v=» de las dos páginas.
const VERSION = "8";

// GitHub Pages deja la página 10 minutos en caché: si hay una versión nueva, se recarga con otra dirección.
async function checkVersion() {
  $("status").dataset.version = VERSION;   // siempre visible, también en las capturas
  document.body.append(Object.assign(document.createElement("p"), { id: "version", textContent: `Versión ${VERSION}` }));
  try {
    const { version } = await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json();
    const url = new URL(location.href);
    if (version === VERSION || url.searchParams.get("v") === version) return true;
    url.searchParams.set("v", version);
    location.replace(url);
    return false;
  } catch { return true; }                 // sin esa comprobación, se sigue con la versión cargada
}

// Excepciones a la nomenclatura. Ampliar aquí si aparecen otras.
const DISCIPLINE = { E: "EST" };          // NNNN-E-… (código de una letra)
const BUILDING = { COM: "COMUNAL", T: "TORRE" };     // abreviaturas del edificio

const norm = s => s.normalize("NFC").toUpperCase().replace(/\s+/g, " ").trim();
const building = s => {
  const m = norm(s).match(/^(.*?)[ .]*0*(\d+)$/);
  return m ? `${BUILDING[m[1]] || m[1]} ${m[2]}`.trim() : norm(s);
};

function parse(file) {
  const base = norm(file).replace(/\.IFC$/, "");
  const std = base.match(/^[^_]+_([A-Z]{3})_([^_]+)(?:_(.+))?$/);
  if (std) return { code: std[1], building: building(std[2]), system: std[3] || "" };
  const alt = base.match(/^\d+-([A-Z])-(.+)$/);
  const token = alt && alt[2].split("-").find(t => {
    const m = t.match(/^([A-Z]+) ?\d+$/);
    return m && (BUILDING[m[1]] || Object.values(BUILDING).includes(m[1]));
  });
  return { code: (alt && DISCIPLINE[alt[1]]) || "", building: token ? building(token) : "", system: "" };
}

// La API publica «status» sin explicar sus valores. Se toman como terminados el 100 de su ejemplo y los de conjuntos con choques;
// como fallidos, los que siguen sin terminar 30 minutos después de creados.
const POLL = 5000, MAX_WAIT = 10 * 60000, STALE = 30 * 60000;
const finished = c => String(c.status) === "100" || c.count > 0 || existing.some(x => x.count > 0 && String(x.status) === String(c.status));
const failed = c => !finished(c) && Date.now() - Date.parse(c.createdOn) > STALE;
const sleep = ms => new Promise(done => setTimeout(done, ms));

function setBuilding(name) {
  const ours = norm(name).match(/^\S+ VS \S+ - ([^-]+?)(?: - .*)?$/);
  if (ours) return building(ours[1]);
  const tokens = norm(name).match(/\b(?!V\d)[A-Z]+ ?\d+\b/g);   // p. ej. «… T01 v1»
  return tokens ? building(tokens.at(-1)) : "Sin edificio en el nombre";
}

// Reglas de choques menores: cualquier elemento contra una losa o suelo de estructura (normalmente, pases de tubería),
// y los aparatos (cajas, luminarias, tomas…) contra un muro de estructura, porque van apoyados o incrustados en él.
// Lo que no se pueda identificar sigue como choque normal.
const MINOR = {
  discipline: "EST",
  types: /^IFCSLAB/,
  names: /(^|[^A-Z])(FLOOR|SUELO|LOSA|SLAB|ENTREPISO)/,
  never: /BEAM|COLUMN|WALL|FOOTING|PILE|STAIR|RAMP|MEMBER|REINFORC/,  // el nombre no basta para estos tipos
  wallTypes: /^IFCWALL/,
  wallNames: /(^|[^A-Z])(MURO|WALL|PANTALLA)/,
  wallNever: /BEAM|COLUMN|SLAB|FOOTING|PILE|STAIR|RAMP|MEMBER|REINFORC/
};
const DEVICE = {
  types: /^IFC(FLOWTERMINAL|LIGHTFIXTURE|LAMP|OUTLET|JUNCTIONBOX|SWITCHINGDEVICE|ELECTRICAPPLIANCE|ELECTRICDISTRIBUTION(BOARD|POINT)|SANITARYTERMINAL|WASTETERMINAL|AIRTERMINAL(?!BOX)|FIRESUPPRESSIONTERMINAL|COMMUNICATIONSAPPLIANCE|AUDIOVISUALAPPLIANCE|SENSOR|ALARM|DISTRIBUTIONCONTROLELEMENT)/,
  // Tipos genéricos: ahí caben cajas y también codos o válvulas, así que decide el nombre.
  generic: /^$|^IFC(BUILDINGELEMENTPROXY|FLOWFITTING|FLOWCONTROLLER|CABLECARRIERFITTING|CABLEFITTING|DISTRIBUTION(FLOW)?ELEMENT)/,
  names: /(^|[^A-Z])(CAJA|LUMINARIA|LAMPARA|APLIQUE|TOMA|INTERRUPTOR|TABLERO|DETECTOR|SENSOR|SIRENA|ROCIADOR|SPRINKLER|SANITARIO|LAVAMANOS|LAVAPLATOS|DUCHA|JUNCTION BOX|OUTLET BOX|LIGHTING|LIGHT FIXTURE|DOWNLIGHT|RECEPTACLE|SWITCH)/,
  never: /TUBERIA|TUBO|PIPE|CONDUIT|DUCTO|BANDEJA|CABLE TRAY|CODO|ELBOW|INSPECCION/
};
const isDevice = (type, name) => DEVICE.types.test(type) || (DEVICE.generic.test(type) && DEVICE.names.test(name) && !DEVICE.never.test(name));
const codesOf = set => norm(set.name).split(" VS ").map(s => s.match(/^\p{L}+/u)?.[0]);
const mayHaveMinor = set => set.count > 0 && codesOf(set).includes(MINOR.discipline);

function isMinor(set, item) {
  if (!mayHaveMinor(set)) return false;
  const plain = s => norm(s || "").normalize("NFD").replace(/\p{M}/gu, "");      // sin tildes: «Lámpara», «Tubería»
  const typeOf = n => plain(item[`elementType${n}`]), nameOf = n => plain(item[`elementName${n}`]);
  return [1, 2].some(n => {
    const version = item[`sourceId${n}`]?.versionId, type = typeOf(n), name = nameOf(n);
    const model = models.find(m => m.versionId === version || m.id === version);
    // En los conjuntos de esta extensión, el orden de los modelos es el del nombre.
    const byOrder = / VS \S+ - /.test(norm(set.name)) ? codesOf(set)[(set.models || []).indexOf(version)] : undefined;
    const code = (model && (model.code || parse(model.name).code)) || byOrder;
    if (code && code !== MINOR.discipline) return false;
    if (!code && codesOf(set).includes("ARQ")) return false;       // podría ser un suelo de acabados
    const is = (types, names, never) => types.test(type) || (code === MINOR.discipline && names.test(name) && !never.test(type));
    return is(MINOR.types, MINOR.names, MINOR.never)
      || (is(MINOR.wallTypes, MINOR.wallNames, MINOR.wallNever) && isDevice(typeOf(3 - n), nameOf(3 - n)));
  });
}

let itemCache = new Map();
function itemsOf(set) {
  if (!itemCache.has(set.id)) {
    const loading = api(`/clashsets/${encodeURIComponent(set.id)}/items`).then(items => (items || []).map(x => ({ ...x, minor: isMinor(set, x) })));
    loading.catch(() => itemCache.delete(set.id));
    itemCache.set(set.id, loading);
  }
  return itemCache.get(set.id);
}
const countMinor = async set => mayHaveMinor(set) ? (await itemsOf(set)).filter(x => x.minor).length : 0;

const $ = id => document.getElementById(id);
const say = (text, bad) => { $("status").textContent = text; $("status").className = bad ? "bad" : ""; };
let ws, project, token, apiBase, topicBase, existing = [], ready = false;

async function request(url, body, method = body ? "POST" : "GET") {
  const r = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body)
  });
  if (r.status === 401) throw new Error("Trimble no aceptó la sesión. Pulsa «Actualizar conjuntos» para pedir el acceso otra vez");
  if (!r.ok) throw new Error(`Trimble respondió ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function api(path, body, method) {
  const r = await request(apiBase + path, body, method);
  return r.status === 204 ? null : r.json();
}

async function findRegion() {
  apiBase = "https://app.connect.trimble.com/tc/api/2.0";
  const region = (await api("/regions")).find(r => r.location === project.location);
  if (!region) throw new Error(`No se reconoce la región del proyecto (${project.location})`);
  const origin = key => {
    const url = new URL(region[key]);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".connect.trimble.com")) throw new Error("Servidor de región inesperado");
    return url.origin;
  };
  apiBase = origin("tc-api") + "/tc/api/2.0";
  topicBase = `${origin("topic-api")}/bcf/2.1/projects/${encodeURIComponent(project.id)}/topics`;
}

async function loadSets() {
  itemCache = new Map();
  existing = await api("/clashsets?projectId=" + encodeURIComponent(project.id));
  render();
}

async function guarded(fn) { try { await fn(); } catch (e) { say(e.message, true); } }

// Trimble responde «pending» o «denied» por la misma vía que el token (JWT), también en el evento.
async function useToken(value) {
  if (value === "pending") return say("Autoriza el acceso cuando Trimble Connect lo pida.");
  if (value === "denied") throw new Error("Acceso denegado. Restablécelo en la configuración de la extensión.");
  if (!/^[^.\s]+\.[^.\s]+\.[^.\s]+$/.test(value)) throw new Error("Trimble Connect no entregó un acceso válido.");
  token = value;
  if (ready) return;
  await findRegion(); await loadSets();
  ready = true;
  onReady();                               // cada página define render() y onReady()
}

const requestAccess = async () => useToken(await ws.extension.requestPermission("accesstoken"));

async function connect() {
  ws = await TrimbleConnectWorkspace.connect(window.parent, (event, arg) => {
    if (event === "extension.accessToken") guarded(() => useToken(arg.data));
  }, 30000);
  project = await ws.project.getProject();
}
