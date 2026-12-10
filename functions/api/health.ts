export async function onRequestGet(): Promise<Response> {
  return Response.json({ ok: true, app: 'Swadwise prototype', version: '0.1.0', time: new Date().toISOString() });
}
