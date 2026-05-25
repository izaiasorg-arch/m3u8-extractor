import { Router, type IRouter } from "express";
import healthRouter from "./health";
import extractRouter from "./extract";
import proxyRouter from "./proxy";

const router: IRouter = Router();

router.use(healthRouter);
router.use(extractRouter);
router.use(proxyRouter);

export default router;
