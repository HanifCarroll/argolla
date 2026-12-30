export const COPY_ERRORS = {
  connectionFailed:
    "No pudimos conectarnos con el servidor. Revisá tu conexión e intentá de nuevo.",
  serverError:
    "Tuvimos un problema en el servidor. Intentá de nuevo en unos segundos.",
  forbidden: "No tenés permiso para hacer esta acción.",
  genericActionFailed: "No pudimos completar esta acción. Intentá de nuevo.",
  sessionExpired: "Tu sesión venció. Te llevamos a ingresar de nuevo.",
  signInRequired: "Iniciá sesión para continuar.",
  buildAlreadyVoided: "Ese armado ya estaba deshecho.",
  photoBrowserOnly: "La preparación de fotos solo funciona desde el navegador.",
  photoNotFound: "No encontramos esa foto.",
  photoLoadFailed:
    "No pudimos cargar esa foto en este momento. Intentá de nuevo.",
  photoTooLarge:
    "Una de las fotos es demasiado pesada. Probá con una más liviana o sacala en calidad estándar.",
  photoFallback:
    "No pudimos cargar esa foto. Probá con otra imagen JPG, PNG o WebP.",
  historyLoadFailed:
    "No pudimos cargar el historial. Revisá tu conexión e intentá de nuevo.",
  batchPlanFailed:
    "No pudimos calcular la lista de compras. Revisá tu conexión e intentá de nuevo.",
  dbUnavailable:
    "El servidor de datos no está disponible en este momento. Intentá de nuevo en unos segundos.",
  buildReadBackFailed:
    "No pudimos confirmar el armado recién guardado. Actualizá la pantalla para verificarlo.",
  adjustmentReadBackFailed:
    "No pudimos confirmar el ajuste recién guardado. Actualizá la pantalla para verificarlo.",
  adjustmentNegativeStock: "No alcanza el stock para restar esa cantidad.",
  duplicateRecipeMaterial:
    "Ese insumo aparece repetido en la lista de materiales. Dejalo una sola vez.",
  waitingForPhoto:
    "Todavía estamos preparando la foto. Esperá un segundo y volvé a tocar Guardar.",
  waitingForPhotos:
    "Todavía estamos preparando las fotos. Esperá un segundo y volvé a tocar Guardar.",
  waitingForSupplier:
    "Todavía estamos guardando el local. Esperá un segundo y volvé a tocar Guardar.",
  waitingForDesignType:
    "Todavía estamos guardando el tipo nuevo. Esperá un segundo y volvé a tocar Guardar.",
  csrfRejected:
    "No pudimos verificar el origen de esta acción. Recargá la página e intentá de nuevo.",
} as const;

export const COPY_AUTH = {
  misconfigured:
    "El acceso con Google todavía no está configurado en este servidor. Avisale a quien administra el taller.",
  googleCancelled:
    "Cancelaste el ingreso con Google. Cuando quieras, intentá entrar de nuevo.",
  googleMissingParams:
    "Faltaron datos del ingreso con Google. Probá entrar otra vez.",
  googleMissingTxCookie:
    "No encontramos tu sesión de ingreso. Probá entrar otra vez.",
  googleInvalidSession:
    "La sesión de ingreso venció o no es válida. Probá entrar de nuevo.",
  googleExchangeFailed:
    "No pudimos validar tu cuenta con Google en este momento. Intentá ingresar de nuevo.",
  unauthorizedEmail:
    "Esta cuenta de Google no está autorizada para entrar a este taller. Probá con otra cuenta o pedile acceso a quien administra el taller.",
  deniedTitle: "No pudimos darte acceso",
  misconfiguredTitle: "Ingreso no configurado",
  exchangeTitle: "No pudimos iniciar sesión con Google",
  unavailableTitle: "Servicio temporalmente no disponible",
  unavailableBody:
    "El servidor no está disponible en este momento. Intentá ingresar en unos segundos.",
  sessionErrorTitle: "No pudimos abrir tu sesión",
  sessionErrorBody:
    "Tuvimos un problema al guardar tu sesión. Intentá ingresar de nuevo.",
  signInRequiredTitle: "Necesitás iniciar sesión",
} as const;

export const COPY_FALLBACKS = {
  missingMaterial: "Insumo eliminado",
  unknownSupplier: "Sin local",
} as const;

const NOT_FOUND_BY_ENTITY: Readonly<Record<string, string>> = {
  Material:
    "No encontramos ese insumo. Actualizá la pantalla e intentá de nuevo.",
  Design:
    "No encontramos ese modelo. Actualizá la pantalla e intentá de nuevo.",
  Build: "No encontramos ese armado. Actualizá la pantalla e intentá de nuevo.",
  Sale: "No encontramos esa venta. Actualizá la pantalla e intentá de nuevo.",
  Commission:
    "No encontramos ese encargo. Actualizá la pantalla e intentá de nuevo.",
  Expense:
    "No encontramos ese gasto. Actualizá la pantalla e intentá de nuevo.",
  MaterialPhoto:
    "No encontramos esa foto. Actualizá la pantalla e intentá de nuevo.",
  DesignPhoto:
    "No encontramos esa foto. Actualizá la pantalla e intentá de nuevo.",
};

export const formatNotFoundError = (entity: string): string =>
  NOT_FOUND_BY_ENTITY[entity] ??
  "No encontramos ese registro. Actualizá la pantalla e intentá de nuevo.";

export const formatRequiredFieldError = (label: string): string =>
  `Completá «${label}» antes de guardar.`;

export const formatMaxLengthError = (label: string, maxLen: number): string =>
  `«${label}» no puede superar los ${maxLen} caracteres.`;

export const formatNonNegativeIntError = (label: string): string =>
  `«${label}» tiene que ser 0 o más.`;

export const formatPositiveIntError = (label: string): string =>
  `«${label}» tiene que ser mayor a 0.`;

export const formatMergedNotesOverflowError = (
  maxNotesLen: number,
  designName?: string,
  materialName?: string
): string => {
  if (designName && materialName) {
    return `Las notas internas de los materiales en «${designName}» superan los ${maxNotesLen} caracteres al combinarse. Quitá «${materialName}» desde «Editar materiales» de ese modelo y volvé a intentarlo.`;
  }
  return `Las notas internas de los materiales superan los ${maxNotesLen} caracteres al combinarse. Quitá este insumo desde «Editar materiales» en el modelo afectado y volvé a intentarlo.`;
};

export const formatHttpStatusError = (status: number): string => {
  if (status === 401) return COPY_ERRORS.sessionExpired;
  if (status === 403) return COPY_ERRORS.forbidden;
  if (status === 404) {
    return "No encontramos ese registro. Actualizá la pantalla e intentá de nuevo.";
  }
  if (status === 429) {
    return "Hiciste muchos intentos seguidos. Esperá unos segundos e intentá de nuevo.";
  }
  if (status >= 500) return COPY_ERRORS.serverError;
  return COPY_ERRORS.genericActionFailed;
};

const TECHNICAL_ERROR_PATTERNS: ReadonlyArray<RegExp> = [
  /failed to fetch/iu,
  /networkerror/iu,
  /load failed/iu,
  /fetch failed/iu,
  /request failed \(/iu,
  /aborterror/iu,
  /typeerror:/iu,
  /syntaxerror:/iu,
  /unexpected token/iu,
  /sqlite_/iu,
  /d1_/iu,
  /d1 binding/iu,
  /cannot read propert/iu,
  /is not defined/iu,
  /econnrefused/iu,
  /unexpected end of json/iu,
  /timed out/iu,
  /network connection/iu,
  /unknownerror:/iu,
  /could not be read/iu,
  /json parse/iu,
];

export const normalizeUserErrorMessage = (
  raw: string,
  fallback: string = COPY_ERRORS.connectionFailed
): string => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fallback;
  if (TECHNICAL_ERROR_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return fallback;
  }
  return trimmed;
};
