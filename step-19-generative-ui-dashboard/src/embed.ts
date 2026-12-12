export const EMBEDDING_DIMS = 1024;
export const SIMILARITY_THRESHOLD = 0.2;

/**
 * Deterministic 1,024-dim unit-normalized bag-of-tokens embedder for offline
 * unit tests and CI (`USE_TEST_EMBEDDER=1` or when `AI` binding is absent).
 */
export function deterministicEmbed(texts: string[]): number[][] {
  return texts.map((text) => {
    const vec = new Array<number>(EMBEDDING_DIMS).fill(0);
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    for (const token of tokens) {
      let h1 = 2166136261;
      let h2 = 16777619;
      for (let i = 0; i < token.length; i++) {
        const c = token.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
        h2 = Math.imul(h2 ^ (c + i), 2166136261) >>> 0;
      }
      vec[h1 % EMBEDDING_DIMS] += 1;
      vec[h2 % EMBEDDING_DIMS] += 0.5;
    }

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    if (norm === 0) return vec;
    return vec.map((v) => Number((v / norm).toFixed(6)));
  });
}

export async function embedTexts(
  texts: string[],
  env?: { AI?: Ai; USE_TEST_EMBEDDER?: string },
): Promise<number[][]> {
  if (texts.length === 0) return [];

  if (env?.USE_TEST_EMBEDDER === "1" || !env?.AI) {
    return deterministicEmbed(texts);
  }

  const response = (await env.AI.run("@cf/baai/bge-m3", {
    text: texts,
  })) as { data?: number[][] };

  const vectors = response?.data;
  if (!Array.isArray(vectors) || vectors.length !== texts.length) {
    throw new Error("Workers AI @cf/baai/bge-m3 returned unexpected shape.");
  }

  for (const vec of vectors) {
    if (
      !Array.isArray(vec) ||
      vec.length !== EMBEDDING_DIMS ||
      vec.some((n) => typeof n !== "number" || !Number.isFinite(n))
    ) {
      throw new Error(
        `Expected ${EMBEDDING_DIMS}-dim finite vector from @cf/baai/bge-m3, got ${vec?.length}.`,
      );
    }
  }

  return vectors;
}

export function toPgVector(vec: number[]): string {
  return `[${vec.join(",")}]`;
}
