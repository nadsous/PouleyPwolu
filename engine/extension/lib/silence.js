// Un son inaudible en boucle : Firefox ne confie les touches multimédia du clavier qu'à une page
// qui joue du son, et les voix de Windows ne comptent pas. Un vrai silence est ignoré : c'est une
// onde à 20 Hz juste au-dessus de son seuil (−70 dB), qu'une oreille n'entend pas.
export function silence(seconds = 6) {
  const rate = 8000, size = rate * seconds * 2;
  const bytes = new Uint8Array(44 + size);
  const view = new DataView(bytes.buffer);
  const write = (at, text) => { for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i); };
  write(0, 'RIFF'); view.setUint32(4, 36 + size, true); write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, 'data'); view.setUint32(40, size, true);
  for (let n = 0; n < rate * seconds; n++) view.setInt16(44 + n * 2, Math.round(11 * Math.sin(2 * Math.PI * 20 * n / rate)), true);
  const audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
  audio.loop = true;
  audio.preload = 'auto';
  return audio;
}
