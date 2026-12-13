import { Schema } from "effect";

export const VisibilityModeSchema = Schema.Literals(["public", "private"]);
export type VisibilityMode = typeof VisibilityModeSchema.Type;

export const AuthModeSchema = Schema.Literals([
  "none",
  "access",
  "better-auth",
]);
export type AuthMode = typeof AuthModeSchema.Type;

export const DatabaseModeSchema = Schema.Literals(["d1", "none"]);
export type DatabaseMode = typeof DatabaseModeSchema.Type;

export const AnalyticsModeSchema = Schema.Literals([
  "posthog+cf",
  "cf",
  "none",
]);
export type AnalyticsMode = typeof AnalyticsModeSchema.Type;

export const AppRecipeSchema = Schema.Struct({
  slug: Schema.String,
  title: Schema.String,
  description: Schema.String,
  origin: Schema.String,
  visibility: VisibilityModeSchema,
  auth: AuthModeSchema,
  agentApi: Schema.Boolean,
  database: DatabaseModeSchema,
  opsWorker: Schema.Boolean,
  analytics: AnalyticsModeSchema,
});

export type AppRecipe = typeof AppRecipeSchema.Type;

export const APP_RECIPE: AppRecipe = {
  slug: "clasp",
  title: "Clasp",
  description:
    "Handmade accessories inventory, costing, build forecasting, and AI vision recipe estimator PWA.",
  origin: "https://clasp.hanifcarroll.com",
  visibility: "private",
  auth: "none",
  agentApi: false,
  database: "d1",
  opsWorker: false,
  analytics: "none",
};
