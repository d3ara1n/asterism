import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import styles from "./composer.module.css";

export const writingMotionKey = new PluginKey<DecorationSet>("composerWritingMotion");

export function predictionInk(from: number, text: string) {
  return Decoration.inline(from, from + text.length, { class: styles.acceptedPrediction });
}

export function referenceInk(from: number) {
  return Decoration.node(from, from + 1, { class: styles.insertedReference });
}

export function typingInk(from: number, text: string) {
  // Repeated letters must not match a neighbour's already animated text view.
  return Decoration.inline(from, from + text.length, { class: styles.freshText }, { run: Symbol() });
}

/** Only direct input and explicit composer commands supply a decoration. Replacing the document,
 * pasting and traversing history never infer a writing effect from the size of a change. */
export function updateWritingDecorations(tr: Transaction, previous: DecorationSet) {
  const effect: Decoration | { finishedAt: number } | undefined = tr.getMeta(writingMotionKey);
  if (effect && "finishedAt" in effect) {
    const { finishedAt } = effect;
    // Adjacent runs share a boundary. Only the one starting here has finished.
    return previous.remove(previous.find(finishedAt, finishedAt).filter(run => run.from === finishedAt));
  }
  if (effect) {
    // Overlapping keystrokes settle independently. A composition commit decorates
    // text already in the document and replaces any effects held during composition.
    const active = tr.docChanged ? previous.map(tr.mapping, tr.doc) : DecorationSet.empty;
    return active.add(tr.doc, [effect]);
  }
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
            const run = event.target.closest(`.${styles.freshText}, .${styles.acceptedPrediction}, .${styles.insertedReference}`);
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

/** The native selection stays in the editable document. Its visual counterpart is a sibling,
 * outside ProseMirror's mutation observer and clipped to the editor viewport. */
function writingView(view: EditorView, reduced: MediaQueryList) {
  const { dom } = view;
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
  let committed = "";
  let typing = false;
  let left = 0, top = 0, height = 0;

  function hide() {
    caret.hidden = true;
    blink.pause();
    committed = "";
    typing = false;
  }

  function draw() {
    frame = 0;
    const { selection, doc } = view.state;
    if (reduced.matches || !view.editable || !document.hasFocus() || !view.hasFocus() || view.composing
      || !(selection instanceof TextSelection) || !selection.empty) {
      hide();
      return;
    }

    // ProseMirror flushes the final DOM change after compositionend. Only decorate the
    // committed text if it still ends at the cursor, never an intermediate candidate.
    if (committed) {
      const text = committed;
      committed = "";
      const from = selection.head - text.length;
      if (from >= selection.$head.start() && doc.textBetween(from, selection.head) === text) {
        view.dispatch(view.state.tr.setMeta(writingMotionKey, typingInk(from, text)).setMeta("addToHistory", false));
      }
    }

    const box = dom.getBoundingClientRect();
    const pos = view.coordsAtPos(selection.head);
    if (!box.width || pos.bottom <= pos.top || pos.bottom <= box.top || pos.top >= box.bottom) {
      hide();
      return;
    }
    // Editor coordinates include the workbench canvas zoom; the sibling shares that transform.
    const scale = box.width / parseFloat(getComputedStyle(dom).width);
    const x = (pos.left - box.left) / scale, y = (pos.top - box.top) / scale, h = (pos.bottom - pos.top) / scale;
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
    committed = event.data;
    schedule();
  }, options);
  window.addEventListener("focus", schedule, options);
  window.addEventListener("blur", hide, options);
  reduced.addEventListener("change", schedule, options);
  const resize = new ResizeObserver(schedule);
  resize.observe(dom);
  schedule();

  return {
    update(_view: EditorView, previous: EditorState) {
      if (previous.doc !== view.state.doc) typing = writingMotionKey.getState(view.state) !== DecorationSet.empty;
      schedule();
    },
    destroy() {
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
      blink.cancel();
      caret.remove();
    },
  };
}
