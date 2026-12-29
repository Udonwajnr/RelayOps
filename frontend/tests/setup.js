import '@testing-library/jest-dom';
import { webcrypto } from 'node:crypto';
import { TextDecoder, TextEncoder } from 'node:util';

// Browser features that jsdom does not have. Tests with "node" need none of them.
if (typeof window !== 'undefined') {
  const { HTMLDialogElement, HTMLElement, Element } = window;

  HTMLDialogElement.prototype.showModal ??= function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close() {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };

  const toggle = (element, newState) => {
    if ((element.dataset.popoverState ?? 'closed') === newState) return;
    element.dataset.popoverState = newState;
    element.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
  };
  HTMLElement.prototype.showPopover ??= function showPopover() {
    toggle(this, 'open');
  };
  HTMLElement.prototype.hidePopover ??= function hidePopover() {
    toggle(this, 'closed');
  };
  // jsdom does not know :popover-open, and would show closed menus.
  document.head.insertAdjacentHTML('beforeend', '<style>[popover]:not([data-popover-state="open"]) { display: none; }</style>');
  document.addEventListener('click', (event) => {
    const id = event.target.closest?.('[popovertarget]')?.getAttribute('popovertarget');
    if (id) document.getElementById(id).showPopover();
  });

  window.TextEncoder ??= TextEncoder;
  window.TextDecoder ??= TextDecoder;
  if (!window.crypto.randomUUID) Object.defineProperty(window, 'crypto', { value: webcrypto });
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);

  // React Flow shows nodes once it has measured them.
  window.ResizeObserver ??= class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      queueMicrotask(() => this.callback([{ target, contentRect: target.getBoundingClientRect() }], this));
    }
    unobserve() {}
    disconnect() {}
  };
  window.DOMMatrixReadOnly ??= class {
    m22 = 1;
  };
  Object.defineProperties(HTMLElement.prototype, {
    offsetWidth: { get: () => 256, configurable: true },
    offsetHeight: { get: () => 72, configurable: true },
  });
  Element.prototype.scrollIntoView ??= () => {};
}
