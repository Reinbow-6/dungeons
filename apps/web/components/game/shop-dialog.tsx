"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  STANDARD_SHOP_ITEMS,
  StandardWeaponIdSchema,
  type Character,
  type ShopItemCategory,
} from "@dungeons/rules";
import { listPurchasableSrdEquipment } from "@dungeons/srd";
import {
  AlertTriangleIcon,
  BackpackIcon,
  CoinsIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShoppingBagIcon,
  StoreIcon,
  XIcon,
} from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ShopTradePayload {
  itemId: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
}

export interface ShopDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character | null;
  inCombat?: boolean;
  busy?: boolean;
  onBuy: (item: ShopTradePayload) => Promise<void>;
  onSell: (item: ShopTradePayload) => Promise<void>;
}

type ShopTab = "buy" | "sell";
type FilterCategory = "all" | "weapon" | "armor" | "consumable" | "gear";

interface MergedShopEntry {
  id: string;
  canonicalKey: string;
  nameEs: string;
  searchAlias: string;
  filterCategory: Exclude<FilterCategory, "all">;
  categoryLabelEs: string;
  goldPrice: number;
  descriptionEs: string;
  source: "core" | "srd";
}

const SRD_TO_CANONICAL_ID: Record<string, string> = {
  "padded-armor": "padded",
  "leather-armor": "leather",
  "studded-leather-armor": "studded-leather",
  "hide-armor": "hide",
  "half-plate-armor": "half-plate",
  "splint-armor": "splint",
  "plate-armor": "plate",
  rope: "rope-hempen",
  arrows: "arrows-20",
};

const SUPPORTED_WEAPON_IDS = new Set<string>(StandardWeaponIdSchema.options);

const CONSUMABLE_SRD_IDS = new Set([
  "acid",
  "alchemists-fire",
  "antitoxin",
  "holy-water",
  "oil",
  "poison-basic",
  "potion-of-healing",
  "rations",
]);

const CATEGORY_FILTER_TABS: ReadonlyArray<{
  id: FilterCategory;
  labelEs: string;
}> = [
  { id: "all", labelEs: "Todos" },
  { id: "weapon", labelEs: "Armas y munición" },
  { id: "armor", labelEs: "Armaduras y escudos" },
  { id: "consumable", labelEs: "Consumibles" },
  { id: "gear", labelEs: "Equipo y herramientas" },
];

const CORE_CATEGORY_LABELS: Record<ShopItemCategory, string> = {
  weapon: "Arma",
  armor: "Armadura",
  shield: "Escudo",
  consumable: "Consumible",
  gear: "Equipo de aventura",
};

function mapCoreCategoryToFilter(
  category: ShopItemCategory,
): Exclude<FilterCategory, "all"> {
  if (category === "shield") return "armor";
  return category;
}

function mapSrdCategoryToFilter(
  index: string,
  categoryEs: string,
): Exclude<FilterCategory, "all"> {
  if (CONSUMABLE_SRD_IDS.has(index)) return "consumable";
  const lower = categoryEs.toLowerCase();
  if (lower.includes("arma") || lower.includes("munición")) return "weapon";
  if (lower.includes("armadura") || lower.includes("escudo")) return "armor";
  return "gear";
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function buildMergedShopCatalog(): {
  items: MergedShopEntry[];
  byKey: Map<string, MergedShopEntry>;
} {
  const byKey = new Map<string, MergedShopEntry>();
  const items: MergedShopEntry[] = [];

  for (const core of Object.values(STANDARD_SHOP_ITEMS)) {
    const canonicalKey = core.id.trim().toLowerCase();
    const entry: MergedShopEntry = {
      id: core.id,
      canonicalKey,
      nameEs: core.nameEs,
      searchAlias: normalizeSearch(`${core.id} ${core.nameEs}`),
      filterCategory: mapCoreCategoryToFilter(core.category),
      categoryLabelEs: CORE_CATEGORY_LABELS[core.category],
      goldPrice: Math.max(1, Math.round(core.goldPrice)),
      descriptionEs: core.descriptionEs,
      source: "core",
    };
    byKey.set(canonicalKey, entry);
    items.push(entry);
  }

  for (const srd of listPurchasableSrdEquipment()) {
    const rawId = srd.index.trim().toLowerCase();
    const canonicalKey = SRD_TO_CANONICAL_ID[rawId] ?? rawId;
    if (byKey.has(canonicalKey)) {
      continue;
    }
    const filterCategory = mapSrdCategoryToFilter(rawId, srd.categoryEs);
    if (
      filterCategory === "weapon" &&
      srd.damageDice !== null &&
      !SUPPORTED_WEAPON_IDS.has(canonicalKey)
    ) {
      continue;
    }
    const entry: MergedShopEntry = {
      id: srd.index,
      canonicalKey,
      nameEs: srd.nameEs,
      searchAlias: normalizeSearch(
        `${srd.index} ${srd.name} ${srd.nameEs} ${srd.categoryEs}`,
      ),
      filterCategory,
      categoryLabelEs: srd.categoryEs,
      goldPrice: Math.max(1, Math.round(srd.goldPrice)),
      descriptionEs: srd.descriptionEs,
      source: "srd",
    };
    byKey.set(canonicalKey, entry);
    byKey.set(rawId, entry);
    items.push(entry);
  }

  items.sort((a, b) => {
    if (a.source !== b.source) return a.source === "core" ? -1 : 1;
    return a.nameEs.localeCompare(b.nameEs, "es");
  });

  return { items, byKey };
}

const MERGED_SHOP_CATALOG = buildMergedShopCatalog();

function computeSellUnitPrice(itemId: string, itemName: string): {
  unitPrice: number;
  knownCatalogPrice: number | null;
} {
  const normalizedId = itemId.trim().toLowerCase();
  const canonical = SRD_TO_CANONICAL_ID[normalizedId] ?? normalizedId;
  const matchById =
    MERGED_SHOP_CATALOG.byKey.get(canonical) ??
    MERGED_SHOP_CATALOG.byKey.get(normalizedId);

  if (matchById) {
    return {
      unitPrice: Math.max(1, Math.floor(matchById.goldPrice / 2)),
      knownCatalogPrice: matchById.goldPrice,
    };
  }

  const normalizedName = normalizeSearch(itemName);
  const matchByName = MERGED_SHOP_CATALOG.items.find(
    (entry) => normalizeSearch(entry.nameEs) === normalizedName,
  );
  if (matchByName) {
    return {
      unitPrice: Math.max(1, Math.floor(matchByName.goldPrice / 2)),
      knownCatalogPrice: matchByName.goldPrice,
    };
  }

  return {
    unitPrice: 1,
    knownCatalogPrice: null,
  };
}

export function ShopDialog({
  open,
  onOpenChange,
  character,
  inCombat = false,
  busy = false,
  onBuy,
  onSell,
}: ShopDialogProps) {
  if (!character) return null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          role="dialog"
          aria-modal="true"
          aria-labelledby="shop-dialog-title"
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(95vw,58rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-none border border-border bg-background text-xs text-foreground shadow-2xl outline-none transition-all duration-200 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
        >
          <ShopContent
            key={character.id}
            character={character}
            inCombat={inCombat}
            busy={busy}
            onBuy={onBuy}
            onSell={onSell}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ShopContent({
  character,
  inCombat,
  busy,
  onBuy,
  onSell,
}: {
  character: Character;
  inCombat: boolean;
  busy: boolean;
  onBuy: (item: ShopTradePayload) => Promise<void>;
  onSell: (item: ShopTradePayload) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = React.useState<ShopTab>("buy");
  const [categoryFilter, setCategoryFilter] =
    React.useState<FilterCategory>("all");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [quantities, setQuantities] = React.useState<Record<string, number>>(
    {},
  );
  const [pendingItemId, setPendingItemId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const gold = character.gold ?? 0;
  const normalizedQuery = normalizeSearch(searchQuery);

  const filteredCatalog = React.useMemo(() => {
    return MERGED_SHOP_CATALOG.items.filter((entry) => {
      if (
        categoryFilter !== "all" &&
        entry.filterCategory !== categoryFilter
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        entry.searchAlias.includes(normalizedQuery) ||
        normalizeSearch(entry.descriptionEs).includes(normalizedQuery)
      );
    });
  }, [categoryFilter, normalizedQuery]);

  const sellableInventory = React.useMemo(() => {
    return character.inventory
      .filter((item) => item.quantity > 0)
      .filter((item) => {
        if (!normalizedQuery) return true;
        return (
          normalizeSearch(item.name).includes(normalizedQuery) ||
          normalizeSearch(item.itemId).includes(normalizedQuery)
        );
      });
  }, [character.inventory, normalizedQuery]);

  function getQty(key: string, maxQty = 99): number {
    const stored = quantities[key] ?? 1;
    return Math.max(1, Math.min(maxQty, stored));
  }

  function updateQty(key: string, nextQty: number, maxQty = 99) {
    const clamped = Math.max(1, Math.min(maxQty, nextQty));
    setQuantities((prev) => ({ ...prev, [key]: clamped }));
  }

  async function handleBuyItem(entry: MergedShopEntry) {
    if (inCombat || busy || pendingItemId !== null) return;
    const quantity = getQty(`buy:${entry.id}`, 99);
    const totalPrice = entry.goldPrice * quantity;
    if (gold < totalPrice) return;

    setErrorMsg(null);
    setPendingItemId(entry.id);
    try {
      await onBuy({
        itemId: entry.id,
        itemName: entry.nameEs,
        quantity,
        unitPrice: entry.goldPrice,
      });
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : `No se pudo comprar ${entry.nameEs}.`,
      );
    } finally {
      setPendingItemId(null);
    }
  }

  async function handleSellItem(
    itemId: string,
    itemName: string,
    ownedQty: number,
    unitPrice: number,
  ) {
    if (inCombat || busy || pendingItemId !== null) return;
    const quantity = getQty(`sell:${itemId}`, ownedQty);
    if (quantity <= 0 || quantity > ownedQty) return;

    setErrorMsg(null);
    setPendingItemId(itemId);
    try {
      await onSell({
        itemId,
        itemName,
        quantity,
        unitPrice,
      });
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : `No se pudo vender ${itemName}.`,
      );
    } finally {
      setPendingItemId(null);
    }
  }

  const isBusy = busy || pendingItemId !== null;

  return (
    <>
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card/90 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StoreIcon className="size-4 text-primary" />
            <Dialog.Title
              id="shop-dialog-title"
              className="font-serif text-base font-semibold tracking-tight text-foreground"
            >
              Tienda y mercado · {character.name}
            </Dialog.Title>
          </div>
          <Dialog.Description className="mt-0.5 text-[11px] text-muted-foreground">
            Catálogo SRD 5.2.1 · Precios enteros en piezas de oro (po) · Venta
            al 50% (mín. 1 po)
          </Dialog.Description>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-none border border-amber-500/45 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-bold text-amber-700 dark:text-amber-300">
            <CoinsIcon className="size-3.5" />
            <span>{gold.toLocaleString("es-AR")} po</span>
          </div>
          <Dialog.Close
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Cerrar tienda"
                className="rounded-none border border-border/70 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-4" />
              </Button>
            }
          />
        </div>
      </div>

      {/* Combat Lock Banner */}
      {inCombat && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rose-500/45 bg-rose-500/12 px-5 py-2.5 text-[11.5px] font-medium text-rose-700 dark:text-rose-300">
          <ShieldAlertIcon className="size-4 shrink-0" />
          <span>
            Combate activo: la tienda está bloqueada hasta que finalice el
            enfrentamiento. Podés consultar precios pero no comprar ni vender.
          </span>
        </div>
      )}

      {/* Buy / Sell Tabs + Search */}
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border bg-muted/35 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setActiveTab("buy")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-medium transition-colors",
                activeTab === "buy"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <ShoppingBagIcon className="size-3.5" />
              <span>Comprar ({filteredCatalog.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("sell")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-medium transition-colors",
                activeTab === "sell"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <BackpackIcon className="size-3.5" />
              <span>
                Vender (
                {character.inventory.filter((i) => i.quantity > 0).length})
              </span>
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === "buy"
                  ? "Buscar equipo, arma o poción..."
                  : "Filtrar tu inventario..."
              }
              className="h-8 rounded-none border border-border bg-background pl-8 text-xs"
            />
          </div>
        </div>

        {activeTab === "buy" && (
          <div className="flex flex-wrap gap-1">
            {CATEGORY_FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={cn(
                  "rounded-none border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  categoryFilter === tab.id
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.labelEs}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Catalog / Inventory */}
      <div className="flex-1 overflow-y-auto px-5 py-3.5">
        {errorMsg && (
          <div className="mb-3 flex items-center gap-2 rounded-none border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
            <AlertTriangleIcon className="size-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {activeTab === "buy" ? (
          filteredCatalog.length === 0 ? (
            <div className="rounded-none border border-dashed border-border bg-card/40 p-6 text-center text-muted-foreground">
              No hay objetos que coincidan con tu búsqueda en esta categoría.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {filteredCatalog.map((entry) => {
                const qty = getQty(`buy:${entry.id}`, 99);
                const totalPrice = entry.goldPrice * qty;
                const affordable = gold >= totalPrice;
                const rowPending = pendingItemId === entry.id;

                return (
                  <div
                    key={entry.id}
                    className="flex flex-col justify-between gap-3 rounded-none border border-border bg-card/70 p-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {entry.nameEs}
                        </span>
                        <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                          {entry.categoryLabelEs}
                        </span>
                        <span className="font-mono text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                          {entry.goldPrice} po c/u
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {entry.descriptionEs}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                      <div className="flex items-center border border-border bg-background">
                        <button
                          type="button"
                          aria-label={`Disminuir cantidad de ${entry.nameEs}`}
                          disabled={qty <= 1 || isBusy}
                          onClick={() =>
                            updateQty(`buy:${entry.id}`, qty - 1, 99)
                          }
                          className="inline-flex size-7 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <MinusIcon className="size-3" />
                        </button>
                        <span className="w-8 text-center font-mono text-xs font-semibold tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Aumentar cantidad de ${entry.nameEs}`}
                          disabled={qty >= 99 || isBusy}
                          onClick={() =>
                            updateQty(`buy:${entry.id}`, qty + 1, 99)
                          }
                          className="inline-flex size-7 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <PlusIcon className="size-3" />
                        </button>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        className="min-w-28 rounded-none font-mono text-[11px]"
                        disabled={inCombat || !affordable || isBusy}
                        onClick={() => void handleBuyItem(entry)}
                      >
                        {rowPending
                          ? "Comprando..."
                          : !affordable
                            ? `Falta oro (${totalPrice} po)`
                            : `Comprar · ${totalPrice} po`}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : sellableInventory.length === 0 ? (
          <div className="rounded-none border border-dashed border-border bg-card/40 p-6 text-center text-muted-foreground">
            {character.inventory.length === 0
              ? "Tu mochila está vacía."
              : "Ningún objeto del inventario coincide con el filtro."}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {sellableInventory.map((item) => {
              const { unitPrice, knownCatalogPrice } = computeSellUnitPrice(
                item.itemId,
                item.name,
              );
              const qty = getQty(`sell:${item.itemId}`, item.quantity);
              const totalGain = unitPrice * qty;
              const rowPending = pendingItemId === item.itemId;

              return (
                <div
                  key={item.itemId}
                  className="flex flex-col justify-between gap-3 rounded-none border border-border bg-card/70 p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {item.name}
                      </span>
                      <span className="rounded-none border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                        En mochila: ×{item.quantity}
                      </span>
                      {item.equipped && (
                        <span className="rounded-none border border-sky-500/45 bg-sky-500/12 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-700 dark:text-sky-300">
                          Equipado
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Valor de recompra (50%):{" "}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                        {unitPrice} po c/u
                      </strong>
                      {knownCatalogPrice !== null
                        ? ` (precio nuevo: ${knownCatalogPrice} po)`
                        : " (tasación mínima estándar)"}
                      {item.equipped
                        ? " · Si vendés la última unidad se desequipará."
                        : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                    <div className="flex items-center border border-border bg-background">
                      <button
                        type="button"
                        aria-label={`Disminuir cantidad a vender de ${item.name}`}
                        disabled={qty <= 1 || isBusy}
                        onClick={() =>
                          updateQty(
                            `sell:${item.itemId}`,
                            qty - 1,
                            item.quantity,
                          )
                        }
                        className="inline-flex size-7 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                      >
                        <MinusIcon className="size-3" />
                      </button>
                      <span className="w-8 text-center font-mono text-xs font-semibold tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Aumentar cantidad a vender de ${item.name}`}
                        disabled={qty >= item.quantity || isBusy}
                        onClick={() =>
                          updateQty(
                            `sell:${item.itemId}`,
                            qty + 1,
                            item.quantity,
                          )
                        }
                        className="inline-flex size-7 items-center justify-center rounded-none text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                      >
                        <PlusIcon className="size-3" />
                      </button>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-w-28 rounded-none font-mono text-[11px]"
                      disabled={inCombat || isBusy}
                      onClick={() =>
                        void handleSellItem(
                          item.itemId,
                          item.name,
                          item.quantity,
                          unitPrice,
                        )
                      }
                    >
                      {rowPending
                        ? "Vendiendo..."
                        : `Vender · +${totalGain} po`}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-card/85 px-5 py-2.5">
        <span className="font-mono text-[10.5px] text-muted-foreground">
          {activeTab === "buy"
            ? `${MERGED_SHOP_CATALOG.items.length} artículos disponibles · Moneda única: po`
            : `${character.inventory.filter((i) => i.quantity > 0).length} artículos en inventario`}
        </span>
        <Dialog.Close
          render={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-none"
            >
              Cerrar
            </Button>
          }
        />
      </div>
    </>
  );
}
