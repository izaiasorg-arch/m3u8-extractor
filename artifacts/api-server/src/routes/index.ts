import { Router, type IRouter } from "express";
import healthRouter from "./health";
import extractRouter from "./extract";
import proxyRouter from "./proxy";
import tmdbRouter from "./tmdb";
import resolverRouter from "./resolver";
import headlessRouter from "./headless";

const router: IRouter = Router();

router.use(healthRouter);
router.use(extractRouter);
router.use(proxyRouter);
router.use(tmdbRouter);
router.use(resolverRouter);
router.use(headlessRouter);

export default router;
