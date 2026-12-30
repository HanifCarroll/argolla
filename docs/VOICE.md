# Warehouse — Guía de voz y microcopy

## 1. Núcleo de marca

- **Visión:** Que quien hace bijouterie artesanal sepa en segundos qué puede armar, cuánto le cuesta cada pieza y cuánto gana, sin depender de planillas ni hacer cuentas de memoria.
- **Misión:** Llevar insumos, costos en pesos, stock en taller y en el local, encargos y ventas en una sola app pensada para el celular.
- **Personalidad:** Un asistente de taller tranquilo, ordenado y cercano. Habla claro, va directo al dato que importa y nunca abruma con tecnicismos.
- **Relación con quien la usa:** Colega práctica de taller — la persona debe sentirse acompañada y en control de sus números, y describir la app como "me ordena todo sin complicarme".
- **Política de humor:** Sin chistes en tareas diarias, formularios ni errores. Calidez breve solo en la pantalla de ingreso, confirmaciones importantes y la pantalla de página no encontrada.
- **Lo que nunca somos:**
  - Burocrática ni formalista (nunca suena a banco ni a formulario estatal).
  - Infantil ni exageradamente entusiasta (nada de chistes forzados ni signos de exclamación en cada botón).
  - Técnica ni críptica (nunca expone errores en inglés, códigos HTTP, nombres internos de tablas ni palabras de sistema).
  - Culpabilizadora (nunca reta ni acusa a la persona cuando algo falta o falla).

### Valores y repertorio de palabras
1. **Claridad de taller:** Cada etiqueta y botón dice exactamente qué pasa al tocarlo.
   - *Palabras:* armar, insumos, materiales, en taller, en el local, costo, ganancia neta, listo, descontar, devolver, mantener.
2. **Acompañamiento sin ruido:** Guía en el momento justo y se corre cuando la persona ya sabe qué hacer.
   - *Palabras:* empezá, elegí, cargá, anotá, podés, tenés, volvemos, cuando quieras, antes de guardar.
3. **Respeto por el tiempo:** En formularios y rutinas diarias, pocas palabras y al grano.
   - *Palabras:* guardar, cerrar, agregar, mover, vender, cancelar encargo, ajustar, lista de compras.
4. **Honestidad numérica:** Números en pesos y unidades exactas, sin abreviaturas confusas ni fórmulas escondidas.
   - *Palabras:* valor estimado, costo estimado de insumos, ganancia neta estimada, caja, margen, unidades, tiras, cm, g.
5. **Seguridad ante errores:** Siempre protege contra un toque accidental y ofrece un camino claro para seguir.
   - *Palabras:* revisá, probá de nuevo, actualizá, mantener insumo, mantener venta, mantener encargo, mantener foto, entendido.

### Escalas de personalidad (1–5)
- Cercana y amigable (1) ↔ Corporativa (5): **2** — Cálida y respetuosa, como una socia de taller ordenada.
- Espontánea (1) ↔ Planificada (5): **4** — Clara, predecible y confiable con el stock y los pesos.
- Moderna (1) ↔ Tradicional (5): **2** — Directa y pensada para el celular, sin jerga de startup.
- Innovadora (1) ↔ Establecida (5): **3** — Herramienta cotidiana sólida, sin estridencias.
- Divertida (1) ↔ Seria (5): **3** — Amable y humana, pero sobria cuando hay plata o stock en juego.
- Accesible para cualquiera (1) ↔ Exclusiva (5): **1** — Cero barreras técnicas; cualquier emprendedora la entiende al abrirla.

## 2. Idioma, localización y dialecto

- **Idioma principal:** Español rioplatense de Argentina (`es-AR`).
- **Idiomas secundarios:** Ninguno.
- **Voseo y conjugación:**
  - Imperativo con voseo: `agregá`, `cargá`, `elegí`, `escribí`, `ingresá`, `indicá`, `guardá`, `probá`, `revisá`, `actualizá`, `tocá`, `llevá`, `iniciá`.
  - Presente indicativo con voseo: `podés`, `tenés`, `querés`, `comprás`, `cobrás`, `armás`, `sos`, `terminás`.
  - Subjuntivo rioplatense estándar (sin tilde aguda): `termines`, `registres`, `necesites`, `lleves`, `llegues`, `vendas`, `entregues`. Nunca `terminés`.
  - Persona gramatical consistente: segunda persona (`vos`) en etiquetas y toggles (`Total que pagaste ($)`). Se permiten CTAs cortos en primera persona para registros rápidos (`Hice 1`, `+ Compré más`).
- **Formato y puntuación:**
  - Moneda en pesos argentinos (`ARS`): punto para miles y coma para decimales (`$18.000`, `12,5 cm`, `45,2%`).
  - Mayúscula solo en la primera palabra y nombres propios (sentence case).
  - Comillas angulares `«...»` para nombres de insumos, modelos, encargos y gastos dentro de oraciones.
  - Evitar abreviaturas recortadas (`est.`, `vend.`, `Cant.`) cuando hay espacio para la palabra completa.
- **Términos fijos:** Ver `docs/GLOSSARY.md` para los conceptos del dominio y `docs/DESIGN_SYSTEM.md` para tokens visuales.

## 3. Audiencia

- **Quién la usa:** Emprendedoras independientes de bijouterie artesanal que trabajan sobre todo desde un celular Android en el taller o caminando por locales de insumos (y ocasionalmente en computadora).
- **Problemas concretos:** No saber cuántas piezas salen con el stock actual, perder el costo real cuando suben los insumos, mezclar piezas del taller con consignación en el local y llevar encargos y gastos sueltos.
- **Preocupaciones:** Borrar o anular algo por error con un toque, perder un borrador, no entender por qué la caja no coincide con la ganancia neta, o no saber si su cuenta de Google es privada.
- **Lo que esperan:** Abrir la app y decidir rápido qué armar, qué comprar y cuánto ganaron.
- **Ventaja percibida:** Stock, costos en pesos, encargos y ganancias actualizados solos en un único lugar privado.

## 4. Reglas de voz y nomenclatura

| Situación | Regla | Sí | No |
| --- | --- | --- | --- |
| Acción destructiva o cancelación | Confirmación en línea con dos etiquetas explícitas | `Mantener encargo` / `Sí, cancelar encargo` | `Cancelar` / `Confirmar` |
| Error de validación o límite | Explicar la regla exacta + indicar qué hacer ahora | `Completá «Nombre del insumo» antes de guardar.` | `Material name is required` |
| Error de conexión o servidor | Aclarar que no es culpa de la persona y dar salida | `No pudimos conectarnos con el servidor. Revisá tu conexión e intentá de nuevo.` | `TypeError: Failed to fetch` |
| Espera durante guardado | Decir qué está terminando de procesarse | `Todavía estamos preparando la foto. Esperá un segundo y volvé a tocar Guardar.` | `Esperá un segundo antes de guardar.` |
| Stock terminado en taller | Usar siempre `en taller` para diferenciarlo de `en el local` | `Solo tenés 4 en taller.` | `Solo tenés 4 en stock.` |
| Canal mayorista / tienda | Mantener un nombre completo y uno corto | `Venta a local` / badge `A local` | `Venta al local` |
| Modelo sin lista vs. sin stock | Distinguir falta de carga de falta de insumos | `Sin lista` vs. `Faltan insumos` | `Sin materiales` vs. `Sin insumos` |
| Búsqueda sin resultados | Ofrecer recuperación en un toque | `No encontramos insumos con esa búsqueda.` + `Limpiar búsqueda` | `No results` |
| Campos obligatorios y límites | Marcar con `*`, mantener etiquetas visibles y avisar límites antes de fallar | `¿Qué es? *` y `Formato JPG, PNG o WebP.` | Placeholder como única etiqueta o `(opcional)` adentro |

### Vocabulario canónico en español
- **`materiales`** (nunca `receta`) para la lista de insumos que lleva 1 unidad de un modelo.
- **`Insumos`** para materias primas; **`Modelos`** para diseños del catálogo; **`Lista de compras`** para el planificador de reposición (no `Compras`).
- **`En taller`** (`finishedStockQty`) frente a **`En el local`** (`localStockQty`).
- **`Venta directa`** (`Directa`) frente a **`Venta a local`** (`A local`).
- **`Encargo`** / **`Cancelar encargo`** / **`Mantener encargo`** / **`Sí, cancelar encargo`**.
- **`Gasto extra`** / **`Eliminar`** → **`Mantener gasto`** / **`Sí, eliminar gasto`**.
- **`Anular`** (venta) → **`Mantener venta`** / **`Sí, anular venta`**.
- **Sesión / OAuth:** `en este dispositivo` (no `en este celular`).

### Anti-vocabulario (nunca enviar a producción)
- **Inglés o fallbacks técnicos:** `not found`, `already voided`, `must be`, `is required`, `Opening stock`, `Void build of`, `Missing material`, `Unknown`, `Session expired`, `Request failed`, `Sign in required`, `Google sign-in`, `Invalid OAuth`, `Malformed OAuth`, `D1 binding`, `SQLITE_`, `Failed to fetch`, `TypeError:`.
- **Errores vagos o culpabilizadores:** `Error!`, `Error de sesión`, `Invalid input`, `La acción falló`, `Esperá un segundo antes de guardar.`, `Alguna foto pesa demasiado.`.
- **Neutro / tuteo fuera de dialecto:** `tú`, `contigo`, `puedes`, `tienes`, `quieres`, `añade`, `inicia sesión`, `ingresa`, `elige`, `escribe`, `guarda`, `terminés`.
- **Abreviaturas recortadas en UI:** `Valor est.`, `Costo insumos est.`, `Ganancia neta est.`, `vend.`.

### Migración desde la versión anterior
- **Se mantiene:** Nombres de pestañas (`Hacer`, `Stock`, `Insumos`, `Modelos`), `Hice 1`, `+ Compré más`, `Se vendió`, `A medida`, tono de bienvenida en `Ingresar` y guía de 3 pasos en `Hacer`.
- **Cambia:** Todo error y texto de historial pasa a español rioplatense centralizado en `src/copy/esAr.ts`; las acciones destructivas suman confirmación en línea; `en taller`, `Venta a local`, `Lista de compras`, `Sin lista` / `Faltan insumos` y los campos con `*` quedan unificados; se suman salidas claras en 404, búsquedas vacías y privacidad de Google OAuth.

## 5. Matriz de contexto y tono

| Superficie | Estado de la persona | Objetivo | Tono | Ejemplo |
| --- | --- | --- | --- | --- |
| Ingreso y bienvenida | Llegando o volviendo | Dar confianza y privacidad | Cálido, claro | `Usamos tu cuenta de Google solo para confirmar tu identidad. Nunca publicamos ni accedemos a tus archivos.` |
| Formularios y edición | Concentrada, cargando datos | Reducir errores y lectura | Breve, directo | `¿Cómo se mide? *` + `Formato JPG, PNG o WebP.` |
| Acciones cotidianas | Rápida, habitual | Predecible y escaneable | Neutro, funcional | `Hice 1`, `Vender`, `Guardar cambios` |
| Confirmaciones | Buscando certeza | Confirmar efecto y destino | Positivo, concreto | `¡Listo! Sumamos 1 × Collar Perla al taller y descontamos sus insumos.` |
| Confirmación destructiva | Por borrar o anular | Evitar accidentes | Sobrio, explícito | `¿Cancelás este encargo? Los insumos descontados vuelven al stock.` |
| Estados vacíos / búsqueda | Sin datos o sin coincidencias | Mostrar el próximo paso | Útil, sin culpa | `Probá buscar por nombre, local o código.` + `Limpiar búsqueda` |
| Errores y recuperación | Bloqueada o sin señal | Explicar causa y salida | Empático, claro | `No pudimos conectarnos con el servidor. Revisá tu conexión e intentá de nuevo.` |
| Página no encontrada | Perdida | Disculpar y ofrecer salidas | Amable, simple | `No encontramos esta pantalla` + links a `Hacer`, `Stock`, `Insumos`, `Modelos` |
| Pantallas de carga | Esperando | Acompañar la espera | Tranquilo, breve | `Cargando ventas...` |
| Errores de auth / API | Rechazada o sin permiso | Explicar motivo y cómo entrar | Respetuoso, concreto | `Esta cuenta de Google no está autorizada para entrar a este taller. Probá con otra cuenta o pedile acceso a quien administra el taller.` |
