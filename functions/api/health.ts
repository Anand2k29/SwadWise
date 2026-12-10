import { getConfiguredProviders, type VisionEnv } from '../../worker/ocrVision';

export async function onRequestGet(context: { env: VisionEnv }): Promise<Response> {
  const env = context?.env ?? {};
  return Response.json({
    ok: true,
    app: 'Swadwise prototype',
    version: '0.1.0',
    workersAiBound: Boolean(env.AI),
    visionProviders: getConfiguredProviders(env),
    time: new Date().toISOString(),
  });
}
