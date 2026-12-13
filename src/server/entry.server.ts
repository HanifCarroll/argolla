import { Layer } from "effect";
import { document } from "virtual:@effect/ui/document";

import { AppConfig } from "../services/AppConfig.ts";
import { Auth } from "../services/Auth.ts";
import { Db } from "../services/Db.ts";
import { VisionEstimator } from "../services/VisionEstimator.ts";
import { makeServerRouterLayer } from "./router.ts";

const BaseServices = Layer.mergeAll(
  AppConfig.cloudflareLayer,
  Db.cloudflareLayer
);

const AllServices = Layer.mergeAll(
  Auth.cloudflareLayer,
  VisionEstimator.cloudflareLayer
).pipe(Layer.provideMerge(BaseServices));

export default makeServerRouterLayer({
  document,
  base: import.meta.env.BASE_URL,
}).pipe(Layer.provideMerge(AllServices));

export const prerender: ReadonlyArray<string> = [];
