/**
 * Aggregate /api router — composes the per-feature routers in registration
 * order. Mounted by app.ts under "/api". Order matters only when multiple
 * routers register overlapping paths; today they don't.
 */
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import settingsRouter from "./settings";
import progressRouter from "./progress";
import homeworkRouter from "./homework";
import homeworkNextActionRouter from "./homework-next-action";
import homeworkPacingRouter from "./homework-pacing";
import telawaRouter from "./telawa";
import telawaScopeRouter from "./telawa-scope";
import backupRouter from "./backup";
import rewardsRouter from "./rewards";
import emailRemindersRouter from "./email-reminders";
import ayahNotesRouter from "./ayah-notes";
import tafsirRouter from "./tafsir";

const router: IRouter = Router();

router.use(healthRouter);
router.use(homeworkPacingRouter);
router.use(settingsRouter);
router.use(progressRouter);
router.use(homeworkRouter);
router.use(homeworkNextActionRouter);
router.use(telawaRouter);
router.use(telawaScopeRouter);
router.use(backupRouter);
router.use(rewardsRouter);
router.use(emailRemindersRouter);
router.use(ayahNotesRouter);
router.use(tafsirRouter);

export default router;
