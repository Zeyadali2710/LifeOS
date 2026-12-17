import { z } from "zod";
import { GymView } from "@/features/gym/gym-view";
import { db } from "@/server/db/client";
import { loadGym } from "@/server/gym";
import { requireOwner } from "@/server/session";

export const metadata = { title: "Gym · LifeOS" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function GymPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOwner();
  const q = await searchParams;
  const date = z.iso.date().safeParse(one(q.date)).data;
  const month = one(q.month)?.match(/^\d{4}-(0[1-9]|1[0-2])$/) ? one(q.month) : undefined;
  return <GymView data={await loadGym(db(), new Date(), { date, month })} />;
}
