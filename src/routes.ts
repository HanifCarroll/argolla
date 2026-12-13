import { Route } from "@effect/ui";

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Materials: Route.make("/materials"),
  Designs: Route.make("/designs"),
  Vision: Route.make("/vision"),
  Login: Route.make("/login"),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;
