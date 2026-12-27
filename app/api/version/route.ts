import { HUB_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

/*
 * Dernière version publiée. Lue par les Réglages du site et de
 * l'app, jamais mise en cache : une réponse périmée dirait
 * « à jour » à tort.
 */
export async function GET() {
  return Response.json(
    { version: HUB_VERSION },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
