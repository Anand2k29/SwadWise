interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

const numOrNull = (x: unknown): number | null => {
  if (x === undefined || x === null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function decodeBase64Bytes(base64: string): number[] {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Array<number>(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function onRequestPost(context: {
  request: Request;
  env: { AI?: WorkersAiBinding };
}): Promise<Response> {
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

  if (!context.env.AI) {
    return json({
      available: false,
      notice:
        'Cloudflare Workers AI binding is unavailable in this environment. Use on-device PaddleOCR/Tesseract.',
    });
  }

  try {
    const body = (await context.request.json()) as { imageBase64?: string };
    const rawB64 = body?.imageBase64 || '';
    if (!rawB64 || rawB64.length > 3_200_000) {
      return json(
        {
          available: false,
          notice: 'Image payload missing or too large (max ~2.2 MB encoded).',
        },
        400
      );
    }

    const imageBytes = decodeBase64Bytes(rawB64);
    const schema = {
      type: 'object',
      properties: {
        productName: { type: ['string', 'null'] },
        brand: { type: ['string', 'null'] },
        ingredients: { type: 'array', items: { type: 'string' } },
        allergens: { type: 'array', items: { type: 'string' } },
        energyKcalPer100g: { type: ['number', 'null'] },
        sugarGPer100g: { type: ['number', 'null'] },
        satFatGPer100g: { type: ['number', 'null'] },
        sodiumMgPer100g: { type: ['number', 'null'] },
        fibreGPer100g: { type: ['number', 'null'] },
        proteinGPer100g: { type: ['number', 'null'] },
        rawText: { type: ['string', 'null'] },
      },
      required: ['ingredients', 'allergens'],
    };

    const aiResult = (await context.env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', {
      prompt:
        'Transcribe ONLY what is clearly printed on this packaged food label. Return JSON matching the schema. If any nutrition number, ingredient, or name is unreadable, missing, or only per-serving without per-100g/100ml, set that field to null. NEVER guess or invent values.',
      image: imageBytes,
      response_format: {
        type: 'json_schema',
        json_schema: schema,
      },
    })) as { response?: unknown } | Record<string, unknown>;

    const parsed =
      typeof (aiResult as { response?: unknown })?.response === 'string'
        ? (JSON.parse((aiResult as { response: string }).response) as Record<string, unknown>)
        : (((aiResult as { response?: unknown })?.response ?? aiResult) as Record<string, unknown>);

    return json({
      available: true,
      draft: {
        productName: typeof parsed.productName === 'string' ? parsed.productName : null,
        brand: typeof parsed.brand === 'string' ? parsed.brand : null,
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
      },
    });
  } catch {
    return json({
      available: false,
      notice: 'Workers AI extraction could not complete. Falling back to on-device OCR.',
    });
  }
}
