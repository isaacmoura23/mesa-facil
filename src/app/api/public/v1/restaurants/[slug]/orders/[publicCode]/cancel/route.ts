import { getPublicApi } from "@/modules/public-api/server";

type Context = { params: Promise<{ slug: string; publicCode: string }> };

/** POST .../orders/{publicCode}/cancel: o próprio cliente cancela (só em RECEIVED). */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  const { slug, publicCode } = await params;
  return getPublicApi().cancelOrder(request, slug, publicCode);
}

/** Preflight CORS (origem validada por restaurante). */
export async function OPTIONS(request: Request, { params }: Context): Promise<Response> {
  const { slug } = await params;
  return getPublicApi().cancelOrderPreflight(request, slug);
}
