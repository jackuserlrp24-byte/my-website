/**
 * PLUG-IN POINT: your patrol-card image renderer (the code that draws the card as a PNG).
 * It was not in the uploaded zip, so this is a stub. Return PNG bytes for the given patrol state.
 * Must be Workers-safe (e.g. satori + resvg-wasm, or @cf-wasm/og).
 */
export interface PatrolImageInput {
  title: string;
  date: string;
  time: string;
  description?: string | null;
  imageUrl?: string | null;
  attending: string[];
  unattending: string[];
}

export async function renderPatrolImage(_input: PatrolImageInput): Promise<Uint8Array> {
  throw new Error('renderPatrolImage is not implemented - plug your existing image generator in here.');
}
