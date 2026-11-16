import { connection } from "next/server";

import { getIndexer } from "@/lib/server/indexer";

export async function GET() {
  // Always run at request time: the snapshot comes from a live in-memory indexer.
  await connection();
  try {
    return Response.json(getIndexer().snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Indexer unavailable";
    return Response.json({ error: message }, { status: 500 });
  }
}
