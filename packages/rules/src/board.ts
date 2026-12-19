import { getEffectiveSpeed, hasOpportunityAttackImmunity } from './effects.js';
import { applyDelta, type EventSource, type GameEvent } from './events.js';
import { getConditionsEffects } from './modifiers.js';
import type { ResolverContext } from './resolvers.js';
import type {
  AoeShape,
  BoardTileKind,
  CombatBoard,
  CombatState,
  Combatant,
  CombatantKind,
  GameState,
  GridPosition,
} from './types.js';

const GRID_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DEFAULT_BOARD_COLS = 10;
const DEFAULT_BOARD_ROWS = 8;
const WIDE_BOARD_COLS = 12;

export type GridDistanceBand = 'same' | 'melee' | 'near' | 'far';

export interface GridDistanceResult {
  squares: number;
  feet: number;
  meters: number;
  metersLabelEs: string;
  band: GridDistanceBand;
}

export function formatGridCoord(pos: GridPosition): string {
  const col = GRID_LETTERS[pos.x] ?? '?';
  return `${col}${pos.y + 1}`;
}

export function parseGridCoord(raw: string): GridPosition | null {
  const match = raw.trim().toUpperCase().match(/^([A-Z])(\d{1,2})$/);
  if (!match) return null;
  const colChar = match[1]!;
  const rowNum = Number(match[2]);
  const x = GRID_LETTERS.indexOf(colChar);
  const y = rowNum - 1;
  if (x < 0 || x > 23 || !Number.isInteger(y) || y < 0 || y > 23) {
    return null;
  }
  return { x, y };
}

export function formatMetersLabelEs(squares: number): string {
  const meters = squares * 1.5;
  return Number.isInteger(meters)
    ? `${meters} m`
    : `${meters.toFixed(1).replace('.', ',')} m`;
}

/**
 * Standard 5e grid distance (Chebyshev: diagonals cost 5 ft / 1.5 m).
 */
export function measureGridDistance(
  from: GridPosition,
  to: GridPosition,
): GridDistanceResult {
  const squares = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  const feet = squares * 5;
  const meters = squares * 1.5;
  const band: GridDistanceBand =
    squares === 0
      ? 'same'
      : squares === 1
        ? 'melee'
        : squares <= 6
          ? 'near'
          : 'far';
  return {
    squares,
    feet,
    meters,
    metersLabelEs: formatMetersLabelEs(squares),
    band,
  };
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(val)));
}

function findNearestFreeCell(
  target: GridPosition,
  cols: number,
  rows: number,
  occupied: ReadonlySet<string>,
): GridPosition {
  const clamped: GridPosition = {
    x: clampInt(target.x, 0, cols - 1),
    y: clampInt(target.y, 0, rows - 1),
  };
  if (!occupied.has(`${clamped.x},${clamped.y}`)) {
    return clamped;
  }

  for (let radius = 1; radius < Math.max(cols, rows); radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const x = clamped.x + dx;
        const y = clamped.y + dy;
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        if (!occupied.has(`${x},${y}`)) {
          return { x, y };
        }
      }
    }
  }
  return clamped;
}

/**
 * Computes deterministic, collision-free starting coordinates for combatants:
 * PCs and allies on the left third, enemies and neutrals on the right third.
 */
export function createInitialBoardLayout(
  combatants: readonly Combatant[],
  options?: { cols?: number; rows?: number },
): { board: CombatBoard; positions: Record<string, GridPosition> } {
  const defaultCols =
    combatants.length > 8 ? WIDE_BOARD_COLS : DEFAULT_BOARD_COLS;
  const cols = clampInt(options?.cols ?? defaultCols, 4, 24);
  const rows = clampInt(options?.rows ?? DEFAULT_BOARD_ROWS, 4, 24);
  const board: CombatBoard = { cols, rows, cellFeet: 5 };

  const occupied = new Set<string>();
  const positions: Record<string, GridPosition> = {};

  const friendly = combatants.filter(
    (c) => c.kind === 'pc' || c.kind === 'ally',
  );
  const hostile = combatants.filter(
    (c) => c.kind !== 'pc' && c.kind !== 'ally',
  );

  const placeGroup = (
    group: readonly Combatant[],
    baseCol: number,
    colStep: number,
  ) => {
    const usableRows = Math.max(1, rows - 2);
    group.forEach((c, idx) => {
      const colLayer = Math.floor(idx / usableRows);
      const rowSlot = idx % usableRows;
      const groupInLayer = Math.min(
        usableRows,
        group.length - colLayer * usableRows,
      );
      const startY = Math.max(0, Math.floor((rows - groupInLayer) / 2));
      const preferred: GridPosition = {
        x: clampInt(baseCol + colLayer * colStep, 0, cols - 1),
        y: clampInt(startY + rowSlot, 0, rows - 1),
      };
      const pos = findNearestFreeCell(preferred, cols, rows, occupied);
      occupied.add(`${pos.x},${pos.y}`);
      positions[c.id] = pos;
    });
  };

  const leftCol = cols >= 6 ? 1 : 0;
  const rightCol = cols >= 6 ? cols - 2 : cols - 1;
  placeGroup(friendly, leftCol, 1);
  placeGroup(hostile, rightCol, -1);

  return { board, positions };
}

/**
 * Ensures `combat` has a valid `board` and every combatant has a collision-free
 * `position`, preserving any existing coordinates.
 */
export function ensureCombatBoard(combat: CombatState): CombatState {
  const existingBoard = combat.board;
  const fallbackCols =
    combat.combatants.length > 8 ? WIDE_BOARD_COLS : DEFAULT_BOARD_COLS;
  const cols = clampInt(existingBoard?.cols ?? fallbackCols, 4, 24);
  const rows = clampInt(existingBoard?.rows ?? DEFAULT_BOARD_ROWS, 4, 24);

  const board: CombatBoard = {
    cols,
    rows,
    cellFeet: 5,
    ...(existingBoard?.tiles ? { tiles: { ...existingBoard.tiles } } : {}),
    ...(existingBoard?.enforceRange !== undefined
      ? { enforceRange: existingBoard.enforceRange }
      : {}),
    ...(existingBoard?.lastAoeOverlay
      ? {
          lastAoeOverlay: {
            ...existingBoard.lastAoeOverlay,
            cells: existingBoard.lastAoeOverlay.cells.map((c) => ({ ...c })),
          },
        }
      : {}),
  };

  const occupied = new Set<string>();
  const combatantsWithPos: Combatant[] = [];
  const missing: Combatant[] = [];

  for (const c of combat.combatants) {
    if (
      c.position &&
      c.position.x >= 0 &&
      c.position.x < cols &&
      c.position.y >= 0 &&
      c.position.y < rows &&
      !occupied.has(`${c.position.x},${c.position.y}`)
    ) {
      occupied.add(`${c.position.x},${c.position.y}`);
      combatantsWithPos.push({ ...c, position: { ...c.position } });
    } else {
      missing.push(c);
      combatantsWithPos.push({ ...c });
    }
  }

  if (missing.length > 0) {
    const layout = createInitialBoardLayout(combat.combatants, { cols, rows });
    const byId = new Map(combatantsWithPos.map((c) => [c.id, c]));
    for (const m of missing) {
      const target = byId.get(m.id);
      if (!target) continue;
      const seed = m.position ?? layout.positions[m.id] ?? { x: 0, y: 0 };
      const free = findNearestFreeCell(seed, cols, rows, occupied);
      occupied.add(`${free.x},${free.y}`);
      target.position = free;
    }
  }

  return {
    ...combat,
    board,
    combatants: combatantsWithPos,
  };
}

export type BoardActionErrorCode =
  | 'NO_ACTIVE_COMBAT'
  | 'COMBATANT_NOT_FOUND'
  | 'COMBATANT_DEFEATED'
  | 'OUT_OF_BOUNDS'
  | 'CELL_OCCUPIED'
  | 'TILE_BLOCKED'
  | 'PATH_BLOCKED'
  | 'INSUFFICIENT_MOVEMENT'
  | 'INVALID_BOARD_INPUT';

export interface OpportunityAttackTrigger {
  attackerId: string;
  attackerName: string;
  attackerKind: CombatantKind;
  targetId: string;
  targetName: string;
  reachFeet: number;
}

export type MovementPathResult =
  | {
      reachable: true;
      path: GridPosition[];
      costFeet: number;
      difficultSquares: number;
    }
  | { reachable: false };

function areCombatantsHostile(a: Combatant, b: Combatant): boolean {
  const aFriendly = a.kind === 'pc' || a.kind === 'ally';
  const bFriendly = b.kind === 'pc' || b.kind === 'ally';
  if (a.kind === 'neutral' || b.kind === 'neutral') return false;
  return aFriendly !== bFriendly;
}

/**
 * Shortest-path Dijkstra on a small 5e Chebyshev grid (8-directional moves).
 * Obstacles and undefeated hostile combatants block passage.
 * Entering `difficult`, `water`, or a friendly-occupied cell costs 10 ft instead of 5 ft.
 */
export function findMovementPath(
  board: CombatBoard,
  combatants: readonly Combatant[],
  mover: Combatant,
  from: GridPosition,
  to: GridPosition,
): MovementPathResult {
  if (from.x === to.x && from.y === to.y) {
    return { reachable: true, path: [{ ...from }], costFeet: 0, difficultSquares: 0 };
  }

  const cols = board.cols;
  const rows = board.rows;
  const tiles = board.tiles ?? {};
  const hostileCells = new Set<string>();
  const friendlyCells = new Set<string>();
  for (const c of combatants) {
    if (c.defeated || c.id === mover.id || !c.position) continue;
    const key = `${c.position.x},${c.position.y}`;
    if (areCombatantsHostile(mover, c)) {
      hostileCells.add(key);
    } else if (c.kind !== 'neutral') {
      friendlyCells.add(key);
    }
  }

  const keyOf = (x: number, y: number) => `${x},${y}`;
  const startKey = keyOf(from.x, from.y);
  const goalKey = keyOf(to.x, to.y);

  const dist = new Map<string, { cost: number; difficult: number }>();
  const prev = new Map<string, GridPosition>();
  const visited = new Set<string>();
  const queue: Array<{ pos: GridPosition; cost: number; difficult: number }> = [
    { pos: { ...from }, cost: 0, difficult: 0 },
  ];
  dist.set(startKey, { cost: 0, difficult: 0 });

  while (queue.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i += 1) {
      if (queue[i]!.cost < queue[bestIdx]!.cost) {
        bestIdx = i;
      }
    }
    const current = queue.splice(bestIdx, 1)[0]!;
    const curKey = keyOf(current.pos.x, current.pos.y);
    if (visited.has(curKey)) continue;
    visited.add(curKey);

    if (curKey === goalKey) {
      const path: GridPosition[] = [{ ...to }];
      let walk = goalKey;
      while (walk !== startKey) {
        const p = prev.get(walk);
        if (!p) break;
        path.unshift({ ...p });
        walk = keyOf(p.x, p.y);
      }
      return {
        reachable: true,
        path,
        costFeet: current.cost,
        difficultSquares: current.difficult,
      };
    }

    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const nx = current.pos.x + dx;
        const ny = current.pos.y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const nKey = keyOf(nx, ny);
        if (visited.has(nKey)) continue;
        if (tiles[nKey] === 'obstacle') continue;
        if (hostileCells.has(nKey)) continue;

        const isDifficult =
          tiles[nKey] === 'difficult' ||
          tiles[nKey] === 'water' ||
          friendlyCells.has(nKey);
        const stepCost = isDifficult ? 10 : 5;
        const nextCost = current.cost + stepCost;
        const nextDifficult = current.difficult + (isDifficult ? 1 : 0);
        const known = dist.get(nKey);
        if (!known || nextCost < known.cost) {
          dist.set(nKey, { cost: nextCost, difficult: nextDifficult });
          prev.set(nKey, { x: current.pos.x, y: current.pos.y });
          queue.push({ pos: { x: nx, y: ny }, cost: nextCost, difficult: nextDifficult });
        }
      }
    }
  }

  return { reachable: false };
}

function getCombatantMeleeReachFeet(combatant: Combatant): number {
  let maxReach = 5;
  for (const atk of combatant.attacks) {
    if (atk.kind === 'ranged') continue;
    if (atk.reachFeet && atk.reachFeet > maxReach) {
      maxReach = atk.reachFeet;
    }
  }
  return maxReach;
}

/**
 * SRD 5.2.1: detects opposing combatants whose melee reach the mover exits
 * along `path`, skipping movers protected by Disengage and threateners without
 * a reaction or who are incapacitated.
 */
export function detectOpportunityAttacks(
  combat: CombatState,
  mover: Combatant,
  path: readonly GridPosition[],
  state: GameState,
): OpportunityAttackTrigger[] {
  if (path.length < 2) return [];
  const moverChar =
    mover.kind === 'pc' && mover.actorId
      ? state.characters[mover.actorId]
      : undefined;
  const moverEffects = moverChar?.activeEffects ?? mover.activeEffects ?? [];
  if (hasOpportunityAttackImmunity(moverEffects)) {
    return [];
  }

  const triggers: OpportunityAttackTrigger[] = [];
  for (const threat of combat.combatants) {
    if (threat.defeated || threat.id === mover.id || !threat.position) continue;
    if (!areCombatantsHostile(mover, threat)) continue;
    if (threat.reactionUsed) continue;
    const threatChar =
      threat.kind === 'pc' && threat.actorId
        ? state.characters[threat.actorId]
        : undefined;
    const threatConds = threatChar?.conditions ?? threat.conditions ?? [];
    if (getConditionsEffects(threatConds, 0).isIncapacitated) continue;

    const reachFeet = getCombatantMeleeReachFeet(threat);
    let provoked = false;
    for (let i = 0; i < path.length - 1; i += 1) {
      const before = measureGridDistance(threat.position, path[i]!).feet;
      const after = measureGridDistance(threat.position, path[i + 1]!).feet;
      if (before <= reachFeet && after > reachFeet) {
        provoked = true;
        break;
      }
    }
    if (provoked) {
      triggers.push({
        attackerId: threat.id,
        attackerName: threat.name,
        attackerKind: threat.kind,
        targetId: mover.id,
        targetName: mover.name,
        reachFeet,
      });
    }
  }
  return triggers;
}

export type MoveCombatantResult =
  | {
      ok: true;
      nextState: GameState;
      event: GameEvent;
      combatant: Combatant;
      from: GridPosition;
      to: GridPosition;
      distance: GridDistanceResult;
      costFeet: number;
      difficultSquares: number;
      movementRemainingAfter: number;
      opportunityAttackTriggers: OpportunityAttackTrigger[];
    }
  | {
      ok: false;
      code: BoardActionErrorCode;
      messageEs: string;
    };

export function moveCombatantOnBoard(
  state: GameState,
  input: {
    combatantId: string;
    to: GridPosition;
    actorId?: string;
    source?: EventSource;
    ignoreMovementLimit?: boolean;
    forced?: boolean;
  },
  ctx: Pick<ResolverContext, 'createId' | 'now'>,
): MoveCombatantResult {
  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo para mover fichas.',
    };
  }

  const normalizedCombat = ensureCombatBoard(state.combat);
  const board = normalizedCombat.board!;
  const targetIdx = normalizedCombat.combatants.findIndex(
    (c) => c.id === input.combatantId || c.actorId === input.combatantId,
  );
  if (targetIdx < 0) {
    return {
      ok: false,
      code: 'COMBATANT_NOT_FOUND',
      messageEs: `No se encontró el combatiente "${input.combatantId}" en el tablero.`,
    };
  }

  const combatant = normalizedCombat.combatants[targetIdx]!;
  if (combatant.defeated) {
    return {
      ok: false,
      code: 'COMBATANT_DEFEATED',
      messageEs: `${combatant.name} está derrotado y no puede moverse en el tablero.`,
    };
  }

  if (
    !Number.isInteger(input.to.x) ||
    !Number.isInteger(input.to.y) ||
    input.to.x < 0 ||
    input.to.y < 0 ||
    input.to.x >= board.cols ||
    input.to.y >= board.rows
  ) {
    return {
      ok: false,
      code: 'OUT_OF_BOUNDS',
      messageEs: `La casilla (${input.to.x}, ${input.to.y}) está fuera de la grilla ${board.cols}×${board.rows}.`,
    };
  }

  const occupant = normalizedCombat.combatants.find(
    (c) =>
      !c.defeated &&
      c.id !== combatant.id &&
      c.position &&
      c.position.x === input.to.x &&
      c.position.y === input.to.y,
  );
  if (occupant) {
    return {
      ok: false,
      code: 'CELL_OCCUPIED',
      messageEs: `La casilla ${formatGridCoord(input.to)} está ocupada por ${occupant.name}.`,
    };
  }

  const from = combatant.position ?? { x: 0, y: 0 };
  const to = { x: input.to.x, y: input.to.y };
  const destTile = board.tiles?.[`${to.x},${to.y}`];
  if (destTile === 'obstacle') {
    return {
      ok: false,
      code: 'TILE_BLOCKED',
      messageEs: `La casilla ${formatGridCoord(to)} es un obstáculo intransitable.`,
    };
  }

  const moverChar =
    combatant.kind === 'pc' && combatant.actorId
      ? state.characters[combatant.actorId]
      : undefined;
  const effectiveSpeed = getEffectiveSpeed({
    speed: moverChar?.speed ?? combatant.speed ?? 30,
    conditions: moverChar?.conditions ?? combatant.conditions ?? [],
    exhaustionLevel: moverChar?.exhaustionLevel,
    activeEffects: moverChar?.activeEffects ?? combatant.activeEffects ?? [],
    equippedArmorId: moverChar?.equippedArmorId,
    abilities: moverChar?.abilities ?? combatant.abilities,
  }).effectiveSpeed;
  const availableFeet = combatant.movementRemaining ?? effectiveSpeed;

  const distance = measureGridDistance(from, to);
  let costFeet = 0;
  let difficultSquares = 0;
  let path: GridPosition[] = [from, to];
  let opportunityAttackTriggers: OpportunityAttackTrigger[] = [];

  if (!input.forced && (from.x !== to.x || from.y !== to.y)) {
    const pathResult = findMovementPath(
      board,
      normalizedCombat.combatants,
      combatant,
      from,
      to,
    );
    if (!pathResult.reachable) {
      return {
        ok: false,
        code: 'PATH_BLOCKED',
        messageEs: `No hay ruta libre desde ${formatGridCoord(from)} hasta ${formatGridCoord(to)} (obstáculos o enemigos bloquean el paso).`,
      };
    }
    path = pathResult.path;
    costFeet = pathResult.costFeet;
    difficultSquares = pathResult.difficultSquares;
    if (!input.ignoreMovementLimit && costFeet > availableFeet) {
      const reqLabel = formatMetersLabelEs(costFeet / 5);
      const availLabel = formatMetersLabelEs(availableFeet / 5);
      const diffNote =
        difficultSquares > 0
          ? ` (incluye ${difficultSquares} casilla(s) de terreno difícil con coste doble)`
          : '';
      return {
        ok: false,
        code: 'INSUFFICIENT_MOVEMENT',
        messageEs: `${combatant.name} no tiene movimiento suficiente: requiere ${reqLabel}${diffNote}, disponible ${availLabel}. Usá la acción Correr (Dash) para duplicar la velocidad.`,
      };
    }
    opportunityAttackTriggers = detectOpportunityAttacks(
      normalizedCombat,
      combatant,
      path,
      state,
    );
  }

  const movementRemainingAfter =
    input.forced || input.ignoreMovementLimit
      ? availableFeet
      : Math.max(0, availableFeet - costFeet);

  const nextCombatants = normalizedCombat.combatants.map((c, idx) =>
    idx === targetIdx
      ? { ...c, position: to, movementRemaining: movementRemainingAfter }
      : c,
  );
  const existingPending = normalizedCombat.pendingOpportunityAttacks ?? [];
  const mergedPending = [...existingPending];
  for (const trig of opportunityAttackTriggers) {
    if (
      !mergedPending.some(
        (p) => p.attackerId === trig.attackerId && p.targetId === trig.targetId,
      )
    ) {
      mergedPending.push({
        attackerId: trig.attackerId,
        targetId: trig.targetId,
        reachFeet: trig.reachFeet,
      });
    }
  }
  const nextBoard: CombatBoard =
    !input.forced
      ? { ...board, enforceRange: true }
      : { ...board };
  const nextCombat: CombatState = {
    ...normalizedCombat,
    board: nextBoard,
    combatants: nextCombatants,
    ...(mergedPending.length > 0
      ? { pendingOpportunityAttacks: mergedPending }
      : {}),
  };

  const nextSeq = state.lastSeq + 1;
  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'BOARD_TOKEN_MOVED',
    source: input.source ?? 'engine',
    visibility: 'public',
    actor: input.actorId ?? combatant.actorId ?? combatant.id,
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      combatantId: combatant.id,
      combatantName: combatant.name,
      from,
      to,
      fromCoord: formatGridCoord(from),
      toCoord: formatGridCoord(to),
      squares: distance.squares,
      metersLabelEs: distance.metersLabelEs,
      costFeet,
      difficultSquares,
      movementRemainingAfter,
      ...(input.forced ? { forced: true } : {}),
      ...(opportunityAttackTriggers.length > 0
        ? { opportunityAttackTriggers }
        : {}),
      round: normalizedCombat.round,
    },
    stateDelta: {
      combat: nextCombat,
    },
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, event.stateDelta, nextSeq);
  return {
    ok: true,
    nextState,
    event,
    combatant: nextCombatants[targetIdx]!,
    from,
    to,
    distance,
    costFeet,
    difficultSquares,
    movementRemainingAfter,
    opportunityAttackTriggers,
  };
}

export type UpdateBoardInput =
  | {
      action: 'set_tile';
      x: number;
      y: number;
      kind: BoardTileKind | null;
      actorId?: string;
    }
  | {
      action: 'resize';
      cols: number;
      rows: number;
      actorId?: string;
    }
  | {
      action: 'reset_layout';
      actorId?: string;
    }
  | {
      action: 'clear_tiles';
      actorId?: string;
    }
  | {
      action: 'set_rules';
      enforceRange: boolean;
      actorId?: string;
    };

export type UpdateBoardResult =
  | {
      ok: true;
      nextState: GameState;
      event: GameEvent;
      combat: CombatState;
    }
  | {
      ok: false;
      code: BoardActionErrorCode;
      messageEs: string;
    };

export function updateCombatBoard(
  state: GameState,
  input: UpdateBoardInput,
  ctx: Pick<ResolverContext, 'createId' | 'now'>,
): UpdateBoardResult {
  if (!state.combat || !state.combat.active) {
    return {
      ok: false,
      code: 'NO_ACTIVE_COMBAT',
      messageEs: 'No hay ningún combate activo para editar el tablero.',
    };
  }

  let nextCombat = ensureCombatBoard(state.combat);
  const currentBoard = nextCombat.board!;

  if (input.action === 'set_tile') {
    if (
      !Number.isInteger(input.x) ||
      !Number.isInteger(input.y) ||
      input.x < 0 ||
      input.y < 0 ||
      input.x >= currentBoard.cols ||
      input.y >= currentBoard.rows
    ) {
      return {
        ok: false,
        code: 'OUT_OF_BOUNDS',
        messageEs: 'La casilla seleccionada está fuera del tablero.',
      };
    }

    const nextTiles: Record<string, BoardTileKind> = {
      ...(currentBoard.tiles ?? {}),
    };
    const key = `${input.x},${input.y}`;
    if (input.kind === null) {
      delete nextTiles[key];
    } else {
      nextTiles[key] = input.kind;
    }

    nextCombat = {
      ...nextCombat,
      board: {
        ...currentBoard,
        ...(Object.keys(nextTiles).length > 0 ? { tiles: nextTiles } : { tiles: undefined }),
      },
    };
    if (!nextCombat.board?.tiles) {
      delete nextCombat.board!.tiles;
    }
  } else if (input.action === 'clear_tiles') {
    nextCombat = {
      ...nextCombat,
      board: {
        cols: currentBoard.cols,
        rows: currentBoard.rows,
        cellFeet: 5,
      },
    };
  } else if (input.action === 'resize') {
    const cols = clampInt(input.cols, 4, 24);
    const rows = clampInt(input.rows, 4, 24);
    const nextTiles: Record<string, BoardTileKind> = {};
    for (const [k, kind] of Object.entries(currentBoard.tiles ?? {})) {
      const [xs, ys] = k.split(',');
      const tx = Number(xs);
      const ty = Number(ys);
      if (
        Number.isInteger(tx) &&
        Number.isInteger(ty) &&
        tx >= 0 &&
        tx < cols &&
        ty >= 0 &&
        ty < rows
      ) {
        nextTiles[k] = kind;
      }
    }

    const occupied = new Set<string>();
    const clampedCombatants = nextCombat.combatants.map((c) => {
      const seed = c.position ?? { x: 0, y: 0 };
      const free = findNearestFreeCell(seed, cols, rows, occupied);
      occupied.add(`${free.x},${free.y}`);
      return { ...c, position: free };
    });

    nextCombat = {
      ...nextCombat,
      combatants: clampedCombatants,
      board: {
        cols,
        rows,
        cellFeet: 5,
        ...(Object.keys(nextTiles).length > 0 ? { tiles: nextTiles } : {}),
      },
    };
  } else if (input.action === 'reset_layout') {
    const layout = createInitialBoardLayout(nextCombat.combatants, {
      cols: currentBoard.cols,
      rows: currentBoard.rows,
    });
    nextCombat = {
      ...nextCombat,
      combatants: nextCombat.combatants.map((c) => ({
        ...c,
        position: layout.positions[c.id] ?? c.position ?? { x: 0, y: 0 },
      })),
      board: {
        ...currentBoard,
        cols: layout.board.cols,
        rows: layout.board.rows,
        cellFeet: 5,
      },
    };
  } else if (input.action === 'set_rules') {
    nextCombat = {
      ...nextCombat,
      board: {
        ...currentBoard,
        enforceRange: input.enforceRange,
      },
    };
  }

  const nextSeq = state.lastSeq + 1;
  const event: GameEvent = {
    id: ctx.createId(),
    campaignId: state.campaignId,
    sessionId: state.sessionId,
    seq: nextSeq,
    type: 'BOARD_UPDATED',
    source: 'engine',
    visibility: 'public',
    actor: input.actorId ?? 'system',
    checkId: null,
    declaredTotal: null,
    dieResults: null,
    payload: {
      action: input.action,
      cols: nextCombat.board?.cols,
      rows: nextCombat.board?.rows,
      round: nextCombat.round,
    },
    stateDelta: {
      combat: nextCombat,
    },
    revertedByEventId: null,
    createdAt: ctx.now(),
  };

  const nextState = applyDelta(state, event.stateDelta, nextSeq);
  return {
    ok: true,
    nextState,
    event,
    combat: nextCombat,
  };
}

/**
 * Builds a concise (~50–80 tokens) spatial summary for the DM prompt without
 * emitting raw grid cells. Returns null when no active combat board exists.
 */
export function summarizeBoardForPrompt(
  combat: CombatState | null | undefined,
): string | null {
  if (!combat || !combat.active) return null;
  const withPositions = combat.combatants.filter(
    (c) => !c.defeated && Boolean(c.position),
  );
  if (withPositions.length === 0) return null;

  const cols = combat.board?.cols ?? DEFAULT_BOARD_COLS;
  const rows = combat.board?.rows ?? DEFAULT_BOARD_ROWS;

  const allies = withPositions.filter(
    (c) => c.kind === 'pc' || c.kind === 'ally',
  );
  const foes = withPositions.filter((c) => c.kind === 'enemy');

  const allyText = allies
    .map((c) => `${c.name} (${formatGridCoord(c.position!)})`)
    .join(', ');
  const foeText = foes
    .map((c) => `${c.name} (${formatGridCoord(c.position!)})`)
    .join(', ');

  const pairs: Array<{
    allyName: string;
    foeName: string;
    squares: number;
    metersLabelEs: string;
  }> = [];
  for (const a of allies) {
    for (const f of foes) {
      const dist = measureGridDistance(a.position!, f.position!);
      pairs.push({
        allyName: a.name,
        foeName: f.name,
        squares: dist.squares,
        metersLabelEs: dist.metersLabelEs,
      });
    }
  }
  pairs.sort((a, b) => a.squares - b.squares);

  const pairLines =
    pairs.length > 0
      ? pairs.slice(0, 8).map((p) => {
          const melee = p.squares <= 1 ? ' · cuerpo a cuerpo' : '';
          const unit = p.squares === 1 ? 'casilla' : 'casillas';
          return `  - ${p.allyName} ↔ ${p.foeName}: ${p.squares} ${unit} (${p.metersLabelEs}${melee})`;
        })
      : ['  - (Sin enemigos activos en el tablero)'];

  const tileCounts = { obstacle: 0, water: 0, difficult: 0 };
  for (const kind of Object.values(combat.board?.tiles ?? {})) {
    if (kind in tileCounts) {
      tileCounts[kind] += 1;
    }
  }
  const tileNotes: string[] = [];
  if (tileCounts.water > 0) tileNotes.push(`agua (${tileCounts.water} cas.)`);
  if (tileCounts.obstacle > 0)
    tileNotes.push(`obstáculos (${tileCounts.obstacle} cas.)`);
  if (tileCounts.difficult > 0)
    tileNotes.push(`terreno difícil (${tileCounts.difficult} cas.)`);

  const lines = [
    `### Tablero táctico (${cols}×${rows} · 1 casilla = 1,5 m)`,
    `- Posiciones: ${allyText || '—'} | ${foeText || '—'}`,
    `- Distancias clave (Chebyshev 5e):`,
    ...pairLines,
  ];
  if (tileNotes.length > 0) {
    lines.push(`- Referencias visuales de escena: ${tileNotes.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Computes all in-bounds grid cells covered by an SRD 5e AoE template on a
 * Chebyshev grid (sphere, cube, cone, or line).
 */
export function computeAoeCells(
  board: Pick<CombatBoard, 'cols' | 'rows'>,
  spec: {
    shape: AoeShape;
    sizeFeet: number;
    widthFeet?: number;
    origin: GridPosition;
    direction?: GridPosition;
  },
): GridPosition[] {
  const { cols, rows } = board;
  const cells: GridPosition[] = [];
  const sizeSq = Math.max(0, Math.round(spec.sizeFeet / 5));

  const pushIfInBounds = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < cols && y < rows) {
      cells.push({ x, y });
    }
  };

  if (spec.shape === 'sphere') {
    for (let y = spec.origin.y - sizeSq; y <= spec.origin.y + sizeSq; y += 1) {
      for (let x = spec.origin.x - sizeSq; x <= spec.origin.x + sizeSq; x += 1) {
        if (measureGridDistance(spec.origin, { x, y }).squares <= sizeSq) {
          pushIfInBounds(x, y);
        }
      }
    }
    return cells;
  }

  if (spec.shape === 'cube') {
    const sideSq = Math.max(1, sizeSq);
    const halfLow = Math.floor((sideSq - 1) / 2);
    const startX = spec.origin.x - halfLow;
    const startY = spec.origin.y - halfLow;
    for (let dy = 0; dy < sideSq; dy += 1) {
      for (let dx = 0; dx < sideSq; dx += 1) {
        pushIfInBounds(startX + dx, startY + dy);
      }
    }
    return cells;
  }

  // Cone & line require a direction vector (fallback to +x if omitted/equal)
  const dirVecX = (spec.direction?.x ?? spec.origin.x + 1) - spec.origin.x;
  const dirVecY = (spec.direction?.y ?? spec.origin.y) - spec.origin.y;
  const rawLen = Math.hypot(dirVecX, dirVecY);
  const ux = rawLen > 0 ? dirVecX / rawLen : 1;
  const uy = rawLen > 0 ? dirVecY / rawLen : 0;

  if (spec.shape === 'cone') {
    // 90-degree cone: angle <= 45° (cos >= sqrt(2)/2 - epsilon), length <= sizeSq, excludes origin
    const minCos = Math.SQRT1_2 - 1e-6;
    for (let y = spec.origin.y - sizeSq; y <= spec.origin.y + sizeSq; y += 1) {
      for (let x = spec.origin.x - sizeSq; x <= spec.origin.x + sizeSq; x += 1) {
        if (x === spec.origin.x && y === spec.origin.y) continue;
        const dx = x - spec.origin.x;
        const dy = y - spec.origin.y;
        const cheb = Math.max(Math.abs(dx), Math.abs(dy));
        if (cheb > sizeSq) continue;
        const len = Math.hypot(dx, dy);
        if (len === 0) continue;
        const dot = (dx * ux + dy * uy) / len;
        if (dot >= minCos) {
          pushIfInBounds(x, y);
        }
      }
    }
    return cells;
  }

  // line: projection along unit direction in (0, sizeSq], perpendicular distance <= halfWidth
  const halfWidthSq = Math.max(0.5, (spec.widthFeet ?? 5) / 10);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (x === spec.origin.x && y === spec.origin.y) continue;
      const dx = x - spec.origin.x;
      const dy = y - spec.origin.y;
      const proj = dx * ux + dy * uy;
      if (proj <= 0 || proj > sizeSq + 0.5) continue;
      const perp = Math.abs(dx * -uy + dy * ux);
      if (perp <= halfWidthSq) {
        pushIfInBounds(x, y);
      }
    }
  }
  return cells;
}

/**
 * Selects all undefeated combatants positioned inside `cells` (friendly fire
 * included per SRD 5.2.1), optionally excluding the caster.
 */
export function selectCombatantsInAoe(
  combat: CombatState,
  cells: readonly GridPosition[],
  options?: { excludeCasterId?: string },
): Combatant[] {
  const cellSet = new Set(cells.map((c) => `${c.x},${c.y}`));
  return combat.combatants.filter((c) => {
    if (c.defeated || !c.position) return false;
    if (
      options?.excludeCasterId &&
      (c.id === options.excludeCasterId || c.actorId === options.excludeCasterId)
    ) {
      return false;
    }
    return cellSet.has(`${c.position.x},${c.position.y}`);
  });
}
