// Fonts bundled with the app (Google Fonts, SIL Open Font License: fonts/OFL-*.txt), all with Vietnamese letters.
// Embedded into the PDF (only the letters used) by pdfOps.js, so text stays selectable and looks the same
// everywhere. The files load only when used.
import beR from './fonts/BeVietnamPro-Regular.ttf?url';
import beB from './fonts/BeVietnamPro-Bold.ttf?url';
import roR from './fonts/Roboto-Regular.ttf?url';
import roB from './fonts/Roboto-Bold.ttf?url';
import moR from './fonts/Montserrat-Regular.ttf?url';
import moB from './fonts/Montserrat-Bold.ttf?url';
import nsR from './fonts/NotoSerif-Regular.ttf?url';
import nsB from './fonts/NotoSerif-Bold.ttf?url';
import loR from './fonts/Lora-Regular.ttf?url';
import loB from './fonts/Lora-Bold.ttf?url';
import jbR from './fonts/JetBrainsMono-Regular.ttf?url';
import jbB from './fonts/JetBrainsMono-Bold.ttf?url';

/** id -> { name, kind, files: [regular, bold] } */
export const FONTS = {
  roboto: { name: 'Roboto', kind: 'Không chân', files: [roR, roB] },
  bevietnam: { name: 'Be Vietnam Pro', kind: 'Không chân', files: [beR, beB] },
  montserrat: { name: 'Montserrat', kind: 'Không chân', files: [moR, moB] },
  notoserif: { name: 'Noto Serif', kind: 'Có chân', files: [nsR, nsB] },
  lora: { name: 'Lora', kind: 'Có chân', files: [loR, loB] },
  jetbrains: { name: 'JetBrains Mono', kind: 'Đơn cách', files: [jbR, jbB] },
};

/** The bytes of a font file (cached for the session). */
const bytes = {};
export const fontBytes = (id, bold) => {
  const url = (FONTS[id] || FONTS.roboto).files[bold ? 1 : 0];
  bytes[url] ||= fetch(url).then((r) => r.arrayBuffer());
  return bytes[url];
};

/** Makes the regular face usable in CSS as "pdfk-<id>" (to show each name in its font). */
const faces = {};
export function loadFace(id) {
  faces[id] ||= new FontFace(`pdfk-${id}`, `url(${FONTS[id].files[0]})`).load().then((f) => { document.fonts.add(f); return f; });
  return faces[id];
}
