// Fichier → document affichable. Le format vient du contenu d'abord, du nom ensuite.
import { openZip } from './zip.js';
import { el } from './vue.js';

export const MAX_FILE = 200e6;
const MAX_TEXT = 5e6;
const extOf = (name) => /\.(\w+)$/.exec(name || '')?.[1].toLowerCase() || '';
const starts = (b, ...sig) => sig.every((x, i) => b[i] === x);

export function detect(name, bytes) {
  const ext = extOf(name);
  // « %PDF- » peut être précédé de quelques octets parasites.
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) return 'pdf';
  if (starts(bytes, 0x50, 0x4b)) return 'zip';
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) return 'ole';
  if (starts(bytes, 0x7b, 0x5c, 0x72, 0x74, 0x66)) return 'rtf'; // {\rtf
  if (/^[ct]sv$/.test(ext)) return 'csv';
  if (/^(txt|md|markdown|log)$/.test(ext)) return 'text';
  return '';
}

export function decodeText(bytes) {
  if (starts(bytes, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes);
  if (starts(bytes, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export const UNKNOWN = 'Ce format n’est pas encore pris en charge.';

// Rend { pdf: true } (affiché par pages/lecteur-pdf.js), { nodes, note }, ou { sheets, note } pour un tableur : note prévient de ce qui n'est pas affiché.
export async function openDocument(name, bytes) {
  if (!bytes.length) throw new Error('Ce fichier est vide.');
  if (bytes.length > MAX_FILE) throw new Error('Ce fichier dépasse 200 Mo.');
  switch (detect(name, bytes)) {
    case 'pdf': return { pdf: true };
    case 'zip': {
      const zip = await openZip(bytes);
      const mime = zip.has('mimetype') ? await zip.text('mimetype') : '';
      if (/opendocument\.text/.test(mime)) return (await import('./office/odt.js')).readOdt(zip);
      if (/opendocument\.spreadsheet/.test(mime)) return (await import('./office/sheet.js')).readOds(zip);
      if (zip.has('xl/workbook.xml')) return (await import('./office/sheet.js')).readXlsx(zip);
      if (zip.has('word/document.xml') || (await zip.text('[Content_Types].xml'))?.includes('wordprocessingml.document')) return (await import('./office/docx.js')).readDocx(zip);
      throw new Error(UNKNOWN);
    }
    case 'ole': throw new Error('Ce document est protégé par un mot de passe, ou trop ancien (.doc, .xls). Enregistre-le en .docx ou .xlsx pour le lire ici.');
    case 'rtf': return (await import('./office/rtf.js')).readRtf(bytes);
    case 'csv': return (await import('./office/sheet.js')).readCsv(decodeText(bytes), name);
    case 'text': {
      const long = bytes.length > MAX_TEXT;
      // Coupé à une fin de ligne : jamais au milieu d'un caractère.
      const cut = long ? bytes.lastIndexOf(10, MAX_TEXT) : -1;
      return { nodes: [el('pre', {}, [decodeText(cut > 0 ? bytes.subarray(0, cut) : long ? bytes.subarray(0, MAX_TEXT) : bytes)])], note: long ? 'Seuls les 5 premiers Mo sont affichés.' : '' };
    }
    default: throw new Error(UNKNOWN);
  }
}
