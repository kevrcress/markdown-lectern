import type Temml from 'temml';

/**
 * TeX to MathML with Temml, loaded the first time a document has a formula. MathML needs no fonts or styles of
 * its own, so it follows the theme, prints like text, and survives the sanitizer, which removes `style`.
 */
let loading: Promise<typeof Temml> | null = null;

/** Load Temml and return a synchronous renderer. It gives null for a formula Temml rejects. */
export async function loadMath(): Promise<(tex: string, display: boolean) => string | null> {
  let temml: typeof Temml;
  try {
    temml = await (loading ??= import('temml').then((m) => m.default));
  } catch (err) {
    loading = null;
    console.warn('[renderer-core] could not load the math renderer:', err);
    return () => null;
  }
  return (tex, display) => {
    try {
      const html = temml.renderToString(tex, {
        displayMode: display,
        throwOnError: true,
        trust: false,
        maxExpand: 1000,
        // A fresh object each time, so one formula's \gdef never changes another.
        macros: {},
      });
      // Colour comes as a style; MathML has an attribute for it.
      return html.replace(/ style="color:(#[0-9a-f]{3,8});?"/gi, ' mathcolor="$1"');
    } catch {
      return null;
    }
  };
}
