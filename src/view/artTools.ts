import * as path from 'path';
import * as vscode from 'vscode';
import { makeArtClip } from '../art/clip';
import type { ArtClip } from '../art/clip';
import { renumberSpriteCalls } from '../art/codeEdits';
import { movedPieces } from '../art/moves';
import { actionOf, runArt } from '../art/operate';
import type { Answers, ArtOp, ArtOutcome } from '../art/operate';
import { cellsUsing, worldOf } from '../art/sheet';
import type { Use } from '../art/sheet';
import type { ArtDone } from '../art/stops';
import { firstUnreadable, GRAPHICS_SECTIONS, mapRowsUnder } from '../cart/cart';
import type { CodeRegion, SharedRegion } from '../cart/cart';
import { writeGraphics } from '../cart/write';
import type { Call, CartCode } from '../code/ls';
import { decideShared } from '../code/sharedFromCode';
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
import { spriteBound } from './viewState';

// A stop of an operation, with the use it ran under, which its words name sprites under.
type Stopped = Extract<ArtOutcome, { kind: 'stopped' }> & { shared: SharedRegion };
type Cleared = Extract<ArtDone, { kind: 'spritesCleared' }>;
type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;
type MoveOp = Extract<ArtOp, { kind: 'move' }>;

// An operation as it was asked, which a stop keeps for its buttons: a move by its block and its target, without the
// switch, which the store gives each time the move runs (move Call 6).
type Asked = Exclude<ArtOp, MoveOp> | Omit<MoveOp, 'mapFollows'>;

// A target lies in the rows that the view shows under a use: a map target in the rows of the map, and a sprites target in
// the rows of the sheet that the view selects in, those of sprites 0–127 under the map use. The view selects only what it
// shows, and makeArtClip and clearRegion take the rectangle as given, so a target past those rows, which only a stale or
// forged message names, would take the shared memory against the use: sprites 128–255 as map cells under the sprites use
// or while it is not set, and map cells as sprites 128–255 under the map use.
const inShownRows = (target: ArtTarget, use: SharedRegion) =>
  target.rect.y + target.rect.h <= (target.tab === 'map' ? mapRowsUnder(use) : spriteBound(use).rows);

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
  // The last stop whose result has buttons, with the operation, the tab it was asked on and the answers of each button
  // (Call 15).
  private stop: { id: number; asked: Asked; tab: EditTab; options: Answers[] } | undefined;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations,
    private readonly fromCode: () => CodeRegion | undefined) {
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

  // The use that the view draws the cart under, which a copy reads it under: the setting, else the use that the code
  // shows, else sprites (Call 7).
  private shownUse(): Use {
    const setting = this.deps.shared.get(this.source.uri);
    return setting !== 'undecided' ? setting : this.fromCode() ?? 'sprites';
  }

  // The use that an operation that writes runs under: the setting, else the use that the fresh answer of PICO-8-LS shows
  // after the view's last decision, else undecided, which runArt answers by working the operation out under both uses
  // (Call 14).
  private useFor(code: CartCode | undefined): SharedRegion {
    const setting = this.deps.shared.get(this.source.uri);
    return setting !== 'undecided' ? setting : decideShared(code, this.fromCode()) ?? 'undecided';
  }

  // The copy of a target from the cart as the view shows it, or its refusal on the target's tab. A cart whose __gfx__,
  // __gff__ or __map__ cannot be read gives no copy (design 6), and a target past the rows the view shows gives nothing.
  private async made(target: ArtTarget): Promise<{ clip: ArtClip; use: Use } | undefined> {
    const use = this.shownUse();
    if (!inShownRows(target, use)) return undefined;
    const loaded = await this.source.load();
    if (loaded.kind !== 'cart') return undefined;
    if (firstUnreadable(loaded.cart, GRAPHICS_SECTIONS) !== undefined) {
      this.operations.refuse(target.tab, 'copy', { kind: 'graphicsUnreadable' });
      return undefined;
    }
    const made = makeArtClip(this.key, path.posix.basename(this.source.uri.path), loaded.cart.memory, use, target);
    if (made.kind === 'clip') return { clip: made.clip, use };
    const words: ArtWords = { kind: 'stopped', tab: target.tab, action: 'copy', stop: made.refusal, options: [] };
    this.operations.show(wordArtResult(nextId(), words, use, resultStrings()));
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
    this.operations.show(wordArtResult(id, { kind: 'copied', clip: made.clip }, made.use, resultStrings()));
  }

  // tab: the tab the paste was asked on, where its stop shows (Call 22); at: the selection there, which only the Sprites
  // and Map tabs give.
  async paste(clip: ArtClip, tab: EditTab, at: SoundTarget | ArtTarget | undefined, replacing: boolean): Promise<void> {
    const place = at !== undefined && (at.tab === 'sprites' || at.tab === 'map') ? at : undefined;
    await this.run({ kind: replacing ? 'replace' : 'paste', clip, at: place, sameCart: clip.uri === this.key }, tab, {});
  }

  // A button of the last stop runs its operation again with the answers that the button carries (Call 15). false: the id
  // is not that of the last stop, as for the result of a sound operation.
  async fix(id: number, option: number | undefined): Promise<boolean> {
    const stop = this.stop;
    if (stop?.id !== id) return false;
    const answers = stop.options[option ?? 0];
    if (answers === undefined) return true;
    this.stop = undefined;
    await this.run(stop.asked, stop.tab, answers);
    return true;
  }

  // One operation as one edit. A use that a button names is saved first, so that Undo and a failure after it leave it
  // set (Call 16). A stop with buttons is kept for them. A move takes the switch as the store has it when its plan runs,
  // also when a button runs it again (move Call 6).
  private async run(asked: Asked, tab: EditTab, answers: Answers): Promise<void> {
    if (answers.use !== undefined) await this.deps.shared.set(this.source.uri, answers.use);
    const ended = await this.operations.edit<Stopped>({
      tab,
      action: actionOf(asked, answers),
      sections: GRAPHICS_SECTIONS,
      write: writeGraphics,
      plan: ({ memory }, answer) => {
        const op = asked.kind === 'move' ? { ...asked, mapFollows: this.deps.mapFollows.get(this.source.uri) } : asked;
        return this.plan(op, answers, memory, answer);
      },
      refused: (id, { action, stop, options, shared }) => wordArtResult(id, { kind: 'stopped', tab, action, stop, options }, shared, resultStrings()),
    });
    if (ended?.refusal.kind === 'stopped' && ended.refusal.options.length > 0) this.stop = { id: ended.id, asked, tab, options: ended.refusal.options };
  }

  // The operation under the use it runs under (Call 14), which its words name sprites under; a map target past the rows
  // of that use does nothing. A sprites target in sprites 128–255 under the map use goes on, since the operation answers
  // it: a replace or a clear that would change those sprites stops, and a paste stops or places its sprites in 1–127. A
  // clear of sprites in use asks first. The result names the calls that use a sprite the operation changed, and counts
  // the sprite calls whose needed arguments have no value as not checked (Calls 19, 20); that of a clear of a region says
  // nothing about code. A move rewrites its literals in code (planMove).
  private async plan(op: ArtOp, answers: Answers, memory: Uint8Array, answer: FreshAnswer): Promise<Plan | { refusal: Stopped } | undefined> {
    const code = codeOf(answer);
    const shared = answers.use ?? this.useFor(code);
    const target = op.kind === 'clear' ? op.target : op.kind === 'move' ? undefined : op.at;
    if (target?.tab === 'map' && !inShownRows(target, shared)) return undefined;
    const sprites = codeSprites(code);
    const outcome = runArt(op, memory, shared, sprites, answers);
    if (outcome.kind === 'nothing') return undefined;
    if (outcome.kind === 'stopped') return { refusal: { ...outcome, shared } };
    const { action, done } = outcome;
    if (done.kind === 'spritesMoved') return this.planMove(done, answers, shared, answer);
    const calls = callsUsing(code, new Set(changedSprites(done)));
    if (done.kind === 'spritesCleared' && !await this.confirmClear(done, memory, shared, sprites, code, calls.length)) return undefined;
    const note = done.kind === 'regionCleared' ? { kind: 'none' as const } : codeNote(answer, [], read => unreadSpriteCalls(read).length);
    const words: ArtWords = { kind: 'done', action, done, setUse: answers.use, uses: calls.length, code: note };
    return {
      next: done.memory,
      edits: [],
      renumbers: false,
      result: id => wordArtResult(id, words, shared, resultStrings()),
      uses: { title: vscode.l10n.t('Places in code that use these sprites'), places: calls.map(call => ({ file: call.file, range: call.range })) },
    };
  }

  // A move rewrites the literals of the calls that follow it, the mset calls only while the map follows (move Calls 6,
  // 7). The calls whose rectangle does not move as a whole are asked about first, and a cancel ends the move with no
  // result; the questions about code come after (move Calls 8, 9). The result counts the mset calls left, lists the
  // calls asked about, and counts the sprite calls whose needed arguments have no value as not checked, but an mset
  // only while the map follows, since no mset is read for the move while it does not.
  private async planMove(done: Moved, answers: Answers, shared: SharedRegion, answer: FreshAnswer): Promise<Plan | undefined> {
    const code = codeOf(answer);
    // A move is done only where it has pieces.
    const pieces = movedPieces(done.rect, done.to)!;
    const { edits, partial, left } = code === undefined ? { edits: [], partial: [], left: [] } : renumberSpriteCalls(code, pieces, done.followed);
    if (partial.length > 0 && !await confirmPartial(partial)) return undefined;
    const note = codeNote(answer, edits, read => unreadSpriteCalls(read).filter(call => done.followed || call.name !== 'mset').length);
    const words: ArtWords = { kind: 'done', action: 'move', done, setUse: answers.use, uses: partial.length, msetLeft: left.length, code: note };
    return {
      next: done.memory,
      edits,
      renumbers: true,
      result: id => wordArtResult(id, words, shared, resultStrings()),
      uses: { title: vscode.l10n.t('Calls whose rectangle did not move as a whole'), places: partial.map(call => ({ file: call.file, range: call.range })) },
    };
  }

  // Sprites that map cells or calls still use are cleared only once the person has seen how many uses (Call 20). The
  // question names the sprites in use under the use the clear ran under; where it ran under both uses (undecided), both
  // gave the same cells, so the rows of the sprites use name them.
  private async confirmClear(done: Cleared, memory: Uint8Array, shared: SharedRegion, sprites: ReadonlySet<number>,
    code: CartCode | undefined, uses: number): Promise<boolean> {
    if (done.cells === 0 && uses === 0) return true;
    const world = worldOf(memory, shared === 'map' ? 'map' : 'sprites', sprites);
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
