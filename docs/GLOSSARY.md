# Domain Glossary

Warehouse replaces ambiguous words like "piece", "component", and "item" with canonical terms used consistently across the UI, database schema, HTTP API, and documentation.

For Argentine Spanish (*Rioplatense*, *voseo*) UI copy rules, canonical screen wording, anti-vocabulary, and tone guidance, see [VOICE.md](./VOICE.md).

| Canonical Term | Definition | Replaces | Examples |
| --- | --- | --- | --- |
| **Material** | A raw supply purchased from a supplier and tracked in inventory with one unit of measure (`pcs`, `strand`, `cm`, or `g`), one preferred supplier and store code, optional photo and notes, and a tracked unit cost. | item, component, part, supply | `6mm Freshwater Pearl` (`pcs`), `18k Gold Box Chain` (`cm`), `10mm Lobster Clasp` (`pcs`) |
| **Design** | A finished accessory product blueprint in the shop catalog with a category, optional SKU, three prices (material-calculated unit cost, optional wholesale/store price, and optional direct retail price), optional notes, up to 8 photos, and one Recipe. | piece, item, product, finished good | `Perla Classic Necklace`, `Sol Gold Chain Bracelet` |
| **Recipe** | The ordered list of Materials and exact quantities required to build **1 unit** of a Design. Recorded once when prototyping a sample. | parts per item, BOM, ingredients | `Perla Classic Necklace` = `42 pcs` 6mm Pearl + `40 cm` Gold Wire + `1 pcs` Lobster Clasp + `2 pcs` Crimp Bead |
| **Build** | A production event where `N` units of a Design are completed. Atomically deducts `N × quantityPerUnit` of every Recipe Material from stock, records a cost/quantity snapshot, and supports one-tap Undo (**Void**). | made a piece, production run | `Built 3 × Perla Classic Necklace` |
| **Purchase** | A restocking event for a Material. Records quantity bought and total or unit cost, increments stock, updates the Material's current unit cost, and appends an entry to Price History. | restock, invoice line | `Bought 200 pcs` of `6mm Freshwater Pearl` for `$24.00` (`$0.12/pcs`) |
| **Finished Stock** | Count of completed units of a Design ready to sell (`En taller`). Incremented by Builds and manual adjustments, decremented by Sales. | ready inventory | `4 en taller` for `Collar Perla Barroca` |
| **Sale** | A completed direct (`Venta directa`) or wholesale (`Venta a local`) sale of one or more finished units, snapshotting unit price and unit material cost at the time of sale (supports Undo). | order, checkout | Sold `2 × Collar Perla Barroca` direct for `$48.000` (`+$31.200` profit) |
| **Local Stock** | Finished units of a Design left at a store on consignment (`En el local`, `designs.local_stock_qty`). Remains unpaid inventory until marked sold (`Se vendió`) or brought back (`Traer`). | showroom stock, consignment | `3 en el local` of `Collar Perla Barroca` |
| **Commission** | A direct client order (`Encargo`) for either an existing catalog Design or a one-off custom piece (`A medida`). Flows `Por armar` → `Lista` (deducting materials) → `Entregado` (recording a direct Sale). | custom order, pedido | `Martina G.` ordered `Pulsera piedra verde` (`A medida`) |
| **Shop Expense** | An optional non-material business expense (`Gasto extra`: packaging, shipping, or store fees) deducted from accumulated net profit and cash balance. | overhead, gasto | `Bolsitas y tarjetas` for `$18.000` |

## Integer Representation Rules

To guarantee deterministic arithmetic across D1 SQLite, TypeScript, and property/model tests with zero floating-point drift:

- **Quantities (`qty_millis`)**: Stored as signed integers in thousandths of a unit (`1000 = 1.000` unit, e.g., `12.5 cm` = `12500`).
- **Costs (`cost_micros`)**: Stored as integers in ten-thousandths of a currency unit (`10000 = $1.0000`, e.g., `$0.008` per jump ring = `80`).
