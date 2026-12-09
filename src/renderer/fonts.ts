/**
 * The preset fonts, bundled with the app (never loaded from the network): Inter, IBM Plex Sans,
 * Newsreader, Fraunces and JetBrains Mono, Latin and Latin Extended subsets.
 *
 * Registered with the FontFace API under the plain family names the theme tokens use ('Inter', not
 * Fontsource's 'Inter Variable'). Variable files keep the design's in-between weights such as 650.
 */
import interItalic from '@fontsource-variable/inter/files/inter-latin-opsz-italic.woff2?url';
import interItalicExt from '@fontsource-variable/inter/files/inter-latin-ext-opsz-italic.woff2?url';
import inter from '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url';
import interExt from '@fontsource-variable/inter/files/inter-latin-ext-opsz-normal.woff2?url';
import newsreaderItalic from '@fontsource-variable/newsreader/files/newsreader-latin-opsz-italic.woff2?url';
import newsreaderItalicExt from '@fontsource-variable/newsreader/files/newsreader-latin-ext-opsz-italic.woff2?url';
import newsreader from '@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2?url';
import newsreaderExt from '@fontsource-variable/newsreader/files/newsreader-latin-ext-opsz-normal.woff2?url';
import fraunces from '@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2?url';
import frauncesExt from '@fontsource-variable/fraunces/files/fraunces-latin-ext-opsz-normal.woff2?url';
import monoItalic from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-italic.woff2?url';
import monoItalicExt from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-italic.woff2?url';
import mono from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url';
import monoExt from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2?url';
import plex400 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url';
import plex400Ext from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-400-normal.woff2?url';
import plex400Italic from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-italic.woff2?url';
import plex400ItalicExt from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-400-italic.woff2?url';
import plex500 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2?url';
import plex500Ext from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-500-normal.woff2?url';
import plex600 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2?url';
import plex600Ext from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-ext-600-normal.woff2?url';

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

interface Face {
  readonly family: string;
  readonly latin: string;
  readonly latinExt: string;
  readonly weight: string;
  readonly style?: 'italic';
}

const FACES: readonly Face[] = [
  { family: 'Inter', latin: inter, latinExt: interExt, weight: '100 900' },
  { family: 'Inter', latin: interItalic, latinExt: interItalicExt, weight: '100 900', style: 'italic' },
  { family: 'Newsreader', latin: newsreader, latinExt: newsreaderExt, weight: '200 800' },
  { family: 'Newsreader', latin: newsreaderItalic, latinExt: newsreaderItalicExt, weight: '200 800', style: 'italic' },
  { family: 'Fraunces', latin: fraunces, latinExt: frauncesExt, weight: '100 900' },
  { family: 'JetBrains Mono', latin: mono, latinExt: monoExt, weight: '100 800' },
  { family: 'JetBrains Mono', latin: monoItalic, latinExt: monoItalicExt, weight: '100 800', style: 'italic' },
  { family: 'IBM Plex Sans', latin: plex400, latinExt: plex400Ext, weight: '400' },
  { family: 'IBM Plex Sans', latin: plex400Italic, latinExt: plex400ItalicExt, weight: '400', style: 'italic' },
  { family: 'IBM Plex Sans', latin: plex500, latinExt: plex500Ext, weight: '500' },
  { family: 'IBM Plex Sans', latin: plex600, latinExt: plex600Ext, weight: '600' },
];

/** Register every face. Files are fetched lazily by the browser when text first needs them. */
export function registerFonts(): void {
  for (const f of FACES) {
    for (const [url, unicodeRange] of [
      [f.latin, LATIN],
      [f.latinExt, LATIN_EXT],
    ] as const) {
      const face = new FontFace(f.family, `url(${url}) format('woff2')`, {
        weight: f.weight,
        style: f.style ?? 'normal',
        unicodeRange,
        display: 'swap',
      });
      document.fonts.add(face);
    }
  }
}
