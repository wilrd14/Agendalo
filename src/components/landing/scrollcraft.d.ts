// Tipos del engine scrollcraft (script clásico: no exporta nada, se cuelga de window).
export {};

declare global {
  interface Window {
    ScrollCraft: { mount(root: Element): { destroy(): void } };
  }
}
