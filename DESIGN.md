---
name: Agendalo
description: Reservas y cobros online para negocios de servicios en RD, impresos como un afiche de fiesta.
colors:
  paper: "#f2f3f3"
  card: "#ffffff"
  ink: "#141414"
  pink: "#ff3d7f"
  pink-press: "#e82a6b"
  marker: "#ffe14d"
  tone-1: "#ecece7"
  tone-2: "#e2e2dc"
  input-stroke: "#cfcfc8"
  muted-ink: "#55554f"
  destructive: "#c8102e"
  sidebar-ink-raised: "#262626"
  sidebar-text: "#f6f6f3"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 9vw, 8rem)"
    fontWeight: 900
    lineHeight: 0.88
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 62"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 900
    lineHeight: 0.88
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 62"
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.4
    fontVariation: "'wdth' 100"
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    fontVariation: "'wdth' 100"
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
    fontVariation: "'wdth' 100"
rounded:
  none: "0px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.pink-press}"
    textColor: "{colors.ink}"
  button-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-outline-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  button-large:
    rounded: "{rounded.none}"
    padding: "0 24px"
    height: "48px"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "4px 12px"
    height: "40px"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "20px"
  chip-choice:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "44px"
  chip-choice-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  nav-sidebar:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sidebar-text}"
    width: "256px"
  nav-item-active:
    backgroundColor: "{colors.pink}"
    textColor: "{colors.ink}"
    padding: "10px 12px"
---

# Design System: Agendalo

## Overview

**Creative North Star: "El afiche de fiesta"**

Cada cita es un afiche de baile dominicano pegado en un poste: qué, quién, cuándo y dónde, impreso en grande con tipo de madera condensado sobre papel. Ese afiche es la unidad de todo el producto. La landing lo anuncia, la reserva pública lo deja armar al cliente (y su confirmación es su propio afiche) y en el panel la próxima cita es el afiche de hoy. Un solo mundo visual para las tres superficies.

El sistema es plano y tipográfico. La jerarquía viene del tamaño y el peso del tipo, no de cajas ni sombras: papel frío, tinta negra, un rosa fluorescente como único color de acción y un amarillo resaltador que marca el único dato que importa en cada vista. Las superficies se separan por saltos de tono, nunca por sombras ni degradados, y las esquinas son siempre rectas. En el panel (Operate), el carácter vive en los detalles precisos: la barra lateral de tinta, el ítem activo en rosa y los números grandes en display. La densidad es la de una herramienta de trabajo, no la de un cartel.

Este mundo reemplazó en noviembre de 2026 la identidad anterior (esmeralda + azul, SaaS de reservas estándar con capturas del dashboard y filas de tarjetas con iconos). Esa identidad es la anti-referencia.

**Key Characteristics:**
- Papel, tinta y un solo color de acción; el amarillo, una vez por vista.
- Display en Archivo condensado (wdth 62, peso 900, mayúsculas) contra UI en Archivo normal (wdth 100).
- Esquinas cuadradas (0px) en todo. Sin sombras en reposo. Sin degradados.
- Profundidad por tono: papel → tono 1 → tono 2 → blanco de tarjeta.
- Movimiento mínimo: la «reimpresión» (líneas que suben 12px con opacidad, escalonadas).

## Colors

Papel frío y tinta plana con dos tintas de imprenta: rosa fluorescente para actuar y amarillo resaltador para señalar.

### Primary
- **Rosa Fluorescente** (pink): el único color de acción. Botón primario, ítem activo de la barra lateral, cursor de texto, campos enteros de color en la landing. Al pulsar baja a **Rosa Prensado** (pink-press). El texto sobre rosa es siempre tinta negra, nunca blanco.

### Secondary
- **Amarillo Resaltador** (marker): el subrayado de marcador sobre el dato clave de la vista: la hora elegida, la fecha de renovación, el total. También es el color de la selección de texto. Se aplica con la utilidad `.marker` (fondo amarillo, texto tinta, un poco de aire lateral).

### Neutral
- **Tinta** (ink): todo el texto, la barra lateral del panel, el botón «ink», el contorno de foco y las opciones seleccionadas (chips de servicio, día, empleado).
- **Papel** (paper): el suelo de la aplicación (fondo del `body`).
- **Blanco de Tarjeta** (card): superficies que se levantan del papel: tarjetas, campos de formulario, opciones sin elegir, popovers.
- **Tono 1** (tone-1): fondos secundarios y apagados: estados vacíos, mensajes «Buscando…», botones secundarios, hover de opciones.
- **Tono 2** (tone-2): bordes y divisores.
- **Trazo de Campo** (input-stroke): el borde de los inputs.
- **Tinta Apagada** (muted-ink): texto secundario, metadatos y placeholders (contraste ~7:1 sobre papel).
- **Rojo Error** (destructive): errores, validación y acciones destructivas, normalmente como texto o fondo al 10 %.
- **Tinta Elevada** (sidebar-ink-raised) y **Texto de Barra** (sidebar-text): bloques y hover dentro de la barra lateral oscura.

### Named Rules
**La Regla de la Única Tinta de Acción.** El rosa significa «haz esto». No se usa como decoración en el panel, ni para estados, ni para gráficos de adorno.

**La Regla del Resaltador Único.** El amarillo aparece una sola vez por vista, sobre el dato que más importa. Si hay dos cosas en amarillo, ninguna está resaltada.

**La Regla de la Tinta sobre Rosa.** Todo texto o icono sobre rosa va en tinta (#141414). Nunca blanco.

## Typography

**Display Font:** Archivo (variable, eje `wdth`), condensado a 62, peso 900, mayúsculas.
**Body Font:** Archivo (variable), ancho 100.
**Label/Mono Font:** Archivo ancho 100, peso 600; números con `tabular-nums` (utilidad `.tabular`).

**Character:** Una sola familia con dos voces: el tipo de madera condensado y negro del afiche, que grita el qué y el cuándo, y el mismo Archivo a ancho normal para todo lo que se lee y se opera. La fuente se carga con `next/font` (subsets latin y latin-ext, eje wdth).

### Hierarchy
- **Display** (900, wdth 62, mayúsculas, interlineado 0.88, tracking -0.01em; de 2.25rem hasta ~8rem/9vw en la landing): titulares de afiche, nombre del negocio, servicio elegido, números de calendario, montos grandes. Clase `.font-display`.
- **Headline** (mismas propiedades, 2.25–3.75rem): encabezados de página del panel («FACTURACIÓN», «CORTE CLÁSICO»).
- **Title** (700, 1.125rem): leyendas de secciones y grupos («¿Con quién?», «Día», «Hora»), títulos de tarjeta.
- **Body** (400, 1rem, interlineado 1.5): texto corrido, campos, descripciones. El texto de apoyo de la landing no pasa de ~65ch.
- **Label** (600, 0.875rem): botones, navegación, metadatos y la mayoría del texto del panel (`text-sm` es el tamaño más usado).

### Named Rules
**La Regla del Tipo de Madera.** El display es solo para lo que el afiche anuncia: nombres, servicios, fechas, horas, montos y titulares. Nunca para párrafos, etiquetas de formulario ni botones.

**La Regla de los Números Alineados.** Horas, montos y fechas usan cifras tabulares para que las columnas y los afiches no bailen al cambiar.

## Layout

- **Contenedores:** las páginas públicas y la landing se limitan a 1440px (`max-w-[1440px]`). El contenido del panel y los formularios se limitan a ~72rem (`max-w-6xl`); los textos largos, a 42–56rem.
- **Márgenes laterales:** 16px en móvil (`px-4`) y 32px desde 640px (`sm:px-8`). Ninguna vista debe tener scroll horizontal a 390px.
- **Ritmo:** escala de 4px. Lo más usado: 4px y 8px dentro de los controles, 16px entre elementos, 24px entre grupos y 40px entre secciones de un paso (p. ej. la reserva).
- **Rejillas de elección:** los días van en columnas idénticas (5–7 por fila en escritorio; en móvil, una fila con scroll horizontal y snap). Las horas van en rejilla de 3/4/6 columnas con 4px de separación: bloques que se tocan, como celdas de un afiche.
- **Panel:** barra lateral fija de 256px en escritorio (desde `lg`), menú en sheet en móvil. La acción principal de un paso queda fija al pie en móvil (`sticky bottom-0`) y alineada a la derecha en escritorio.
- **Landing:** primera vista en 7/12 + 5/12: titular a la izquierda y afiche vivo sobre campo rosa a la derecha.

## Elevation & Depth

El sistema es plano. No hay sombras en reposo: la profundidad sale del tono, con el papel abajo, tono 1 y tono 2 para lo hundido o secundario, y el blanco de tarjeta para lo que se levanta. Los elementos se separan con 1–4px de papel entre bloques, no con bordes ni sombras. La única capa que «flota» son los toasts y los popovers de la librería de componentes, y deben mantenerse discretos.

### Named Rules
**La Regla del Papel Plano.** Ninguna superficie en reposo lleva `box-shadow` ni degradado. Si algo necesita destacar, cambia de tono o de tamaño de tipo.

## Shapes

Esquinas cuadradas en todo: el radio base es 0 (`--radius: 0rem`) y todas las escalas derivadas también. Botones, campos, tarjetas, chips, toasts y tiles de calendario son rectángulos. Los bordes son finos (1px, en tono 2 o trazo de campo) y se usan poco. El foco es la excepción gruesa: contorno de 3px en tinta con 2px de separación. Los acentos de estado usan una barra lateral de 4px (p. ej. el error en la reserva: borde izquierdo rojo).

## Components

### Buttons
- **Shape:** rectángulo sin radio (0px).
- **Primary:** rosa con texto tinta, peso 600; 40px de alto por defecto y 48–56px en los pasos de reserva y las llamadas grandes.
- **Hover / Focus:** el rosa baja a rosa prensado en 150ms; al pulsar se hunde 1px. El foco es un contorno de 3px en tinta. Deshabilitado: opacidad 50 % (en la reserva, el «Continuar» deshabilitado se ve rosa lavado).
- **Ink:** fondo tinta y texto papel, para acciones fuertes no primarias.
- **Outline:** borde de tinta y fondo transparente; en hover se invierte a tinta. Se usa para alternativas como «Cambiar a Basic».
- **Secondary / Ghost:** sobre tono 1 o transparentes, para acciones de baja prioridad.
- **Destructive:** texto rojo sobre rojo al 10 %; las acciones de cancelar importantes van en outline rojo.

### Chips de elección
- **Style:** bloques de texto (no píldoras) para elegir empleado, día u hora. Sin elegir: fondo blanco de tarjeta y texto tinta, con hover en tono 1. Alto mínimo de 44px para el dedo.
- **State:** seleccionado = fondo tinta y texto papel (`aria-pressed`). La hora seleccionada usa el rosa, porque es el dato que se va a confirmar. Los días son tiles verticales: día abreviado, número en display y mes.

### Cards / Containers
- **Corner Style:** 0px.
- **Background:** blanco de tarjeta sobre papel, o tono 1 para bloques informativos y vacíos.
- **Shadow Strategy:** ninguna (ver Elevation & Depth).
- **Border:** normalmente sin borde. El destacado se hace con 2px de tinta, como el plan Pro en Facturación.
- **Internal Padding:** 20px (12px en tamaño sm); 20–24px en las secciones de la reserva.

### Inputs / Fields
- **Style:** fondo blanco de tarjeta, borde 1px en trazo de campo, 0px de radio, 40px de alto, texto de 1rem (evita el zoom en iOS).
- **Focus:** el borde pasa a tinta y aparece un contorno de 2px en tinta.
- **Error / Disabled:** borde rojo con anillo rojo suave; deshabilitado con fondo apagado y opacidad 50 %. El cursor de texto es rosa.

### Navigation
- **Panel:** barra lateral de tinta (256px) con texto papel al 75 %, ítems de 15px con icono de 16px y hover en tinta elevada. El ítem activo es un bloque rosa con texto tinta, peso 600 e icono más grueso. Arriba va la marca AGENDALO en display y abajo el enlace a la página pública y la cuenta. En móvil se abre en sheet.
- **Pasos de la reserva:** tres barras finas sobre el contenido («Servicio · Día y hora · Tus datos»): tinta en el paso actual, gris en los completados y tono 2 en los pendientes.

### El Afiche (componente insignia)
La composición de cita en display gigante: SERVICIO / DÍA / HORA, con el dato elegido resaltado. En la landing es el afiche vivo sobre campo rosa: se «reimprime» cuando el visitante cambia servicio, día u hora. En la reserva pública, la confirmación («¡PAGO RECIBIDO!», «¡DEPÓSITO PAGADO!») es el afiche del cliente. La animación de reimpresión: cada línea sube 12px con opacidad en 420ms (`cubic-bezier(0.16, 1, 0.3, 1)`), escalonada 60ms, y se desactiva con `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** usar el rosa solo para la acción principal o el estado activo de la vista, siempre con texto tinta.
- **Do** marcar con amarillo (`.marker`) un solo dato por vista: la hora elegida, la fecha que importa o el total.
- **Do** escribir nombres, servicios, fechas, horas y montos en display (`.font-display`) y todo lo demás en Archivo a ancho normal.
- **Do** separar superficies por tono (papel, tono 1, tono 2, blanco) y por saltos de 1–4px de papel.
- **Do** mantener alturas táctiles de 44px o más en las opciones de la reserva y márgenes de 16px en móvil sin scroll horizontal.
- **Do** usar cifras tabulares en horas, fechas y montos, con la moneda siempre visible (RD$ / US$).

### Don't:
- **Don't** usar esquinas redondeadas, sombras en reposo ni degradados.
- **Don't** volver a la identidad anterior: verde esmeralda + azul, hero con captura del dashboard o filas de tarjetas con iconos.
- **Don't** poner texto blanco sobre rosa.
- **Don't** usar dos resaltados amarillos en la misma vista ni usar el amarillo como fondo decorativo en el panel.
- **Don't** usar el display condensado para párrafos, etiquetas de formulario o botones.
- **Don't** introducir otra familia tipográfica ni otro color de acción. El token `brand-blue` y el tema `.dark` existen en `globals.css`, pero no se usan ni se activan: no los uses sin decidirlo antes.
