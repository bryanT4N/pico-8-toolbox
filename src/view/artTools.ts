import * as path from 'path';
import * as vscode from 'vscode';
import { makeArtClip } from '../art/clip';
import type { ArtClip } from '../art/clip';
import { renumberSpriteCalls } from '../art/codeEdits';
import { movedPieces } from '../art/moves';
import { actionOf, runArt } from '../art/operate';
import type { Answers, ArtOp, ArtOutcome } from '../art/operate';
import { cellsUsing, worldOf } from '../art/sheet';
import type { ArtDone } from '../art/stops';
import { firstUnreadable, GRAPHICS_SECTIONS } from '../cart/cart';
import { isMapRow, isSpritePlace } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import { writeGraphics } from '../cart/write';
import type { Call, CartCode } from '../code/ls';
import { callsUsing, codeSprites, unreadSpriteCalls } from '../code/spriteCalls';
import { mapCellsCount, wordArtResult } from './artResults';
import type { ArtWords } from './artResults';
import type { CartSource, CartViewDeps } from './cartView';
import { ranges } from './describe';
import { askClear, codeNote, codeOf, nextId, placeList, writable } from './operations';
import type { FreshAnswer, Operations, Plan } from './operations';
import { artTarget, isVersion } from './protocol';
import type { ArtTarget, EditTab, SoundTarget, ViewMessage } from './protocol';
import { placesCount } from './results';
import { resultStrings } from './strings';

// A stop of an operation, with the uses it ran under, which its words name sprites under.
type Stopped = Extract<ArtOutcome, { kind: 'stopped' }> & { partUses: PartUses };
type Cleared = Extract<ArtDone, { kind: 'spritesCleared' }>;
type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;
type MoveOp = Extract<ArtOp, { kind: 'move' }>;

// An operation as it was asked, which a stop with a button keeps: a move by its block and its target, without the
// switch, which the store gives when the move's plan runs (move Call 6).
type Asked = Exclude<ArtOp, MoveOp> | Omit<MoveOp, 'mapFollows'>;

// A target lies in rows that the view can select (m5 Call 8): every row of a sprites target holds places for sprites,
// and every row of a map target is map. The view selects nothing else, and a copy takes the rectangle as given, so a
// target with any other row, which only a stale or forged message names, would read a part against its use: map rows or
// other data as sprites, or sprites or other data as map cells. The operations that write keep to the parts of their
// tab by themselves (m5 Call 4).
function inShownRows({ tab, rect }: ArtTarget, uses: PartUses): boolean {
  for (let row = rect.y; row < rect.y + rect.h; row++) {
    if (!(tab === 'sprites' ? isSpritePlace(uses, row * 16) : isMapRow(uses, row))) return false;
  }
  return true;
}

// The sprites that a replace or a clear of sprites changed, whose uses its result names (Call 20); the other operations
// name none.
function changedSprites(done: ArtDone): number[] {
  switch (done.kind) {
    case 'spritesReplaced': return [...done.cleared, ...done.changed];
    case 'spritesCleared': return done.sprites;
    default: return [];
  }
}

// The question before a move that leaves calls whose rectangle does not move as a whole, with their count in its
// message and their places as its detail (move Call 8); true: the person chose Move.
async function confirmPartial(partial: readonly Call[]): Promise<boolean> {
  const move = vscode.l10n.t('Move');
  const message = partial.length === 1
    ? vscode.l10n.t('{0} call in code draws a rectangle that does not move as a whole. Its picture will change. Move anyway?', partial.length)
    : vscode.l10n.t('{0} calls in code draw rectangles that do not move as a whole. Their picture will change. Move anyway?', partial.length);
  return await vscode.window.showWarningMessage(message, { modal: true, detail: placeList(partial) }, move) === move;
}

// The operations of the Sprites and Map tabs of one cart view: each one that writes runs an operation of src/art on the
// cart's memory, and the operations that every tab of the view shares make its edit of __gfx__, __gff__ and __map__ in
// their order (m4 Call 21).
export class ArtTools {
  private readonly key: string;
  // The last stop whose result has a button, with the operation, the tab it was asked on and the answers that the button
  // carries (Call 15).
  private stop: { id: number; asked: Asked; tab: EditTab; answers: Answers } | undefined;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations) {
    this.key = source.uri.toString();
  }

  // false: the message is not one of the art tools. As with the sound tools, a .p8.png takes only copies, a clear needs
  // the version of the show it was sent from, and a failure says so on the tab of the target.
  async handle(message: ViewMessage): Promise<boolean> {
    switch (message.type) {
      case 'copyArt': {
        const target = artTarget(message.target);
        if (target !== undefined) await this.operations.queued(() => this.copy(target), target.tab, 'copy');
        return true;
      }
      case 'clearArt': {
        const target = artTarget(message.target);
        const version = isVersion(message.version) ? message.version : undefined;
        if (writable(this.source) && target !== undefined) {
          await this.operations.written(version, target.tab, () => this.run({ kind: 'clear', target }, target.tab, {}));
        }
        return true;
      }
      // A move that the view cannot ask for is ignored without a word (move Call 3): a block that is not inside the sheet,
      // a target that is not a whole number from 0 on, and one where the block would pass the sheet, as from any target
      // past 255, overlap its own place in both directions or stay where it is. Its result and its failure show on the
      // Sprites tab.
      case 'moveSprites': {
        const block = artTarget({ tab: 'sprites', rect: message.rect });
        const { to } = message;
        const version = isVersion(message.version) ? message.version : undefined;
        const pieces = block !== undefined && Number.isInteger(to) && to >= 0 ? movedPieces(block.rect, to) : undefined;
        if (writable(this.source) && block !== undefined && pieces !== undefined && pieces.length > 0) {
          await this.operations.written(version, 'sprites', () => this.run({ kind: 'move', rect: block.rect, to }, 'sprites', {}));
        }
        return true;
      }
      default:
        return false;
    }
  }

  // The uses of the parts of the cart's shared memory as the store has them now, which the view draws the cart under
  // and every operation and copy runs under (m5 design 3.1).
  private partUses(): PartUses {
    return this.deps.shared.get(this.source.uri);
  }

  // The copy of a target from the cart as the view shows it, or its refusal on the target's tab. A cart whose __gfx__,
  // __gff__ or __map__ cannot be read gives no copy (design 6), and a target that the view cannot select gives nothing.
  private async made(target: ArtTarget): Promise<{ clip: ArtClip; partUses: PartUses } | undefined> {
    const partUses = this.partUses();
    if (!inShownRows(target, partUses)) return undefined;
    const loaded = await this.source.load();
    if (loaded.kind !== 'cart') return undefined;
    if (firstUnreadable(loaded.cart, GRAPHICS_SECTIONS) !== undefined) {
      this.operations.refuse(target.tab, 'copy', { kind: 'graphicsUnreadable' });
      return undefined;
    }
    const made = makeArtClip(this.key, path.posix.basename(this.source.uri.path), loaded.cart.memory, partUses, target);
    if (made.kind === 'clip') return { clip: made.clip, partUses };
    const words: ArtWords = { kind: 'stopped', tab: target.tab, action: 'copy', stop: made.refusal, options: [] };
    this.operations.show(wordArtResult(nextId(), words, partUses, resultStrings()));
    return undefined;
  }

  async clipOf(target: ArtTarget): Promise<ArtClip | undefined> {
    return (await this.made(target))?.clip;
  }

  private async copy(target: ArtTarget): Promise<void> {
    const made = await this.made(target);
    if (made === undefined) return;
    const id = nextId();
    await this.deps.clipboard.set(made.clip, id);
    this.operations.show(wordArtResult(id, { kind: 'copied', clip: made.clip }, made.partUses, resultStrings()));
  }

  // tab: the tab the paste was asked on, where its stop shows (Call 22); at: the selection there, which only the Sprites
  // and Map tabs give.
  async paste(clip: ArtClip, tab: EditTab, at: SoundTarget | ArtTarget | undefined, replacing: boolean): Promise<void> {
    const place = at !== undefined && (at.tab === 'sprites' || at.tab === 'map') ? at : undefined;
    await this.run({ kind: replacing ? 'replace' : 'paste', clip, at: place, sameCart: clip.uri === this.key }, tab, {});
  }

  // The button of the last stop runs its operation again with the answers that it carries (Call 15). false: the id is not
  // that of the last stop, as for the result of a sound operation.
  async fix(id: number): Promise<boolean> {
    const stop = this.stop;
    if (stop?.id !== id) return false;
    this.stop = undefined;
    await this.run(stop.asked, stop.tab, stop.answers);
    return true;
  }

  // One operation as one edit. A stop with a button is kept for it. A move reads the switch from the store when its plan
  // runs, after the operations queued before it, so that it moves under the switch as it is then (move Call 6).
  private async run(asked: Asked, tab: EditTab, answers: Answers): Promise<void> {
    const ended = await this.operations.edit<Stopped>({
      tab,
      action: actionOf(asked, answers),
      sections: GRAPHICS_SECTIONS,
      write: writeGraphics,
      plan: ({ memory }, answer) => {
        const op = asked.kind === 'move' ? { ...asked, mapFollows: this.deps.mapFollows.get(this.source.uri) } : asked;
        return this.plan(op, answers, memory, answer);
      },
      refused: (id, { action, stop, options, partUses }) => wordArtResult(id, { kind: 'stopped', tab, action, stop, options }, partUses, resultStrings()),
    });
    const [option] = ended?.refusal.kind === 'stopped' ? ended.refusal.options : [];
    if (ended !== undefined && option !== undefined) this.stop = { id: ended.id, asked, tab, answers: option };
  }

  // The operation under the uses of the cart's parts, which its words name sprites under; a target of either tab that the
  // view cannot select does nothing (m5 Call 8). A move names no target, and stops where it would cross into a part of
  // another use (m5 Call 4). A clear of sprites in use asks first. The result names the calls that use a sprite the
  // operation changed, and counts the sprite calls whose needed arguments have no value as not checked (Calls 19, 20);
  // that of a clear of a region says nothing about code. A move rewrites its literals in code (planMove).
  private async plan(op: ArtOp, answers: Answers, memory: Uint8Array, answer: FreshAnswer): Promise<Plan | { refusal: Stopped } | undefined> {
    const code = codeOf(answer);
    const partUses = this.partUses();
    const target = op.kind === 'clear' ? op.target : op.kind === 'move' ? undefined : op.at;
    if (target !== undefined && !inShownRows(target, partUses)) return undefined;
    const sprites = codeSprites(code);
    const outcome = runArt(op, memory, partUses, sprites, answers);
    if (outcome.kind === 'nothing') return undefined;
    if (outcome.kind === 'stopped') return { refusal: { ...outcome, partUses } };
    const { action, done } = outcome;
    if (done.kind === 'spritesMoved') return this.planMove(done, partUses, answer);
    const calls = callsUsing(code, new Set(changedSprites(done)));
    if (done.kind === 'spritesCleared' && !await this.confirmClear(done, memory, partUses, sprites, code, calls.length)) return undefined;
    const note = done.kind === 'regionCleared' ? { kind: 'none' as const } : codeNote(answer, [], read => unreadSpriteCalls(read).length);
    const words: ArtWords = { kind: 'done', action, done, uses: calls.length, code: note };
    return {
      next: done.memory,
      edits: [],
      renumbers: false,
      result: id => wordArtResult(id, words, partUses, resultStrings()),
      uses: { title: vscode.l10n.t('Places in code that use these sprites'), places: calls.map(call => ({ file: call.file, range: call.range })) },
    };
  }

  // A move rewrites the literals of the calls that follow it, the mset calls only while the map follows (move Calls 6,
  // 7). The calls whose rectangle does not move as a whole are asked about first, and a cancel ends the move with no
  // result; the questions about code come after (move Calls 8, 9). The result counts the mset calls left, lists the
  // calls asked about, and counts the sprite calls whose needed arguments have no value as not checked, but an mset
  // only while the map follows, since no mset is read for the move while it does not.
  private async planMove(done: Moved, partUses: PartUses, answer: FreshAnswer): Promise<Plan | undefined> {
    const code = codeOf(answer);
    // A move is done only where it has pieces.
    const pieces = movedPieces(done.rect, done.to)!;
    const { edits, partial, left } = code === undefined ? { edits: [], partial: [], left: [] } : renumberSpriteCalls(code, pieces, done.followed);
    if (partial.length > 0 && !await confirmPartial(partial)) return undefined;
    const note = codeNote(answer, edits, read => unreadSpriteCalls(read).filter(call => done.followed || call.name !== 'mset').length);
    const words: ArtWords = { kind: 'done', action: 'move', done, uses: partial.length, msetLeft: left.length, code: note };
    return {
      next: done.memory,
      edits,
      renumbers: true,
      result: id => wordArtResult(id, words, partUses, resultStrings()),
      uses: { title: vscode.l10n.t('Calls whose rectangle did not move as a whole'), places: partial.map(call => ({ file: call.file, range: call.range })) },
    };
  }

  // Sprites that map cells or calls still use are cleared only once the person has seen how many uses (Call 20). The
  // question names the sprites in use under the uses the clear ran under.
  private async confirmClear(done: Cleared, memory: Uint8Array, partUses: PartUses, sprites: ReadonlySet<number>,
    code: CartCode | undefined, uses: number): Promise<boolean> {
    if (done.cells === 0 && uses === 0) return true;
    const world = worldOf(memory, partUses, sprites);
    const used = done.sprites.filter(sprite => cellsUsing(world, new Set([sprite])) > 0 || callsUsing(code, new Set([sprite])).length > 0);
    const strings = resultStrings();
    const list = ranges(used, strings.listSeparator);
    const message = used.length === 1
      ? vscode.l10n.t('Sprite {0} is still in use. Clear it?', list)
      : vscode.l10n.t('Sprites {0} are still in use. Clear them?', list);
    const detail = [...(done.cells > 0 ? [mapCellsCount(done.cells, strings)] : []), ...(uses > 0 ? [placesCount(uses, strings)] : [])];
    return askClear(message, detail);
  }
}
