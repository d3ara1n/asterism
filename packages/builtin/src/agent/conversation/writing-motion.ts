import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import styles from "./composer.module.css";
import { conversationEase, conversationTransition } from "./motion";

export const writingMotionKey = new PluginKey<DecorationSet>("composerWritingMotion");

export function predictionInk(from: number, text: string) {
  return Decoration.inline(from, from + text.length, { class: styles.acceptedPrediction });
}

export function referenceInk(from: number) {
  return Decoration.node(from, from + 1, { class: styles.insertedReference });
}

export function typingInk(from: number, text: string) {
  // Mapping preserves the run identity even when ProseMirror replaces the inline DOM.
  return Decoration.inline(from, from + text.length, { class: styles.freshText }, { run: Symbol() });
}

/** An IME can confirm the visible preedit unchanged or replace it with new text. */
export function committedInk(state: EditorState, lastFrameDoc: EditorState["doc"], text: string) {
  const { selection, doc } = state;
  if (!text || !(selection instanceof TextSelection) || !selection.empty || doc.eq(lastFrameDoc)) return null;
  const from = selection.head - text.length;
  if (from < selection.$head.start() || doc.textBetween(from, selection.head) !== text) return null;
  return typingInk(from, text);
}

type WritingEffect = Decoration | { finishedRun: symbol } | { finishedAt: number } | { committed: Decoration | null };

/** Only direct input and explicit composer commands supply a decoration. Replacing the document,
 * pasting and traversing history never infer a writing effect from the size of a change. */
export function updateWritingDecorations(tr: Transaction, previous: DecorationSet) {
  const effect: WritingEffect | undefined = tr.getMeta(writingMotionKey);
  if (effect && "committed" in effect) {
    return effect.committed ? DecorationSet.create(tr.doc, [effect.committed]) : DecorationSet.empty;
  }
  if (effect && "finishedRun" in effect) {
    return previous.remove(previous.find(undefined, undefined, spec => spec.run === effect.finishedRun));
  }
  if (effect && "finishedAt" in effect) {
    const { finishedAt } = effect;
    // Adjacent runs share a boundary. Only the one starting here has finished.
    return previous.remove(previous.find(finishedAt, finishedAt).filter(run => run.from === finishedAt));
  }
  if (effect) return previous.map(tr.mapping, tr.doc).add(tr.doc, [effect]);
  // Preserve existing DOM around the IME's text node until composition ends.
  if (tr.getMeta("composition") != null) return previous.map(tr.mapping, tr.doc);
  return tr.docChanged || tr.selectionSet ? DecorationSet.empty : previous;
}

export const ComposerWritingMotion = Extension.create({
  name: "composerWritingMotion",
  priority: 50,
  addProseMirrorPlugins() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    return [new Plugin<DecorationSet>({
      key: writingMotionKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, previous) => reduced.matches ? DecorationSet.empty : updateWritingDecorations(tr, previous),
      },
      props: {
        decorations: state => writingMotionKey.getState(state),
        handleTextInput(view, from, _to, text, defaultTransaction) {
          if (reduced.matches || view.composing) return false;
          const tr = defaultTransaction();
          if (tr.getMeta("composition") == null) tr.setMeta(writingMotionKey, typingInk(from, text));
          view.dispatch(tr);
          return true;
        },
        handleDOMEvents: {
          animationend(view, event) {
            if (view.composing || !(event.target instanceof Element)) return;
            const run = event.target.closest(`.${styles.acceptedPrediction}, .${styles.insertedReference}`);
            if (!run) return;
            const finishedAt = view.posAtDOM(run, 0);
            view.dispatch(view.state.tr.setMeta(writingMotionKey, { finishedAt }).setMeta("addToHistory", false));
          },
        },
      },
      view: view => writingView(view, reduced),
    })];
  },
});

function animateInsertion(view: EditorView, run: symbol, target: Element | null) {
  const effect = new KeyframeEffect(target, [
    { top: "2px", color: "color-mix(in srgb, currentColor 18%, transparent)" },
    { top: "0px", color: "currentColor" },
  ], {
    duration: conversationTransition.duration * 1000 * 0.8,
    easing: `cubic-bezier(${conversationEase.join(",")})`,
  });
  const animation = new Animation(effect, view.dom.ownerDocument.timeline);
  animation.onfinish = () => {
    if (view.composing) return;
    view.dispatch(view.state.tr.setMeta(writingMotionKey, { finishedRun: run }).setMeta("addToHistory", false));
  };
  animation.play();
  return { effect, animation };
}

/** One animation per insertion. A DOM replacement changes only its paint target,
 * never its start time or completion callback. */
function typingAnimations(view: EditorView) {
  const animations = new Map<symbol, ReturnType<typeof animateInsertion>>();
  return (decorations: DecorationSet) => {
    const active = new Set<symbol>();
    for (const decoration of decorations.find()) {
      const run: symbol | undefined = decoration.spec.run;
      if (!run) continue;
      active.add(run);
      const { node } = view.domAtPos(decoration.from, 1);
      const target = node.parentElement?.closest(`.${styles.freshText}`) ?? null;
      const existing = animations.get(run);
      if (!existing) animations.set(run, animateInsertion(view, run, target));
      else if (existing.effect.target !== target) existing.effect.target = target;
    }
    for (const [run, { animation }] of animations) {
      if (active.has(run)) continue;
      animation.onfinish = null;
      animation.cancel();
      animations.delete(run);
    }
  };
}

/** coordsAtPos includes the relative offset of the inline box at the caret. Use the same
 * forward bias, falling back to the preceding box at the end of a paragraph. */
function writingOffset(view: EditorView, head: number) {
  const { node, offset } = view.domAtPos(head, 1);
  const box = node.nodeType === Node.TEXT_NODE ? node.parentElement : node.childNodes[offset] ?? node.lastChild;
  return box instanceof HTMLElement && box.classList.contains(styles.freshText) ? parseFloat(getComputedStyle(box).top) : 0;
}

/** The native selection stays in the editable document. Its visual counterpart is a sibling,
 * outside ProseMirror's mutation observer and clipped to the editor viewport. */
function writingView(view: EditorView, reduced: MediaQueryList) {
  const { dom } = view;
  const syncEntrances = typingAnimations(view);
  const caret = document.createElement("span");
  caret.className = styles.writingCaret;
  caret.setAttribute("aria-hidden", "true");
  caret.hidden = true;
  dom.after(caret);
  const blink = caret.animate([{ opacity: 1 }, { opacity: 0.15 }], {
    duration: 550, delay: 500, iterations: Infinity, direction: "alternate", easing: "ease-in-out",
  });
  blink.pause();
  let frame = 0;
  let lastFrameDoc = view.state.doc;
  let typing = false;
  let left = 0, top = 0, height = 0;

  function hide() {
    caret.hidden = true;
    blink.pause();
    typing = false;
  }

  function draw() {
    frame = 0;
    lastFrameDoc = view.state.doc;
    const { selection } = view.state;
    if (reduced.matches || !view.editable || !document.hasFocus() || !view.hasFocus() || view.composing
      || !(selection instanceof TextSelection) || !selection.empty) {
      hide();
      return;
    }

    const box = dom.getBoundingClientRect();
    const pos = view.coordsAtPos(selection.head);
    if (!box.width || pos.bottom <= pos.top || pos.bottom <= box.top || pos.top >= box.bottom) {
      hide();
      return;
    }
    // Editor coordinates include the workbench canvas zoom; the sibling shares that transform.
    const scale = box.width / parseFloat(getComputedStyle(dom).width);
    const x = (pos.left - box.left) / scale, h = (pos.bottom - pos.top) / scale;
    const y = (pos.top - box.top) / scale - writingOffset(view, selection.head);
    const follow = typing && !caret.hidden && Math.abs(y - top) < h / 2 && Math.abs(x - left) <= h * 2;
    typing = false;
    if (!caret.hidden && x === left && y === top && h === height) return;
    left = x;
    top = y;
    height = h;
    caret.hidden = false;
    caret.style.transitionProperty = follow ? "transform" : "none";
    caret.style.transform = `translate(${x}px, ${y}px)`;
    caret.style.height = `${height}px`;
    blink.currentTime = 0;
    blink.play();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  dom.addEventListener("focus", schedule, options);
  dom.addEventListener("blur", hide, options);
  dom.addEventListener("scroll", schedule, options);
  dom.addEventListener("compositionstart", hide, options);
  dom.addEventListener("compositionend", event => {
    // Run after ProseMirror's DOM flush but before the next paint, not in the caret draw.
    queueMicrotask(() => {
      if (events.signal.aborted || view.composing || reduced.matches) return;
      const committed = view.hasFocus() ? committedInk(view.state, lastFrameDoc, event.data) : null;
      if (!committed && writingMotionKey.getState(view.state) === DecorationSet.empty) return;
      view.dispatch(view.state.tr.setMeta(writingMotionKey, { committed }).setMeta("addToHistory", false));
    });
    schedule();
  }, options);
  window.addEventListener("focus", schedule, options);
  window.addEventListener("blur", hide, options);
  reduced.addEventListener("change", () => {
    if (reduced.matches) view.dispatch(view.state.tr.setMeta("addToHistory", false));
    schedule();
  }, options);
  const resize = new ResizeObserver(schedule);
  resize.observe(dom);
  schedule();

  return {
    update(_view: EditorView, previous: EditorState) {
      const decorations = writingMotionKey.getState(view.state)!;
      syncEntrances(decorations);
      if (previous.doc !== view.state.doc) typing = decorations !== DecorationSet.empty;
      schedule();
    },
    destroy() {
      events.abort();
      syncEntrances(DecorationSet.empty);
      resize.disconnect();
      cancelAnimationFrame(frame);
      blink.cancel();
      caret.remove();
    },
  };
}
