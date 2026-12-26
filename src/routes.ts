import { Route } from "@effect/ui";

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Stock: Route.make("/stock"),
  Materials: Route.make("/materials"),
  Designs: Route.make("/designs"),
  Login: Route.make("/login"),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;
