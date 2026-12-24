import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The running build, so an app left open on a phone can tell that a newer version is out (components/KeepFresh) */
export async function GET() {
  const v = await readFile(join(process.cwd(), ".next", "BUILD_ID"), "utf8").catch(() => "");
  return NextResponse.json({ v: v.trim() }, { headers: { "Cache-Control": "no-store" } });
}
