declare module "opentype.js" {
  export interface OpentypeBounds {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  export interface OpentypePath {
    toPathData(decimalPlaces?: number): string;
    getBoundingBox(): OpentypeBounds;
  }

  export interface OpentypeGlyph {
    index: number;
  }

  export interface OpentypeFont {
    getPath(
      text: string,
      x: number,
      y: number,
      fontSize: number,
      options?: { kerning?: boolean },
    ): OpentypePath;
    getAdvanceWidth(
      text: string,
      fontSize: number,
      options?: { kerning?: boolean },
    ): number;
    charToGlyph(char: string): OpentypeGlyph;
  }

  interface Opentype {
    parse(buffer: ArrayBuffer | Uint8Array, options?: Record<string, unknown>): OpentypeFont;
  }

  const opentype: Opentype;
  export default opentype;
}
