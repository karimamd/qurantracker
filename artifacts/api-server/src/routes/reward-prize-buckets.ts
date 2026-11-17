import { Router, type IRouter } from "express";
import { db, rewardPrizeBucketsTable } from "@workspace/db";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import {
  ListRewardPrizeBucketsResponse, ListRewardPrizeBucketsResponseItem,
  CreateRewardPrizeBucketBody, UpdateRewardPrizeBucketBody,
  UpdateRewardPrizeBucketParams, DeleteRewardPrizeBucketParams,
} from "@workspace/api-zod";
import { REWARDS_LOCK_NAMESPACE } from "../lib/reward-history";

// Mounted below the rewards router's requireAuth middleware.
const router: IRouter = Router();

router.get("/rewards/prize-buckets", async (req, res): Promise<void> => {
  const buckets = await db.select().from(rewardPrizeBucketsTable)
    .where(eq(rewardPrizeBucketsTable.userId, req.userId!))
    .orderBy(asc(rewardPrizeBucketsTable.id));
  res.json(ListRewardPrizeBucketsResponse.parse(buckets));
});

router.post("/rewards/prize-buckets", async (req, res): Promise<void> => {
  const parsed = CreateRewardPrizeBucketBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "A bucket name of 1–80 characters is required" });
    return;
  }
  const userId = req.userId!;
  const name = parsed.data.name.trim();
  const created = await db.transaction(async tx => {
    // Serializes name checks with other bucket edits and account restores.
    await tx.execute(sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`);
    const [duplicate] = await tx.select({ id: rewardPrizeBucketsTable.id }).from(rewardPrizeBucketsTable)
      .where(and(eq(rewardPrizeBucketsTable.userId, userId), sql`lower(${rewardPrizeBucketsTable.name}) = lower(${name})`));
    if (duplicate) return null;
    const [row] = await tx.insert(rewardPrizeBucketsTable).values({ userId, name }).returning();
    return row;
  });
  if (!created) {
    res.status(409).json({ error: "A bucket with this name already exists" });
    return;
  }
  res.status(201).json(ListRewardPrizeBucketsResponseItem.parse(created));
});

router.patch("/rewards/prize-buckets/:id", async (req, res): Promise<void> => {
  const params = UpdateRewardPrizeBucketParams.safeParse(req.params);
  const parsed = UpdateRewardPrizeBucketBody.safeParse(req.body);
  if (!params.success || !Number.isSafeInteger(params.data.id) || !parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "A valid bucket ID and name are required" });
    return;
  }
  const userId = req.userId!;
  const id = params.data.id;
  const name = parsed.data.name.trim();
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${userId})::int)`);
    const [owned] = await tx.select().from(rewardPrizeBucketsTable)
      .where(and(eq(rewardPrizeBucketsTable.userId, userId), eq(rewardPrizeBucketsTable.id, id)));
    if (!owned) return { status: 404 as const };
    const [duplicate] = await tx.select({ id: rewardPrizeBucketsTable.id }).from(rewardPrizeBucketsTable)
      .where(and(eq(rewardPrizeBucketsTable.userId, userId), ne(rewardPrizeBucketsTable.id, id),
        sql`lower(${rewardPrizeBucketsTable.name}) = lower(${name})`));
    if (duplicate) return { status: 409 as const };
    const [bucket] = await tx.update(rewardPrizeBucketsTable).set({ name })
      .where(and(eq(rewardPrizeBucketsTable.userId, userId), eq(rewardPrizeBucketsTable.id, id))).returning();
    return { status: 200 as const, bucket };
  });
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.status === 404 ? "Bucket not found" : "A bucket with this name already exists" });
    return;
  }
  res.json(ListRewardPrizeBucketsResponseItem.parse(result.bucket));
});

router.delete("/rewards/prize-buckets/:id", async (req, res): Promise<void> => {
  const params = DeleteRewardPrizeBucketParams.safeParse(req.params);
  if (!params.success || !Number.isSafeInteger(params.data.id)) {
    res.status(400).json({ error: "A valid bucket ID is required" });
    return;
  }
  const removed = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${REWARDS_LOCK_NAMESPACE}::int, hashtext(${req.userId!})::int)`);
    // The FK only clears bucket_id; no reward, balance or past claim is removed.
    return tx.delete(rewardPrizeBucketsTable).where(and(
      eq(rewardPrizeBucketsTable.userId, req.userId!),
      eq(rewardPrizeBucketsTable.id, params.data.id),
    )).returning({ id: rewardPrizeBucketsTable.id });
  });
  if (!removed.length) {
    res.status(404).json({ error: "Bucket not found" });
    return;
  }
  res.status(204).send();
});

export default router;
