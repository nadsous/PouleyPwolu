// Analyse et dessin d'un PDF hors de la page : si un fichier piégé boucle, pages/lecteur-pdf.js
// arrête ce worker et l'onglet reste utilisable. Un message à la fois, dans l'ordre.
import { Pdf } from './parse.js';
import { Painter, pageLinks } from './draw.js';

const MAX_AREA = 25e6; // pixels d'une page dessinée
let pdf = null;
let line = Promise.resolve();

const jobs = {
  async open({ bytes, password }) {
    pdf = await Pdf.open(bytes, password);
    return { pages: pdf.pages.map((p) => ({ w: p.width, h: p.height })), outline: await pdf.outline().catch(() => []) };
  },
  async draw({ page, scale }) {
    const p = pdf.pages[page];
    scale = Math.min(scale, Math.sqrt(MAX_AREA / (p.width * p.height)), 16000 / Math.max(p.width, p.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(p.width * scale)), Math.max(1, Math.round(p.height * scale)));
    const { items, missing } = await new Painter(pdf, canvas.getContext('2d')).page(p, scale);
    const links = await pageLinks(pdf, p).catch(() => []);
    const bitmap = canvas.transferToImageBitmap();
    return [{ bitmap, items, links, missing }, [bitmap]];
  },
  async text({ page }) { return { items: (await new Painter(pdf, null).page(pdf.pages[page], 1)).items }; },
};

onmessage = ({ data }) => {
  line = line.then(async () => {
    try {
      const out = await jobs[data.job](data);
      const [result, transfer] = Array.isArray(out) ? out : [out, []];
      postMessage({ id: data.id, result }, transfer);
    } catch (e) { postMessage({ id: data.id, error: { message: e.constructor === RangeError || e.constructor === TypeError ? 'Ce PDF n’a pas pu être lu.' : e.message, password: !!e.password, wrong: !!e.wrong } }); }
  });
};
