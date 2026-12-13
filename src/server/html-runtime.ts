export interface RuntimeHtmlConfig {
  readonly siteOrigin: string;
}

const escapeJsonForScript = (value: unknown): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c");

export function injectRuntimeIntoHtml(
  html: string,
  runtime: RuntimeHtmlConfig
): string {
  const configScript = `<script type="application/json" id="app-config">${escapeJsonForScript(runtime)}</script>`;
  if (html.includes("</body>")) {
    return html.replace("</body>", `${configScript}</body>`);
  }
  return html;
}
