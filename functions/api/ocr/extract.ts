import { extractLabelWithProviders, type VisionEnv } from '../../../worker/ocrVision';

export async function onRequestPost(context: {
  request: Request;
  env: VisionEnv;
}): Promise<Response> {
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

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

    const res = await extractLabelWithProviders(rawB64, context.env);
    return json(res);
  } catch {
    return json({
      available: false,
      notice: 'Cloud Vision extraction failed. Falling back to on-device OCR.',
    });
  }
}
