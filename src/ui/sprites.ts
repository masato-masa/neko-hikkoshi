// 盤の部品の絵。ねこは cat-maze と同じ絵（PNG）、ほかはコード製の SVG。
// どれも 100x100 の中に描き、足もとが下寄り。
import catUrl from '../assets/cat.png';
import catHappyUrl from '../assets/cat-happy.png';

export { catHappyUrl, catUrl };

const svg = (cls: string, body: string): string =>
  `<svg class="spr ${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">${body}</svg>`;

/** ねこ（顔の絵。cat-maze と同じ）。 */
export const catArt = (): string => `<img class="spr cat-img" src="${catUrl}" alt="" draggable="false" />`;

/** 段ボール箱。 */
export const boxArt = (): string =>
  svg(
    'box-art',
    `<ellipse cx="50" cy="90" rx="38" ry="6" fill="#5b3c2a" opacity=".22"/>
     <rect x="9" y="14" width="82" height="74" rx="9" fill="#c98f55"/>
     <rect x="9" y="14" width="82" height="22" rx="9" fill="#dca66c"/>
     <rect x="9" y="30" width="82" height="6" fill="#b87d45" opacity=".55"/>
     <rect x="42" y="14" width="16" height="40" rx="3" fill="#f0d9ae"/>
     <rect x="42" y="14" width="16" height="40" rx="3" fill="none" stroke="#d9bf8c" stroke-width="1.6"/>
     <path d="M17 52 H83 M17 66 H83" stroke="#b87d45" stroke-width="2.4" stroke-linecap="round" opacity=".5"/>
     <rect x="9" y="14" width="82" height="74" rx="9" fill="none" stroke="#a46d3b" stroke-width="3"/>`,
  );

/** 目印（箱を運ぶ先）。 */
export const markArt = (): string =>
  svg(
    'mark-art',
    `<rect x="12" y="12" width="76" height="76" rx="14" fill="#fde7e1"/>
     <rect x="16" y="16" width="68" height="68" rx="11" fill="none" stroke="#ef8f7c" stroke-width="4" stroke-dasharray="9 7" stroke-linecap="round"/>
     <g fill="#ef8f7c"><ellipse cx="50" cy="58" rx="12" ry="10"/><circle cx="34" cy="44" r="5.4"/><circle cx="46" cy="36" r="5.4"/><circle cx="58" cy="36" r="5.4"/><circle cx="68" cy="44" r="5.4"/></g>`,
  );
