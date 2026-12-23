// A small box asking for a name, over whatever is on screen (the globe or the paused game).

export const NAME_MAX = 40;
let box: HTMLElement | null = null;

/** the box is up: the keys and the pad are for it, not the game */
export const asking = () => !!box;
/** tidy what was typed: one line, single spaces */
export const tidyName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();

let done: ((v: string | null) => void) | null = null;
/** shut the box without changing anything */
export const cancelAsk = () => done?.(null);

/** ask; `original` is offered as a way back when it differs. Null: never mind */
export function askName(host: HTMLElement, title: string, value: string, original: string): Promise<string | null> {
  cancelAsk();
  return new Promise((resolve) => {
    const el = box = document.createElement('div');
    el.className = 'askname';
    el.innerHTML = `<form role="dialog" aria-modal="true"><b></b><input type="text" maxlength="${NAME_MAX}" autocomplete="off" spellcheck="false" enterkeyhint="done" aria-label="name" />
      <button type="button" class="chip orig"></button><div><button type="button" class="chip no">CANCEL</button><button type="submit" class="chip yes">SAVE</button></div></form>`;
    const input = el.querySelector('input')!, orig = el.querySelector<HTMLButtonElement>('.orig')!;
    el.querySelector('b')!.textContent = title;
    input.value = value; input.placeholder = original;
    orig.textContent = `↺ ${original}`;
    const sync = () => { orig.hidden = tidyName(input.value) === original; };
    const back = document.activeElement as HTMLElement | null;
    done = (v) => { done = null; box = null; el.remove(); if (back?.isConnected) back.focus?.({ preventScroll: true }); resolve(v); };
    const end = done;
    el.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); end(tidyName(input.value)); });
    el.querySelector('.no')!.addEventListener('click', () => end(null));
    orig.addEventListener('click', () => { input.value = original; sync(); input.focus(); });
    input.addEventListener('input', sync);
    // outside the box: never mind
    el.addEventListener('pointerdown', (e) => { if (e.target === el) { e.preventDefault(); end(null); } });
    // (nothing typed here reaches the game)
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(null); } });
    host.appendChild(el);
    sync();
    input.focus(); input.select();
  });
}
