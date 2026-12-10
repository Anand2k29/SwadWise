export interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

export interface VisionEnv {
  AI?: WorkersAiBinding;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
}

export type VisionDraft = {
  productName: string | null;
  brand: string | null;
  packSize: string | null;
  ingredients: string[];
  allergens: string[];
  nutrition: {
    energy: number | null;
    sugar: number | null;
    satFat: number | null;
    sodium: number | null;
    fibre: number | null;
    protein: number | null;
  };
  rawText: string | null;
};

export type VisionExtractResult = {
  available: boolean;
  provider?: string;
  notice?: string;
  draft?: VisionDraft;
};

const LABEL_EXTRACTION_PROMPT = [
  'You are reading a packaged food label photo.',
  'Transcribe ONLY what is visibly printed on the label. NEVER guess or invent missing numbers or ingredients.',
  'Return strictly valid JSON matching this exact structure:',
  '{',
  '  "productName": string | null,',
  '  "brand": string | null,',
  '  "packSize": string | null,',
  '  "ingredients": string[],',
  '  "allergens": string[],',
  '  "energyKcalPer100g": number | null,',
  '  "sugarGPer100g": number | null,',
  '  "satFatGPer100g": number | null,',
  '  "sodiumMgPer100g": number | null,',
  '  "fibreGPer100g": number | null,',
  '  "proteinGPer100g": number | null,',
  '  "rawText": string | null',
  '}',
  'Rules:',
  '- Extract values per 100g or per 100ml if printed. If only per-serving values are visible without serving weight or if any value is blurry/missing, set that number to null.',
  '- If Salt (g) is given instead of Sodium (mg), convert Salt(g) * 400 to sodiumMgPer100g, otherwise null.',
  '- Split ingredients into clean individual strings in pack order.',
].join('\n');

const numOrNull = (x: unknown): number | null => {
  if (x === undefined || x === null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

function parseLooseJson(text: string): Record<string, unknown> {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('Model returned non-JSON response');
  }
  const slice = cleaned.slice(start, end + 1);
  return JSON.parse(slice) as Record<string, unknown>;
}

function runWithTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      }
    );
  });
}

function normalizeDraft(parsed: Record<string, unknown>): VisionDraft {
  return {
    productName: typeof parsed.productName === 'string' && parsed.productName.trim() ? parsed.productName.trim() : null,
    brand: typeof parsed.brand === 'string' && parsed.brand.trim() ? parsed.brand.trim() : null,
    packSize: typeof parsed.packSize === 'string' && parsed.packSize.trim() ? parsed.packSize.trim() : null,
    ingredients: Array.isArray(parsed.ingredients)
      ? parsed.ingredients.map((s) => String(s).trim()).filter(Boolean)
      : [],
    allergens: Array.isArray(parsed.allergens)
      ? parsed.allergens.map((s) => String(s).trim()).filter(Boolean)
      : [],
    nutrition: {
      energy: numOrNull(parsed.energyKcalPer100g),
      sugar: numOrNull(parsed.sugarGPer100g),
      satFat: numOrNull(parsed.satFatGPer100g),
      sodium: numOrNull(parsed.sodiumMgPer100g),
      fibre: numOrNull(parsed.fibreGPer100g),
      protein: numOrNull(parsed.proteinGPer100g),
    },
    rawText: typeof parsed.rawText === 'string' ? parsed.rawText : null,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = 10_000): Promise<Response> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(id);
  }
}

async function tryGemini(cleanB64: string, apiKey: string): Promise<VisionDraft | null> {
  try {
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: LABEL_EXTRACTION_PROMPT },
                { inlineData: { mimeType: 'image/jpeg', data: cleanB64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
          },
        }),
      },
      10_000
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
    if (text) return normalizeDraft(parseLooseJson(text));
  } catch {
    return null;
  }
  return null;
}

async function tryOpenAiCompatibleVision(
  endpoint: string,
  apiKey: string,
  model: string,
  dataUrl: string,
  extraHeaders?: Record<string, string>
): Promise<VisionDraft | null> {
  try {
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
          ...(extraHeaders || {}),
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 900,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: LABEL_EXTRACTION_PROMPT },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      },
      10_000
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = body.choices?.[0]?.message?.content;
    if (text) return normalizeDraft(parseLooseJson(text));
  } catch {
    return null;
  }
  return null;
}

async function tryWorkersAi(
  ai: WorkersAiBinding,
  dataUrl: string
): Promise<{ draft: VisionDraft | null; error?: string }> {
  const payload = {
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: LABEL_EXTRACTION_PROMPT },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
    max_tokens: 800,
  };

  let lastError = '';

  // Run fast 11B Llama 3.2 Vision first (proven 2-4s on labels), fallback to Mistral 24B only if Llama fails.
  for (const model of [
    '@cf/meta/llama-3.2-11b-vision-instruct',
    '@cf/mistralai/mistral-small-3.1-24b-instruct',
  ]) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = (await runWithTimeout(
          ai.run(model, payload),
          11_000,
          model.split('/').pop() || 'Workers AI'
        )) as { response?: unknown };
        const raw =
          typeof result?.response === 'string'
            ? result.response
            : JSON.stringify(result?.response ?? result);
        if (raw) {
          return { draft: normalizeDraft(parseLooseJson(raw)) };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = `${model.split('/').pop()}: ${msg}`;
        if (attempt === 0 && model.includes('llama-3.2') && /agree|license|5016|terms/i.test(msg)) {
          try {
            await ai.run(model, { prompt: 'agree' });
            continue;
          } catch {
            break;
          }
        }
        break;
      }
    }
  }

  return { draft: null, error: lastError || undefined };
}

export function getConfiguredProviders(env: VisionEnv): string[] {
  const list: string[] = [];
  if (env.GEMINI_API_KEY) list.push('Gemini Vision');
  if (env.GROQ_API_KEY) list.push('Groq Llama Vision');
  if (env.OPENROUTER_API_KEY) list.push('OpenRouter Vision');
  if (env.AI) list.push('Cloudflare Workers AI');
  return list;
}

/**
 * Tries configured free-tier Vision AI providers in order (Gemini -> Groq -> OpenRouter -> Workers AI)
 * and falls back cleanly if none are configured or available.
 */
export async function extractLabelWithProviders(
  rawBase64: string,
  env: VisionEnv
): Promise<VisionExtractResult> {
  const cleanB64 = rawBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const dataUrl = `data:image/jpeg;base64,${cleanB64}`;

  if (env.GEMINI_API_KEY) {
    const draft = await tryGemini(cleanB64, env.GEMINI_API_KEY);
    if (draft) return { available: true, provider: 'Gemini Vision', draft };
  }

  if (env.GROQ_API_KEY) {
    for (const model of [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'llama-3.2-11b-vision-preview',
    ]) {
      const draft = await tryOpenAiCompatibleVision(
        'https://api.groq.com/openai/v1/chat/completions',
        env.GROQ_API_KEY,
        model,
        dataUrl
      );
      if (draft) return { available: true, provider: 'Groq Llama Vision', draft };
    }
  }

  if (env.OPENROUTER_API_KEY) {
    for (const model of [
      'meta-llama/llama-3.2-11b-vision-instruct:free',
      'qwen/qwen2.5-vl-32b-instruct:free',
    ]) {
      const draft = await tryOpenAiCompatibleVision(
        'https://openrouter.ai/api/v1/chat/completions',
        env.OPENROUTER_API_KEY,
        model,
        dataUrl,
        { 'HTTP-Referer': 'https://swadwise.app', 'X-Title': 'Swadwise Food Label Analyzer' }
      );
      if (draft) return { available: true, provider: 'OpenRouter Vision', draft };
    }
  }

  let workersAiErr: string | undefined;
  if (env.AI) {
    const res = await tryWorkersAi(env.AI, dataUrl);
    if (res.draft) return { available: true, provider: 'Cloudflare Workers AI', draft: res.draft };
    workersAiErr = res.error;
  }

  return {
    available: false,
    notice: workersAiErr
      ? `Cloud Vision fallback (${workersAiErr.slice(0, 120)}). Using on-device PaddleOCR/Tesseract.`
      : 'No cloud Vision API configured (add GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY). Using on-device OCR.',
  };
}
