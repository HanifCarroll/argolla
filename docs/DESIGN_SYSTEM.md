# Warehouse Design System (`Grafito y Peonía`)

Warehouse uses a single-source-of-truth token and component system so palette, typography, radii, and button updates apply consistently across every screen (`Hacer`, `Stock`, `Insumos`, `Modelos`, and `Ingresar`).

## Where to Edit

- **Tokens & CSS primitives:** `src/client/design-system.css` (imported by `src/client/styles.css`)
- **TypeScript class maps & shared helpers:** `src/ui/designSystem.ts` (`ds.*` and `renderSearchField`)
- **PWA chrome colors:** `index.html` (`meta[name="theme-color"]`), `public/manifest.webmanifest`, and `src/server/router.ts` (static error page)

## Color Palette (`Grafito y Peonía`)

| Token | Light Mode | Dark Mode | Purpose |
| :--- | :---: | :---: | :--- |
| `--color-background` | `#F6F6F7` | `#121214` | Page canvas (cool gallery off-white / deep graphite) |
| `--color-surface` | `#FFFFFF` | `#1B1B1F` | Cards, inputs, segmented active pill, nav bars |
| `--color-foreground` | `#141416` | `#F5F5F7` | Primary headings and body copy |
| `--color-muted` | `#EDEDF0` | `#26262B` | Segmented control tracks, count pills, placeholders |
| `--color-muted-foreground` | `#63636B` | `#A1A1AA` | Secondary labels, store/SKU metadata, notes |
| `--color-border` | `#E5E5E7` | `#2E2E35` | Hairline borders and dividers |
| `--color-primary` | `#DF5686` | `#E86B97` | Primary CTAs (`+ Agregar`, `+ Nuevo`), active highlights |
| `--color-primary-hover` | `#CC4575` | `#F082A8` | Primary CTA hover |
| `--color-primary-foreground` | `#FFFFFF` | `#141416` | Text on primary CTA fill |
| `--color-primary-text` | `#B83765` | `#F49AB8` | High-contrast peony links (`Ver todos`, active tab text) |
| `--color-accent` | `#FDF0F5` | `#331B25` | Petal-pink soft pills and active nav backgrounds |
| `--color-accent-foreground` | `#B83765` | `#F49AB8` | Text on petal-pink soft pills |
| `--color-warning` | `#B83765` | `#F49AB8` | Low-stock and low-runway badge text (`1 bajo`, `Armás 1`) |
| `--color-warning-soft` | `#FDF0F5` | `#331B25` | Low-stock and low-runway badge fill |
| `--color-success` | `#1F7A52` | `#4ADE80` | Positive deltas and confirmation banners |
| `--color-danger` | `#C9364A` | `#F87171` | Destructive actions and error banners |

## Reusable Component Primitives

Defined in `src/client/design-system.css` and exposed via `ds` in `src/ui/designSystem.ts`:

- **Cards:** `ds.card.base` (`.ds-card`), `ds.card.padded`, `ds.card.inset`, `ds.card.empty`
- **Buttons:** `ds.btn.primaryPill`, `ds.btn.primaryBlock`, `ds.btn.soft`, `ds.btn.secondary`, `ds.btn.danger`, `ds.btn.link`, `ds.btn.reveal`
- **Inputs:** `ds.input.base`, `ds.input.compact`, `renderSearchField(...)`
- **Segmented control:** `ds.segmented.track`, `ds.segmented.item(active)`
- **Badges:** `ds.badge.count`, `ds.badge.low`

## Navigation Shell

- **Mobile (`< 40rem`):** Omits the top header bar completely, applies safe-area top padding (`calc(1.25rem + env(safe-area-inset-top))`) to `<main>`, and navigates via the fixed bottom 4-tab bar (`Hacer`, `Stock`, `Insumos`, `Modelos`).
- **Desktop (`>= 40rem`):** Keeps the sticky top bar (`hidden sm:block`) with the Warehouse mark, top navigation tabs, and theme switch.
