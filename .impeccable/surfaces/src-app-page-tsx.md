---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: ["src/app/(public)/[business]/page.tsx","src/app/(dashboard)/layout.tsx"]
---

# Surface brief: Agendalo (landing `/`, reserva pública `/[business]`, auth y dashboard)

Scope: landing en `/` (Persuade), página pública y flujo de reserva (Operate, el cliente final en el teléfono), auth y dashboard (Operate, el dueño, a menudo en el móvil entre clientes). Un solo mundo visual compartido.

Audience/job: dueño de negocio de servicios en RD decide probar Agendalo (landing) y luego opera su día (dashboard); su cliente reserva en menos de un minuto (reserva pública).

Proof on hand: ninguna prueba social real. El negocio de ejemplo de la landing ("Barbería Los Primos") es demostración y se rotula como ejemplo. Precios Basic RD$5,000 / Pro RD$10,000 (cobro en USD 85/170). No prometer "sin comisión".

## Direction contract

THESIS: Cada cita es un afiche de fiesta dominicano: qué, quién, cuándo y dónde, impreso en grande. Rechaza el SaaS de reservas estándar (titular + captura del dashboard a la derecha + fila de tarjetas con iconos, verde esmeralda).

OWN-WORLD: Papel blanco frío (#F6F6F3 suelo, #FFFFFF superficie), tinta negra plana #141414, rosa fluorescente #FF3D7F como único color de acción, amarillo resaltador #FFE14D usado una sola vez por vista sobre el dato que importa. Campos enteros de rosa o amarillo en la landing. Una familia: Archivo; display en Archivo ancho 62 peso 900 (tipo de madera condensado), mayúsculas apretadas; UI en Archivo ancho 100. Esquinas cuadradas, sin sombras en reposo, sin degradados; superficies separadas por saltos de tono. Texto sobre rosa siempre negro.

STORY: El visitante ve un afiche que anuncia una cita real de ejemplo, cambia servicio/día/hora y el afiche se reimprime; entiende "así reservan mis clientes", y pulsa "Empieza gratis". El cliente final ve el afiche del negocio, elige, y su confirmación es su propio afiche. El dueño abre el dashboard y la próxima cita es el afiche de hoy.

FIRST VIEWPORT: Landing 1440: barra plana (wordmark AGENDALO, 3 enlaces, "Entrar", botón rosa "Empieza gratis"). Debajo, a todo el ancho, un afiche: a la izquierda (7/12) el titular h1 en display condensado ~9vw en dos líneas "TUS CLIENTES RESERVAN SOLOS", frase de apoyo y botón; a la derecha (5/12) el afiche vivo de la cita de ejemplo sobre campo rosa: SERVICIO / DÍA / HORA en display gigante con chips de servicio, día y hora para cambiarlos; la hora elegida en amarillo resaltador. Acción primaria visible sin scroll.

FORM: Afiche de fiesta (afiches de bailes pegados en postes), candidato 5 de 7 de la lista fundamentada; raises: columnas idénticas por día (vúmetros), un solo resaltado por vista (fanzine), color reservado para lo elegido (atelier), lo pasado se apaga en tono (plancton). seed:7f07943a86929bd2. Signature interaction: el afiche vivo que se reimprime al elegir servicio/día/hora (landing) y la confirmación de reserva como afiche (reserva pública). Motion: reimpresión rápida (las líneas del afiche suben 12px con opacidad, 60ms de escalonado), nada más.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
