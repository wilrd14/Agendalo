"use client";

import { useEffect } from "react";

type ScrollCraftApi = ReturnType<Window["ScrollCraft"]["mount"]>;

/**
 * Monta el engine scrollcraft sobre la landing y corre el movimiento propio
 * del sitio: el divisor con peso. Cada mensaje del chat lo empuja; al
 * confirmarse la cita, barre hasta el borde y el chat desaparece.
 * Todo es función del --sc-p de cada acto, así que subir el scroll
 * "des-envía" mensajes y "des-toca" pasos exactamente.
 */
export function LandingMotion({ rootId }: { rootId: string }) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;
    let api: ScrollCraftApi | undefined;
    let frameId = 0;
    let dead = false;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const phone = window.matchMedia("(max-width: 760px)");
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const prog = (el: Element) => parseFloat((el as HTMLElement).style.getPropertyValue("--sc-p")) || 0;
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

    function stage(name: string) {
      const st = root!.querySelector<HTMLElement>(`[data-split="${name}"]`)!;
      return {
        st,
        act: st.closest("[data-sc-act]")!,
        bubbles: Array.from(st.querySelectorAll<HTMLElement>(".chat li")),
        taps: Array.from(st.querySelectorAll<HTMLElement>("[data-tap], [data-tap-note]")),
        split: 50,
      };
    }
    type Stage = ReturnType<typeof stage>;

    function showBubbles(s: Stage, p: number) {
      for (const li of s.bubbles) {
        const on = p >= parseFloat(li.dataset.at ?? "0");
        if (on === li.classList.contains("is-on")) continue;
        li.classList.toggle("is-on", on);
        if (on) {
          void li.offsetWidth; // fuerza el estado inicial para que la entrada se anime
          li.classList.add("is-in");
        } else li.classList.remove("is-in");
      }
      return s.bubbles.filter(
        (li) => li.classList.contains("is-on") && !li.classList.contains("day") && !li.classList.contains("seen"),
      ).length;
    }

    function settle(s: Stage, target: number) {
      s.split = reduce ? target : s.split + (target - s.split) * 0.16;
      if (Math.abs(target - s.split) < 0.02) s.split = target;
      s.st.style.setProperty("--split", s.split.toFixed(2));
    }

    (async () => {
      // El engine es un script clásico que se cuelga de window.ScrollCraft.
      await import("./scrollcraft.js");
      if (dead) return;
      root.classList.add("is-live");
      api = window.ScrollCraft.mount(root);

      const hero = stage("hero");
      const race = stage("race");
      const msgsEl = race.st.querySelector<HTMLElement>('[data-count="msgs"]')!;
      const tapsEl = race.st.querySelector<HTMLElement>('[data-count="taps"]')!;
      const stampEl = race.st.querySelector<HTMLElement>(".stamp")!;
      const fills = Array.from(race.st.querySelectorAll<HTMLElement>("[data-fill]"));
      const resolveEl = race.st.querySelector<HTMLElement>(".resolve")!;
      const resolveBtn = resolveEl.querySelector<HTMLElement>(".btn")!;

      const frame = () => {
        const cap = phone.matches ? 56 : 64;

        // acto 1: el chat empieza a ocupar espacio antes de que pase nada más
        const hm = showBubbles(hero, prog(hero.act));
        settle(hero, clamp(50 + (hm - 1) * 1.4, 50, cap));
        hero.st.setAttribute("data-sc-verify-state", `${hm}|${hero.split.toFixed(1)}`);

        // acto 3: la carrera y luego el colapso
        const p = prog(race.act);
        const msgs = showBubbles(race, p);
        let taps = 0;
        for (const el of race.taps) {
          const done = p >= parseFloat(el.dataset.tap ?? el.dataset.tapNote ?? "1");
          el.classList.toggle("is-done", done);
          if (done) taps++;
        }
        stampEl.classList.toggle("is-on", p >= 0.58);
        for (const el of fills) el.classList.toggle("is-filled", p >= parseFloat(el.dataset.fill ?? "1"));
        msgsEl.textContent = plural(msgs, "mensaje", "mensajes");
        tapsEl.textContent = plural(taps, "toque", "toques");

        const c = clamp((p - 0.66) / 0.16, 0, 1);
        const weighed = clamp(50 + msgs * 1.4 - taps * 0.6, 50, cap);
        settle(race, weighed * (1 - ease(c)));
        race.st.style.setProperty("--c", c.toFixed(3));
        const live = c > 0.9;
        resolveEl.classList.toggle("is-live", live);
        resolveBtn.tabIndex = live ? 0 : -1;
        race.act.toggleAttribute("data-collapsed", c > 0.05);
        race.st.setAttribute("data-sc-verify-state", `${msgs}|${taps}|${race.split.toFixed(1)}|${c.toFixed(2)}`);

        frameId = requestAnimationFrame(frame);
      };
      frameId = requestAnimationFrame(frame);
    })();

    return () => {
      dead = true;
      cancelAnimationFrame(frameId);
      api?.destroy();
      root.classList.remove("is-live");
    };
  }, [rootId]);

  return null;
}
