import type { Html } from "@effect/ui/html";

export const makeHomeIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "1.9")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.path.attr(
        "d",
        "M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"
      )
    );

export const makeMaterialsIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "1.9")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.path.attr(
        "d",
        "M21 8.5a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8.5v7a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.73z"
      ),
      h.path.attr("d", "m3.3 7.3 8.7 5 8.7-5"),
      h.path.attr("d", "M12 22V12.3")
    );

export const makeDesignsIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "1.9")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.circle.attr("cx", "12").attr("cy", "10").attr("r", "6"),
      h.path.attr("d", "M12 16v5"),
      h.circle.attr("cx", "12").attr("cy", "20").attr("r", "1.6")
    );

export const makeCameraIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "1.9")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.path.attr(
        "d",
        "M14.5 4h-5L7.5 6.5H4a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-3.5z"
      ),
      h.circle.attr("cx", "12").attr("cy", "13").attr("r", "3.5")
    );

export const makeCheckCircleIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "2")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.circle.attr("cx", "12").attr("cy", "12").attr("r", "9"),
      h.path.attr("d", "m9 12 2 2 4-4")
    );

export const makeGoogleGIcon = <M>(h: Html.H<M>, className = "h-5 w-5") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.path
        .attr("fill", "#EA4335")
        .attr(
          "d",
          "M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3z"
        ),
      h.path
        .attr("fill", "#34A853")
        .attr(
          "d",
          "M3.5 7.4l3.2 2.3C7.6 7.6 9.6 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4z"
        ),
      h.path
        .attr("fill", "#FBBC05")
        .attr(
          "d",
          "M12 21.6c2.6 0 4.8-.9 6.4-2.4l-3-2.5c-.8.5-1.9.9-3.4.9-2.8 0-5.1-1.9-5.9-4.5l-3.3 2.5C4.5 19.1 8 21.6 12 21.6z"
        ),
      h.path
        .attr("fill", "#4285F4")
        .attr(
          "d",
          "M21.5 14.3c0-.6-.1-1.2-.2-1.7H12v3.9h5.4c-.3 1.4-1.1 2.4-2.1 3.1l3 2.5c1.8-1.7 3.2-4.2 3.2-7.8z"
        )
    );

export const makeSearchIcon = <M>(h: Html.H<M>, className = "h-4 w-4") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "2")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(
      h.circle.attr("cx", "11").attr("cy", "11").attr("r", "7"),
      h.path.attr("d", "m20 20-3.5-3.5")
    );

export const makeChevronDownIcon = <M>(h: Html.H<M>, className = "h-4 w-4") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "2")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(h.path.attr("d", "m6 9 6 6 6-6"));

export const makeChevronRightIcon = <M>(h: Html.H<M>, className = "h-4 w-4") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "2")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(h.path.attr("d", "m9 6 6 6-6 6"));

export const makeChevronLeftIcon = <M>(h: Html.H<M>, className = "h-4 w-4") =>
  h.svg
    .attr("viewBox", "0 0 24 24")
    .attr("fill", "none")
    .attr("stroke", "currentColor")
    .attr("stroke-width", "2")
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("aria-hidden", "true")
    .class(className)
    .children(h.path.attr("d", "m15 18-6-6 6-6"));
